import { describe, expect, it } from 'vitest';
import { locate, locateAfter, parseDocument, services } from '../helpers.js';

// A `color` id lives in a namespace of its own (specs/dsl.md rule 17q), so a
// color and a style may share an id. Definition, references and rename work on
// the shared entity index and must never mistake one for the other: the color
// stays out of that index, and hover still describes its declaration.
const sample = `nowline v1

config

color brand light:#2f855a dark:#48bb78

style brand
  bg: brand

roadmap r "R"

swimlane s
  item x duration:1w style:brand
`;

const uri = (doc: { uri: { toString(): string } }) => doc.uri.toString();

describe('LSP: a color and a style with the same id', () => {
    it('go-to-definition on style:brand lands on the style, not the color', async () => {
        const doc = await parseDocument(sample);
        const links = await services().Nowline.lsp.DefinitionProvider!.getDefinition(doc, {
            textDocument: { uri: uri(doc) },
            position: locateAfter(sample, 'style:'),
        });
        expect(links).toHaveLength(1);
        const styleName = locateAfter(sample, 'style ');
        expect(links![0].targetSelectionRange.start).toEqual(styleName);
    });

    it('renaming style:brand renames the style and leaves the color alone', async () => {
        const doc = await parseDocument(sample);
        const edit = await services().Nowline.lsp.RenameProvider!.rename(doc, {
            textDocument: { uri: uri(doc) },
            position: locateAfter(sample, 'style:'),
            newName: 'chip',
        });
        const starts = (edit?.changes?.[uri(doc)] ?? []).map((e) => e.range.start);
        expect(starts).toContainEqual(locateAfter(sample, 'style '));
        expect(starts).toContainEqual(locateAfter(sample, 'style:'));
        expect(starts).not.toContainEqual(locateAfter(sample, 'color '));
    });

    it('offers no rename or references from the color declaration', async () => {
        const doc = await parseDocument(sample);
        const position = locateAfter(sample, 'color ');
        const lsp = services().Nowline.lsp;
        expect(
            await lsp.RenameProvider!.prepareRename(doc, {
                textDocument: { uri: uri(doc) },
                position,
            }),
        ).toBeUndefined();
        const refs = await lsp.ReferencesProvider!.findReferences(doc, {
            textDocument: { uri: uri(doc) },
            position,
            context: { includeDeclaration: true },
        });
        expect(refs ?? []).toEqual([]);
    });

    it('hover on the style reference describes the style', async () => {
        const doc = await parseDocument(sample);
        const hover = await services().Nowline.lsp.HoverProvider!.getHoverContent(doc, {
            textDocument: { uri: uri(doc) },
            position: locateAfter(sample, 'style:'),
        });
        expect((hover?.contents as { value: string } | undefined)?.value).toContain(
            '**style `brand`**',
        );
    });

    it('hover on the color declaration still describes the color', async () => {
        const doc = await parseDocument(sample);
        const hover = await services().Nowline.lsp.HoverProvider!.getHoverContent(doc, {
            textDocument: { uri: uri(doc) },
            position: locate(sample, 'brand', 0),
        });
        expect((hover?.contents as { value: string } | undefined)?.value).toContain(
            '**color `brand`**',
        );
    });
});
