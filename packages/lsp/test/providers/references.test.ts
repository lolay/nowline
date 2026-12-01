import { describe, expect, it } from 'vitest';
import { locate, parseDocument, services } from '../helpers.js';

const sample = `nowline v1

roadmap demo "Demo" start:2026-01-05 scale:1w

anchor kickoff date:2026-01-05

swimlane backend "Backend"
  item api "API" duration:2w after:kickoff
  item deploy "Deploy" duration:1w after:api before:cutoff
  item cutoff "Cutoff" duration:1w
`;

describe('NowlineReferencesProvider', () => {
    it('finds every usage of an item id and its declaration', async () => {
        const doc = await parseDocument(sample);
        const provider = services().Nowline.lsp.ReferencesProvider!;
        const refs = await provider.findReferences(doc, {
            textDocument: { uri: doc.uri.toString() },
            position: locate(sample, 'api', 0),
            context: { includeDeclaration: true },
        });
        // Declaration + one `after:api` usage.
        expect(refs).toHaveLength(2);
    });

    // `none` unsets a key (specs/dsl.md § Defaults, "Unsetting a key").
    it('finds no references from an unset owner:none', async () => {
        const src = `${sample}swimlane ops "Ops" owner:none\n  item x "X" duration:1w status:none\n`;
        const doc = await parseDocument(src);
        const provider = services().Nowline.lsp.ReferencesProvider!;
        const refs = await provider.findReferences(doc, {
            textDocument: { uri: doc.uri.toString() },
            position: locate(src, 'none', 0),
            context: { includeDeclaration: true },
        });
        expect(refs).toEqual([]);
    });

    it('omits the declaration when includeDeclaration is false', async () => {
        const doc = await parseDocument(sample);
        const provider = services().Nowline.lsp.ReferencesProvider!;
        const refs = await provider.findReferences(doc, {
            textDocument: { uri: doc.uri.toString() },
            position: locate(sample, 'api', 1),
            context: { includeDeclaration: false },
        });
        expect(refs).toHaveLength(1);
    });

    it('finds usages from the reference site itself', async () => {
        const doc = await parseDocument(sample);
        const provider = services().Nowline.lsp.ReferencesProvider!;
        // Position cursor on "kickoff" inside `after:kickoff`.
        const refs = await provider.findReferences(doc, {
            textDocument: { uri: doc.uri.toString() },
            position: locate(sample, 'kickoff', 1),
            context: { includeDeclaration: true },
        });
        expect(refs).toHaveLength(2);
    });

    it('finds usages of a config-section style declaration', async () => {
        const styleSample = `nowline v1

config

style flagged "Flagged"
  bg: red

roadmap demo "Demo" start:2026-01-05 scale:1w

label danger "Danger" style:flagged

swimlane backend "Backend"
  item api "API" duration:2w style:flagged
`;
        const doc = await parseDocument(styleSample);
        const provider = services().Nowline.lsp.ReferencesProvider!;
        const refs = await provider.findReferences(doc, {
            textDocument: { uri: doc.uri.toString() },
            position: locate(styleSample, 'flagged', 0),
            context: { includeDeclaration: true },
        });
        // Declaration + two `style:flagged` references.
        expect(refs).toHaveLength(3);
    });
});

describe('NowlineReferencesProvider: break references', () => {
    const source = `nowline v1

roadmap demo "Demo" start:2026-01-05 scale:1w

wave build "Build"
wave launch "Launch"

swimlane backend "Backend"
  item base "Base" duration:1w wave:build
  item api "API" duration:6w
    break after:base before:launch
`;

    it('finds an id used in a break `after:` and `before:`', async () => {
        const doc = await parseDocument(source);
        const provider = services().Nowline.lsp.ReferencesProvider!;
        for (const [id, line] of [
            ['base', 'break after:base'],
            ['launch', 'before:launch'],
        ] as const) {
            const refs = await provider.findReferences(doc, {
                textDocument: { uri: doc.uri.toString() },
                position: locate(source, id, 0),
                context: { includeDeclaration: false },
            });
            expect(refs, id).toHaveLength(1);
            const lineText = source.split('\n')[refs[0].range.start.line];
            expect(lineText, id).toContain(line);
        }
    });

    it('finds the usage from the reference inside the break', async () => {
        const doc = await parseDocument(source);
        const refs = await services().Nowline.lsp.ReferencesProvider!.findReferences(doc, {
            textDocument: { uri: doc.uri.toString() },
            position: locate(source, 'base', 1),
            context: { includeDeclaration: true },
        });
        // Declaration plus the break's `after:base`.
        expect(refs).toHaveLength(2);
    });
});
