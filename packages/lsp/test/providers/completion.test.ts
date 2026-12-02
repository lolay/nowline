import { describe, expect, it } from 'vitest';
import { BUILTIN_STATUSES } from '../../src/references/ast-utils.js';
import { parseDocument, services, validationErrors } from '../helpers.js';

describe('NowlineCompletionProvider', () => {
    it('proposes sequencing-eligible ids inside `after:`, swimlanes other than its own, and no persons', async () => {
        const source = `nowline v1

roadmap demo "Demo" start:2026-01-05 scale:1w

anchor kickoff date:2026-01-05

person sam "Sam Chen"

swimlane platform "Platform"
  item base "Base" duration:1w

swimlane backend "Backend"
  item api "API" duration:2w after:`;
        const doc = await parseDocument(source);
        const provider = services().Nowline.lsp.CompletionProvider!;
        const list = await provider.getCompletion(doc, {
            textDocument: { uri: doc.uri.toString() },
            position: {
                line: source.split('\n').length - 1,
                character: source.split('\n').pop()!.length,
            },
        });
        expect(list).toBeDefined();
        const labels = list!.items.map((i) => i.label);
        // anchors and items are sequencing-eligible
        expect(labels).toContain('kickoff');
        expect(labels).toContain('api');
        // another swimlane is a schedule target (r3.f12); the item's own lane is
        // not (naming it is a circular dependency), and persons never are.
        expect(labels).toContain('platform');
        expect(labels).not.toContain('backend');
        expect(labels).not.toContain('sam');
    });

    it('offers the lane to a milestone continued on an indented line, and not a lane to itself', async () => {
        const labelsAt = async (source: string): Promise<string[]> => {
            const doc = await parseDocument(source);
            const provider = services().Nowline.lsp.CompletionProvider!;
            const lines = source.split('\n');
            const list = await provider.getCompletion(doc, {
                textDocument: { uri: doc.uri.toString() },
                position: { line: lines.length - 1, character: lines[lines.length - 1].length },
            });
            return list!.items.map((i) => i.label);
        };
        const head = 'nowline v1\n\nroadmap demo "Demo" start:2026-01-05 scale:1w\n\n';
        const cont = await labelsAt(
            `${head}swimlane a\n  item a1 duration:1w\nmilestone m "M" \\\n  after:`,
        );
        expect(cont).toContain('a');
        expect(cont).toContain('a1');
        const own = await labelsAt(`${head}swimlane a\n  item a1 duration:1w\nswimlane b after:`);
        expect(own).toContain('a');
        expect(own).not.toContain('b');
    });

    it('proposes exactly the ids a footnote can mark inside `on:`', async () => {
        // Validation rule 13a (NL.E0506): item, swimlane, group, parallel,
        // anchor, milestone and wave draw the number; nothing else does.
        const source = `nowline v1

roadmap demo "Demo" start:2026-01-05 scale:1w

anchor kickoff date:2026-01-05

person sam "Sam Chen"

swimlane backend "Backend"
  item api "API" duration:2w

footnote note "Note" on:`;
        const doc = await parseDocument(source);
        const provider = services().Nowline.lsp.CompletionProvider!;
        const list = await provider.getCompletion(doc, {
            textDocument: { uri: doc.uri.toString() },
            position: {
                line: source.split('\n').length - 1,
                character: source.split('\n').pop()!.length,
            },
        });
        const labels = list!.items.map((i) => i.label);
        expect(labels).toEqual(expect.arrayContaining(['kickoff', 'backend', 'api']));
        expect(labels).not.toContain('sam');
    });

    it('filters `style:` suggestions to style declarations only', async () => {
        const source = `nowline v1

config

style enterprise-style "Enterprise"
  bg: blue

style risky-style
  fg: red

roadmap demo "Demo" start:2026-01-05 scale:1w

label enterprise "Enterprise"

swimlane backend "Backend"
  item api "API" duration:2w style:`;
        const doc = await parseDocument(source);
        const provider = services().Nowline.lsp.CompletionProvider!;
        const list = await provider.getCompletion(doc, {
            textDocument: { uri: doc.uri.toString() },
            position: {
                line: source.split('\n').length - 1,
                character: source.split('\n').pop()!.length,
            },
        });
        expect(list).toBeDefined();
        const labels = list!.items.map((i) => i.label);
        expect(labels).toContain('enterprise-style');
        expect(labels).toContain('risky-style');
        // Items, labels, and swimlanes must NOT appear here.
        expect(labels).not.toContain('api');
        expect(labels).not.toContain('enterprise');
        expect(labels).not.toContain('backend');
    });

    it('proposes built-in icons plus user-declared symbols inside `icon:`', async () => {
        const source = `nowline v1

config

symbol money "Money"
  unicode: "$"

roadmap demo "Demo" start:2026-01-05 scale:1w

swimlane backend "Backend"
  item api "API" duration:2w icon:`;
        const doc = await parseDocument(source);
        const provider = services().Nowline.lsp.CompletionProvider!;
        const list = await provider.getCompletion(doc, {
            textDocument: { uri: doc.uri.toString() },
            position: {
                line: source.split('\n').length - 1,
                character: source.split('\n').pop()!.length,
            },
        });
        expect(list).toBeDefined();
        const labels = list!.items.map((i) => i.label);
        // user-declared symbol
        expect(labels).toContain('money');
        // built-ins
        expect(labels).toContain('shield');
        expect(labels).toContain('warning');
        // the renderer's inline-date pin glyph, which the validator reserves too
        expect(labels).toContain('calendar');
    });

    it('proposes built-in status values inside `status:`', async () => {
        const source = `nowline v1

roadmap demo "Demo" start:2026-01-05 scale:1w

swimlane backend "Backend"
  item api "API" duration:2w status:`;
        const doc = await parseDocument(source);
        const provider = services().Nowline.lsp.CompletionProvider!;
        const list = await provider.getCompletion(doc, {
            textDocument: { uri: doc.uri.toString() },
            position: {
                line: source.split('\n').length - 1,
                character: source.split('\n').pop()!.length,
            },
        });
        expect(list).toBeDefined();
        const labels = list!.items.map((i) => i.label);
        expect(labels).toEqual(
            expect.arrayContaining(['planned', 'in-progress', 'done', 'at-risk', 'blocked']),
        );
    });

    it('proposes the `active` and `completed` status aliases inside `status:`', async () => {
        const source = `nowline v1

roadmap demo "Demo" start:2026-01-05 scale:1w

swimlane backend "Backend"
  item api "API" duration:2w status:`;
        const doc = await parseDocument(source);
        const provider = services().Nowline.lsp.CompletionProvider!;
        const list = await provider.getCompletion(doc, {
            textDocument: { uri: doc.uri.toString() },
            position: {
                line: source.split('\n').length - 1,
                character: source.split('\n').pop()!.length,
            },
        });
        expect(list).toBeDefined();
        const statuses = list!.items.filter((i) => i.detail === 'built-in status');
        expect(statuses.map((i) => i.label)).toEqual(
            expect.arrayContaining(['active', 'completed']),
        );
    });

    it('offers exactly the built-in statuses the validator accepts', async () => {
        // Every completion must validate without a declaration...
        for (const status of BUILTIN_STATUSES) {
            const errors = await validationErrors(`nowline v1

roadmap demo "Demo" start:2026-01-05 scale:1w

swimlane backend "Backend"
  item api "API" duration:2w status:${status}
`);
            expect(errors, `status:${status}`).toEqual([]);
        }
        // ...and every validator built-in must be offered. The validator lists
        // its full set when a custom status collides with a built-in.
        const errors = await validationErrors(`nowline v1

roadmap demo "Demo" start:2026-01-05 scale:1w

status planned

swimlane backend "Backend"
  item api "API" duration:2w
`);
        const builtIns = errors
            .map((m) => /Built-ins: (.+)\.$/.exec(m)?.[1])
            .find((m) => m !== undefined);
        expect(builtIns).toBeDefined();
        expect([...BUILTIN_STATUSES].sort()).toEqual(builtIns!.split(', ').sort());
    });

    it('proposes custom status declarations alongside the built-ins', async () => {
        const source = `nowline v1

roadmap demo "Demo" start:2026-01-05 scale:1w

status review "In review"

swimlane backend "Backend"
  item api "API" duration:2w status:`;
        const doc = await parseDocument(source);
        const provider = services().Nowline.lsp.CompletionProvider!;
        const list = await provider.getCompletion(doc, {
            textDocument: { uri: doc.uri.toString() },
            position: {
                line: source.split('\n').length - 1,
                character: source.split('\n').pop()!.length,
            },
        });
        expect(list).toBeDefined();
        const labels = list!.items.map((i) => i.label);
        expect(labels).toContain('review');
        expect(labels).toContain('done');
    });
});

