import { describe, expect, it } from 'vitest';
import { locate, parseAndValidate, parseDocument, services } from '../helpers.js';

// specs/break.md §12 m1.s1: the grammar parses `break` lines, and the editor
// providers (symbols, hover, completion, references) must not trip over them yet.
const sample = `nowline v1

roadmap demo "Demo" start:2026-01-05 scale:1w

anchor kickoff date:2026-01-05

swimlane backend "Backend"
  item api "API v2" duration:4w after:kickoff
    description "Why"
    break after:2w duration:1w
  item web "Web" duration:2w after:api
`;

describe('editor providers on an item with breaks', () => {
    it('document symbols list the items and ignore the break', async () => {
        const doc = await parseDocument(sample);
        const provider = services().Nowline.lsp.DocumentSymbolProvider!;
        const [roadmap] = await provider.getSymbols(doc, {
            textDocument: { uri: doc.uri.toString() },
        });
        const lane = roadmap.children!.find((c) => c.name === 'backend')!;
        expect(lane.children!.map((c) => c.name)).toEqual(['api', 'web']);
    });

    it('hover on the item still renders', async () => {
        const doc = await parseDocument(sample);
        const provider = services().Nowline.lsp.HoverProvider!;
        const hover = await provider.getHoverContent(doc, {
            textDocument: { uri: doc.uri.toString() },
            position: locate(sample, 'api', 0),
        });
        expect((hover!.contents as { value: string }).value).toContain('API v2');
    });

    it('validation raises no parse error for the break line', async () => {
        const diagnostics = await parseAndValidate(sample);
        expect(diagnostics.filter((d) => d.severity === 1)).toEqual([]);
    });
});
