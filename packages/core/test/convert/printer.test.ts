import { URI } from 'langium';
import { describe, expect, it } from 'vitest';
import { printNowlineFile } from '../../src/convert/printer.js';
import { type JsonAstNode, serializeToJson } from '../../src/convert/schema.js';
import type { NowlineFile } from '../../src/generated/ast.js';
import { getServices } from '../helpers.js';

let counter = 0;

async function canonical(source: string): Promise<string> {
    const { shared } = getServices();
    const doc = shared.workspace.LangiumDocumentFactory.fromString<NowlineFile>(
        source,
        URI.parse(`memory:///printer-${++counter}.nowline`),
    );
    await shared.workspace.DocumentBuilder.build([doc], { validation: false });
    return printNowlineFile(serializeToJson(doc, source).ast);
}

describe('printNowlineFile: roadmap style keys', () => {
    const roadmap = 'roadmap r "R"\nswimlane s "S"\n  item x "X" duration:1w\n';

    // `non-working` follows `minor-grid` in the canonical key order. A key
    // missing from the order sorts after every listed one, so this also holds
    // before `non-working` is listed; it pins the order against a reshuffle.
    it('prints minor-grid:true before non-working:show', async () => {
        const out = await canonical(
            `config\ndefault roadmap non-working:show minor-grid:true\n${roadmap}`,
        );
        const line = out.split('\n').find((l) => l.includes('default roadmap'));
        expect(line).toBeDefined();
        expect(line).toContain('minor-grid:true');
        expect(line).toContain('non-working:show');
        expect(line?.indexOf('minor-grid:true')).toBeLessThan(
            line?.indexOf('non-working:show') ?? -1,
        );
    });

    it('prints non-working after every other roadmap style key', async () => {
        const out = await canonical(
            `config\ndefault roadmap non-working:show timeline-position:both header-position:above minor-grid:true\n${roadmap}`,
        );
        const line = out.split('\n').find((l) => l.includes('default roadmap')) ?? '';
        const keys = [...line.matchAll(/([\w-]+):/g)].map((m) => m[1]);
        expect(keys).toEqual(['header-position', 'timeline-position', 'minor-grid', 'non-working']);
    });

    it('prints attribution-position with the roadmap style keys, ahead of non-working', async () => {
        const out = await canonical(
            `config\ndefault roadmap non-working:show attribution-position:header minor-grid:true\n${roadmap}`,
        );
        const line = out.split('\n').find((l) => l.includes('default roadmap')) ?? '';
        const keys = [...line.matchAll(/([\w-]+):/g)].map((m) => m[1]);
        expect(keys).toEqual(['minor-grid', 'attribution-position', 'non-working']);
        expect(await canonical(out)).toBe(out);
    });

    it('round-trips the key', async () => {
        const once = await canonical(`config\ndefault roadmap non-working:show\n${roadmap}`);
        expect(once).toContain('default roadmap non-working:show');
        expect(await canonical(once)).toBe(once);
    });
});