describe('NowlineCompletionProvider: break', () => {
    const head = `nowline v1

roadmap demo "Demo" start:2026-01-05 scale:1w

anchor kickoff date:2026-01-05

wave build "Build"
wave launch "Launch"

swimlane backend "Backend"
`;

    async function labelsAt(source: string): Promise<string[]> {
        const doc = await parseDocument(source);
        const lines = source.split('\n');
        const list = await services().Nowline.lsp.CompletionProvider!.getCompletion(doc, {
            textDocument: { uri: doc.uri.toString() },
            position: { line: lines.length - 1, character: lines[lines.length - 1].length },
        });
        return list!.items.map((i) => i.label);
    }

    it('offers `break` as a child line of an item, with or without a description', async () => {
        expect(await labelsAt(`${head}  item api duration:4w\n    `)).toContain('break');
        expect(
            await labelsAt(`${head}  item api duration:4w\n    description "Why"\n    `),
        ).toEqual(['break']);
    });

    it('offers another `break`, never a `description`, under a break line', async () => {
        const labels = await labelsAt(
            `${head}  item api duration:4w\n    break after:2w duration:1w\n    `,
        );
        expect(labels).toContain('break');
        expect(labels).not.toContain('description');
    });

    it('offers after, before and duration as keys on a break line and nothing else', async () => {
        const labels = await labelsAt(`${head}  item api duration:4w\n    break `);
        expect(labels).toEqual(['after', 'before', 'duration']);
    });

    it('does not offer a key the break line already has', async () => {
        const labels = await labelsAt(`${head}  item api duration:4w\n    break after:2w `);
        expect(labels).toEqual(['before', 'duration']);
    });

    it('offers ids and waves, and no keywords, inside a break value', async () => {
        for (const key of ['after', 'before']) {
            const labels = await labelsAt(`${head}  item api duration:4w\n    break ${key}:`);
            expect(labels, key).toEqual(
                expect.arrayContaining(['kickoff', 'api', 'build', 'launch']),
            );
            expect(labels, key).not.toContain('backend');
            expect(labels, key).not.toContain('break');
            expect(labels, key).not.toContain('person');
        }
    });

    it('offers no break keys on an item line', async () => {
        const labels = await labelsAt(`${head}  item api duration:4w `);
        expect(labels).not.toContain('duration');
        expect(labels).not.toContain('after');
    });
});
