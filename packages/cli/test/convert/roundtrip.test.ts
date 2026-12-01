import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseNowlineJson } from '../../src/convert/parse-json.js';
import { printNowlineFile } from '../../src/convert/printer.js';
import { serializeToJson } from '../../src/convert/schema.js';
import { parseSource } from '../../src/core/parse.js';
import { examplesDir, repoRoot } from '../helpers.js';

const EXAMPLES = [
    'minimal.nowline',
    'teams.nowline',
    'product.nowline',
    'inline-date-pins.nowline',
    'showcase.nowline',
    'waves.nowline',
    'breaks.nowline',
    'working-calendar.nowline',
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

describe('convert — round-trip idempotency', () => {
    for (const file of EXAMPLES) {
        it(`${file}: text -> json -> text is stable after first canonicalization`, async () => {
            const original = await fs.readFile(path.join(examplesDir, file), 'utf-8');
            const canonical = await textToText(original, file);
            const canonicalJson = JSON.parse(await textToJsonString(canonical, file));
            const roundTripped = printNowlineFile(canonicalJson.ast);
            expect(roundTripped).toBe(canonical);
        });

        it(`${file}: json -> text -> json is stable (after canonicalization)`, async () => {
            const original = await fs.readFile(path.join(examplesDir, file), 'utf-8');
            // The printer is canonical (reorders properties to a stable order and
            // canonicalizes list formatting), so the first JSON extracted from
            // free-form source is NOT expected to match a JSON round-tripped
            // through the printer. We first canonicalize text -> text -> JSON,
            // then verify that printing + re-parsing is idempotent on that
            // canonical JSON.
            const canonicalText = await textToText(original, file);
            const firstJson = JSON.parse(await textToJsonString(canonicalText, file));
            const parsed = parseNowlineJson(JSON.stringify(firstJson), file);
            expect(parsed.ast.$type).toBe('NowlineFile');
            const reprintedText = printNowlineFile(firstJson.ast);
            expect(reprintedText.length).toBeGreaterThan(0);
            const secondJson = JSON.parse(await textToJsonString(reprintedText, file));
            expect(stripPositions(secondJson.ast)).toEqual(stripPositions(firstJson.ast));
        });
    }
});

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

// `color` declarations (specs/dsl.md § Config Section, Colors) appear in no
// example (adding one would change its render), so the renderer fixture that
// exercises them round-trips here, in both directions.
describe('convert — round-trip of tests/custom-colors.nowline', () => {
    const file = 'custom-colors.nowline';
    const read = () => fs.readFile(path.join(repoRoot, 'tests', file), 'utf-8');

    it('text -> json -> text is stable after first canonicalization', async () => {
        const canonical = await textToText(await read(), file);
        const canonicalJson = JSON.parse(await textToJsonString(canonical, file));
        expect(printNowlineFile(canonicalJson.ast)).toBe(canonical);
        expect(canonical).toContain(
            '\ncolor brand "Customer brand" light:#2f855a dark:#48bb78 grayscale:#c8c8c8\n',
        );
    });

    it('json -> text -> json is stable (after canonicalization)', async () => {
        const firstJson = JSON.parse(
            await textToJsonString(await textToText(await read(), file), file),
        );
        const secondJson = JSON.parse(
            await textToJsonString(printNowlineFile(firstJson.ast), file),
        );
        expect(stripPositions(secondJson.ast)).toEqual(stripPositions(firstJson.ast));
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
    }

    it('canonical text puts a break keys in the order after, before, duration', async () => {
        const canonical = await textToText(BREAK_SOURCES[1][1], 'breaks.nowline');
        expect(canonical).toContain('    break before:2026-01-26 duration:2w\n');
        expect(canonical).toContain('    break after:50% duration:1w\n');
    });
});

// An unset key (specs/dsl.md § Defaults, "Unsetting a key") appears in no
// example, so the renderer fixture that exercises it round-trips here.
describe('convert — round-trip of tests/defaults-unset.nowline', () => {
    const file = 'defaults-unset.nowline';
    const read = () => fs.readFile(path.join(repoRoot, 'tests', file), 'utf-8');

    it('text -> json -> text is stable after first canonicalization', async () => {
        const canonical = await textToText(await read(), file);
        const canonicalJson = JSON.parse(await textToJsonString(canonical, file));
        expect(printNowlineFile(canonicalJson.ast)).toBe(canonical);
        expect(canonical).toContain('labels:[]');
        expect(canonical).toContain('swimlane spike "Spike" owner:none');
        expect(canonical).toMatch(/item b "Unsets all three" .*capacity:none/);
    });

    it('json -> text -> json is stable (after canonicalization)', async () => {
        const firstJson = JSON.parse(
            await textToJsonString(await textToText(await read(), file), file),
        );
        const secondJson = JSON.parse(
            await textToJsonString(printNowlineFile(firstJson.ast), file),
        );
        expect(stripPositions(secondJson.ast)).toEqual(stripPositions(firstJson.ast));
    });
});