describe('printNowlineFile: calendar declarations', () => {
    const roadmap = 'roadmap r "R"\nswimlane s "S"\n  item x "X" duration:1w\n';

    async function toJson(source: string): Promise<JsonAstNode> {
        const { shared } = getServices();
        const doc = shared.workspace.LangiumDocumentFactory.fromString<NowlineFile>(
            source,
            URI.parse(`memory:///printer-json-${++counter}.nowline`),
        );
        await shared.workspace.DocumentBuilder.build([doc], { validation: false });
        return serializeToJson(doc, source).ast;
    }

    it('orders keys date, every, start, end', async () => {
        const out = await canonical(
            `config\nnon-working x "X" every:[sat, sun] end:2026-03-01 start:2026-01-01\n${roadmap}`,
        );
        expect(out).toContain(
            '\nnon-working x "X" every:[sat, sun] start:2026-01-01 end:2026-03-01\n',
        );
    });

    it('prints the keywords of a declaration as written, not as a type name', async () => {
        const out = await canonical(
            `config\nnon-working a date:2026-01-01\nworking b date:2026-01-02\n${roadmap}`,
        );
        expect(out).toContain('\nnon-working a date:2026-01-01\n');
        expect(out).toContain('\nworking b date:2026-01-02\n');
        expect(out).not.toContain('nonworking');
    });

    it('keeps config entries in source order', async () => {
        const out = await canonical(
            `config\n\nstyle calm\n  bg: blue\n\nnon-working a date:2026-01-01\nworking b date:2026-01-02\ndefault item style:calm\n\n${roadmap}`,
        );
        const heads = out
            .split('\n')
            .filter((l) => /^(style|non-working|working|default) /.test(l))
            .map((l) => l.split(' ')[0]);
        expect(heads).toEqual(['style', 'non-working', 'working', 'default']);
    });

    it('prints a one-element list bare', async () => {
        const out = await canonical(`config\nnon-working h date:[2026-01-01]\n${roadmap}`);
        expect(out).toContain('\nnon-working h date:2026-01-01\n');
        expect(out).not.toContain('date:[');
    });

    // One case per property shape of specs/working-calendar.md §4.
    const shapes: Array<[string, string]> = [
        ['a single date', 'non-working h "Holiday" date:2026-12-25'],
        ['a date list', 'non-working h "Holidays" date:[2026-12-24, 2026-12-25]'],
        ['a range', 'working h "Crunch" start:2026-01-10 end:2026-01-12'],
        ['a recurrence', 'non-working weekend "Weekend" every:[fri, sat]'],
        ['a bounded recurrence', 'non-working every:fri start:2026-01-12 end:2026-01-25'],
        ['a half-open recurrence', 'working every:sat start:2026-01-12'],
        ['no id, title or properties', 'non-working'],
    ];

    for (const [name, declaration] of shapes) {
        const source = `config\n\n${declaration}\n\n${roadmap}`;

        it(`text -> json -> text is stable for ${name}`, async () => {
            const text = await canonical(source);
            expect(text).toContain(`\n${declaration}\n`);
            expect(printNowlineFile(await toJson(text))).toBe(text);
        });

        it(`json -> text -> json is stable for ${name}`, async () => {
            const firstJson = await toJson(await canonical(source));
            const secondJson = await toJson(printNowlineFile(firstJson));
            expect(stripPositions(secondJson)).toEqual(stripPositions(firstJson));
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

describe('printNowlineFile: color declarations', () => {
    const roadmap = 'roadmap r "R"\nswimlane s "S"\n  item x "X" duration:1w\n';

    it('prints the keyword and the theme keys in light, dark, grayscale order', async () => {
        const out = await canonical(
            `config\ncolor brand "Brand" grayscale:gray dark:#48bb78 link:https://example.com light:#2f855a\n  description "Customer brand"\n${roadmap}`,
        );
        expect(out).toContain(
            '\ncolor brand "Brand" light:#2f855a dark:#48bb78 grayscale:gray link:https://example.com\n  description "Customer brand"\n',
        );
    });

    it('round-trips a palette and the styles that name it', async () => {
        const source = `config\n\ncolor brand light:#2f855a dark:#48bb78\n\ncolor edge dark:none\n\nstyle chip\n  bg: brand\n\ndefault item fg:edge\n\n${roadmap}`;
        const once = await canonical(source);
        expect(await canonical(once)).toBe(once);
        expect(once).toContain('\ncolor edge dark:none\n');
        expect(once).toContain('\ndefault item fg:edge\n');
    });
});

describe('printNowlineFile: roadmap description', () => {
    it('prints the description indented under the roadmap line', async () => {
        const src =
            'nowline v1\n\nroadmap r "R" owner:sam status:at-risk\n  description "Why this roadmap exists"\n\nswimlane s "S"\n  item x "X" duration:1w\n';
        const out = await canonical(src);
        expect(out).toContain(
            'roadmap r "R" status:at-risk owner:sam\n  description "Why this roadmap exists"\n',
        );
        expect(await canonical(out)).toBe(out);
    });
});

describe('printNowlineFile: item breaks', () => {
    const head = 'roadmap r "R"\nswimlane s "S"\n';

    it('prints the description, then each break one level deeper', async () => {
        const out = await canonical(
            `${head}  item a "A" duration:6w\n    description "Why"\n    break after:2w duration:1w\n    break after:1w before:launch\n`,
        );
        expect(out).toContain(
            '  item a "A" duration:6w\n    description "Why"\n    break after:2w duration:1w\n    break after:1w before:launch\n',
        );
    });

    it('prints a break with no description right under the item', async () => {
        const out = await canonical(
            `${head}  item a duration:4w\n    break after:2w duration:1w\n`,
        );
        expect(out).toContain('  item a duration:4w\n    break after:2w duration:1w\n');
    });

    it('prints a break keys in the order after, before, duration', async () => {
        const out = await canonical(
            `${head}  item a duration:4w\n    break duration:2w before:2026-01-26\n    break before:20% duration:1w\n    break before:x after:y\n`,
        );
        const lines = out.split('\n').filter((l) => l.trim().startsWith('break'));
        expect(lines.map((l) => l.trim())).toEqual([
            'break before:2026-01-26 duration:2w',
            'break before:20% duration:1w',
            'break after:y before:x',
        ]);
    });

    it('keeps the item itself in the global key order', async () => {
        const out = await canonical(
            `${head}  item a owner:x duration:4w\n    break duration:1w after:2w\n`,
        );
        expect(out).toContain('  item a duration:4w owner:x\n    break after:2w duration:1w\n');
    });

    it('prints an item with no break unchanged, and the next item as a sibling', async () => {
        const out = await canonical(
            `${head}  item a duration:4w\n    break after:2w duration:1w\n  item b duration:1w\n`,
        );
        expect(out).toContain('    break after:2w duration:1w\n  item b duration:1w\n');
    });

    it('is idempotent', async () => {
        const once = await canonical(
            `${head}  item a duration:6w\n    description "Why"\n    break duration:1w after:2w\n`,
        );
        expect(await canonical(once)).toBe(once);
    });
});

// specs/dsl.md § Defaults, "Unsetting a key": the printer writes an unset key
// back as written.
describe('printNowlineFile: unset keys', () => {
    const roadmap = 'roadmap r "R"\nswimlane s "S" owner:none\n';

    it('prints an empty list as []', async () => {
        const out = await canonical(`${roadmap}  item x "X" duration:1w labels:[]\n`);
        expect(out).toContain('item x "X" duration:1w labels:[]');
    });

    it('prints none bare', async () => {
        const out = await canonical(`${roadmap}  item x "X" duration:1w status:none labels:none\n`);
        expect(out).toContain('swimlane s "S" owner:none');
        expect(out).toMatch(/status:none/);
        expect(out).toMatch(/labels:none/);
    });

    // Malformed JSON with neither `value` nor `values` must not print as a
    // valid unset (`owner:[]`).
    it('prints a property with no value fields as key:', () => {
        const ast = {
            $type: 'NowlineFile',
            configEntries: [],
            includes: [],
            roadmapDecl: { $type: 'RoadmapDeclaration', name: 'r', properties: [] },
            roadmapEntries: [
                {
                    $type: 'SwimlaneDeclaration',
                    name: 's',
                    properties: [{ $type: 'EntityProperty', key: 'owner' }],
                    content: [],
                },
            ],
        } as unknown as JsonAstNode;
        expect(printNowlineFile(ast)).toContain('swimlane s owner:\n');
    });

    // Printed bare, `labels:[none]` (NL.E0415) would become a valid unset.
    it('keeps [none] bracketed', async () => {
        const out = await canonical(`${roadmap}  item x "X" duration:1w labels:[none]\n`);
        expect(out).toContain('labels:[none]');
    });
});

describe('printNowlineFile: an empty title', () => {
    const lane = 'swimlane s "S"\n  item x "X" duration:1w\n';

    // `roadmap r ""` draws no header card, so the printer keeps the `""`.
    it('keeps an authored empty roadmap title', async () => {
        const out = await canonical(`roadmap r "" start:2026-01-05\n${lane}`);
        expect(out).toContain('roadmap r "" start:2026-01-05');
    });

    // `declarationHeader` serves every keyword: an authored `""` survives on
    // a swimlane too, where it draws a lane with no frame tab.
    it('keeps an authored empty swimlane title', async () => {
        const out = await canonical(
            'roadmap r start:2026-01-05\nswimlane s ""\n  item x "X" duration:1w\n',
        );
        expect(out).toContain('swimlane s ""');
    });

    it('prints no title for a roadmap that has none', async () => {
        const out = await canonical(`roadmap r start:2026-01-05\n${lane}`);
        expect(out).toContain('roadmap r start:2026-01-05');
    });
});
