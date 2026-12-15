import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseNowlineJson } from '../../src/convert/parse-json.js';
import { printNowlineFile } from '../../src/convert/printer.js';
import { serializeToJson } from '../../src/convert/schema.js';
import { parseSource } from '../../src/core/parse.js';
import { examplesDir, repoRoot } from '../helpers.js';

// Every `.nowline` file the repo ships: `examples/` (subfolders included) and
// the renderer fixtures in `tests/`. A new file is covered the moment it lands;
// there is no list to forget to extend.
async function discover(dir: string, recursive: boolean): Promise<string[]> {
    const entries = await fs.readdir(dir, { recursive, withFileTypes: true });
    return entries
        .filter((e) => e.isFile() && e.name.endsWith('.nowline'))
        .map((e) =>
            path.relative(repoRoot, path.join(e.parentPath, e.name)).split(path.sep).join('/'),
        )
        .sort();
}

const FILES = [
    ...(await discover(examplesDir, true)),
    ...(await discover(path.join(repoRoot, 'tests'), false)),
];

async function textToJsonString(text: string, file: string): Promise<string> {
    // Round-trip only depends on parser output, not semantic validation, so we
    // skip validation and assert only on lex/parse errors.
    const result = await parseSource(text, file, { validate: false });
    expect(
        result.hasParseErrors,
        `expected ${file} to parse cleanly; diagnostics:\n${JSON.stringify(result.diagnostics, null, 2)}`,
    ).toBe(false);
    return JSON.stringify(serializeToJson(result.document, text), null, 2);
}

async function textToText(text: string, file: string): Promise<string> {
    const result = await parseSource(text, file, { validate: false });
    expect(
        result.hasParseErrors,
        `expected ${file} to parse cleanly; diagnostics:\n${JSON.stringify(result.diagnostics, null, 2)}`,
    ).toBe(false);
    const doc = serializeToJson(result.document, text);
    return printNowlineFile(doc.ast);
}

function stripPositions(node: unknown): unknown {
    if (Array.isArray(node)) return node.map(stripPositions);
    if (node && typeof node === 'object') {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
            if (k === '$position') continue;
            out[k] = stripPositions(v);
        }
        return out;
    }
    return node;
}

async function astOf(text: string, file: string): Promise<unknown> {
    return JSON.parse(await textToJsonString(text, file)).ast;
}

// The two differences between a source file and its printed text that are not
// information loss, and the only two the fidelity check forgives:
//  - property order: the printer emits keys in its own canonical order;
//  - a one-item list: `labels:[x]` prints as `labels:x`, which parses to a
//    single value instead of a one-item list. (`[none]` keeps its brackets, so
//    it is not folded: `none` and `[none]` mean different things.)
function normalizeForFidelity(node: unknown): unknown {
    if (Array.isArray(node)) return node.map(normalizeForFidelity);
    if (!node || typeof node !== 'object') return node;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        out[k] = normalizeForFidelity(v);
    }
    if (Array.isArray(out.properties)) {
        out.properties = (out.properties as Array<Record<string, unknown>>)
            .map(foldOneItemList)
            // Array.prototype.sort is stable, so repeated keys keep their order.
            .sort((a, b) => String(a.key).localeCompare(String(b.key)));
    }
    return out;
}

// Mirrors UNSET_VALUE in @nowline/core's value-tables, which the package doesn't export.
const UNSET = 'none';

function foldOneItemList(prop: Record<string, unknown>): Record<string, unknown> {
    const values = prop.values;
    const hasValue = prop.value !== undefined && prop.value !== '';
    if (!hasValue && Array.isArray(values) && values.length === 1 && values[0] !== UNSET) {
        return { ...prop, value: values[0], values: [] };
    }
    return prop;
}

// Prints `text`, re-parses the print, and requires the same tree (positions
// stripped, the two normalizations above applied). Comparing to the original's
// AST, not to a canonical form derived from it, is what catches a printer that
// drops or rewrites a property: such a printer is still idempotent.
async function expectFaithful(text: string, file: string): Promise<void> {
    const printed = await textToText(text, file);
    const before = normalizeForFidelity(stripPositions(await astOf(text, file)));
    const after = normalizeForFidelity(stripPositions(await astOf(printed, file)));
    expect(after).toEqual(before);
}

describe('convert — round-trip of every example and fixture', () => {
    it('finds the examples and fixtures', () => {
        // Guards the discovery itself: an empty or half-empty glob would make the
        // loop below pass by checking nothing.
        expect(FILES).toContain('examples/minimal.nowline');
        expect(FILES).toContain('examples/nested/web.nowline');
        expect(FILES).toContain('tests/custom-colors.nowline');
        // A floor, not today's count, so removing a fixture doesn't fail this.
        expect(FILES.filter((f) => f.startsWith('examples/')).length).toBeGreaterThanOrEqual(20);
        expect(FILES.filter((f) => f.startsWith('tests/')).length).toBeGreaterThanOrEqual(50);
    });

    for (const file of FILES) {
        const read = () => fs.readFile(path.join(repoRoot, file), 'utf-8');

        it(`${file}: text -> json -> text is stable after first canonicalization`, async () => {
            const canonical = await textToText(await read(), file);
            const canonicalJson = JSON.parse(await textToJsonString(canonical, file));
            const roundTripped = printNowlineFile(canonicalJson.ast);
            expect(roundTripped).toBe(canonical);
        });

        it(`${file}: json -> text -> json is stable (after canonicalization)`, async () => {
            // The printer is canonical (reorders properties to a stable order and
            // canonicalizes list formatting), so the first JSON extracted from
            // free-form source is NOT expected to match a JSON round-tripped
            // through the printer. We first canonicalize text -> text -> JSON,
            // then verify that printing + re-parsing is idempotent on that
            // canonical JSON.
            const canonicalText = await textToText(await read(), file);
            const firstJson = JSON.parse(await textToJsonString(canonicalText, file));
            const parsed = parseNowlineJson(JSON.stringify(firstJson), file);
            expect(parsed.ast.$type).toBe('NowlineFile');
            const reprintedText = printNowlineFile(firstJson.ast);
            expect(reprintedText.length).toBeGreaterThan(0);
            const secondJson = JSON.parse(await textToJsonString(reprintedText, file));
            expect(stripPositions(secondJson.ast)).toEqual(stripPositions(firstJson.ast));
        });

        it(`${file}: printing keeps everything the source says`, async () => {
            await expectFaithful(await read(), file);
        });
    }
});

// Constructs no example uses (adding one would change its render) are pinned in
// the renderer fixtures instead; the loop above round-trips those, and these
// check the canonical text each one prints.
describe('convert — canonical text of fixture-only constructs', () => {
    const canonicalOf = async (file: string) =>
        textToText(await fs.readFile(path.join(repoRoot, file), 'utf-8'), file);

    // `color` declarations (specs/dsl.md § Config Section, Colors).
    it('tests/custom-colors.nowline prints each color declaration on one line', async () => {
        expect(await canonicalOf('tests/custom-colors.nowline')).toContain(
            '\ncolor brand "Customer brand" light:#2f855a dark:#48bb78 grayscale:#c8c8c8\n',
        );
    });

    // An unset key (specs/dsl.md § Defaults, "Unsetting a key").
    it('tests/defaults-unset.nowline keeps its unset keys', async () => {
        const canonical = await canonicalOf('tests/defaults-unset.nowline');
        expect(canonical).toContain('labels:[]');
        expect(canonical).toContain('swimlane spike "Spike" owner:none');
        expect(canonical).toMatch(/item b "Unsets all three" .*capacity:none/);
    });
});

// Breaks (specs/break.md) appear in no example or fixture yet (layout does not draw
// them, and `examples/` and `tests/` are rendered by the build), so their sources
// round-trip inline, in both directions.
const BREAK_SOURCES: Array<[string, string]> = [
    [
        'description then breaks',
        'nowline v1\n\nroadmap r "R" start:2026-01-05 scale:1w\n\nswimlane s "S"\n  item a "A" duration:6w wave:w1\n    description "Why"\n    break after:2w before:launch\n    break before:1w duration:1w\n',
    ],
    [
        'breaks only, keys out of order',
        'nowline v1\n\nroadmap r "R" start:2026-01-05 scale:1w\n\nswimlane s "S"\n  item a duration:4w\n    break duration:2w before:2026-01-26\n    break duration:1w after:50%\n  item b duration:1w\n',
    ],
    [
        'breaks inside a group and a parallel, and a value named break',
        'nowline v1\n\nroadmap r "R" start:2026-01-05 scale:1w\n\nswimlane s "S"\n  group g\n    item break duration:4w\n      break after:2w duration:1w\n  parallel\n    item b duration:4w after:break\n      break after:break duration:1w\n',
    ],
];

describe('convert — round-trip of items with breaks', () => {
    for (const [label, source] of BREAK_SOURCES) {
        it(`${label}: text -> json -> text is stable after first canonicalization`, async () => {
            const canonical = await textToText(source, 'breaks.nowline');
            expect(canonical).toContain('    break ');
            const canonicalJson = JSON.parse(await textToJsonString(canonical, 'breaks.nowline'));
            expect(printNowlineFile(canonicalJson.ast)).toBe(canonical);
        });

        it(`${label}: json -> text -> json is stable (after canonicalization)`, async () => {
            const firstJson = JSON.parse(
                await textToJsonString(
                    await textToText(source, 'breaks.nowline'),
                    'breaks.nowline',
                ),
            );
            const parsed = parseNowlineJson(JSON.stringify(firstJson), 'breaks.nowline');
            expect(parsed.ast.$type).toBe('NowlineFile');
            const secondJson = JSON.parse(
                await textToJsonString(printNowlineFile(firstJson.ast), 'breaks.nowline'),
            );
            expect(stripPositions(secondJson.ast)).toEqual(stripPositions(firstJson.ast));
        });

        it(`${label}: printing keeps everything the source says`, async () => {
            await expectFaithful(source, 'breaks.nowline');
        });
    }

    it('canonical text puts a break keys in the order after, before, duration', async () => {
        const canonical = await textToText(BREAK_SOURCES[1][1], 'breaks.nowline');
        expect(canonical).toContain('    break before:2026-01-26 duration:2w\n');
        expect(canonical).toContain('    break after:50% duration:1w\n');
    });
});

// A list-valued style property (`hide:`, specs/dsl.md style table), the empty
// list included: it prints as a list, so the text parses back.
describe('convert — round-trip of list-valued style properties', () => {
    const source =
        'nowline v1\n\nconfig\n\nstyle quiet\n  hide: [owner, duration]\n\nstyle empty\n  hide: []\n\nroadmap r "R" start:2026-01-05\n\nswimlane s "S"\n  item a duration:1w style:quiet\n';

    it('text -> json -> text keeps both lists', async () => {
        const canonical = await textToText(source, 'hide.nowline');
        expect(canonical).toContain('  hide: [owner, duration]\n');
        expect(canonical).toContain('  hide: []\n');
        const canonicalJson = JSON.parse(await textToJsonString(canonical, 'hide.nowline'));
        expect(printNowlineFile(canonicalJson.ast)).toBe(canonical);
    });

    it('printing keeps everything the source says', async () => {
        await expectFaithful(source, 'hide.nowline');
    });
});
