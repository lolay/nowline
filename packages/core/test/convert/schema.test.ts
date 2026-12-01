import { URI } from 'langium';
import { describe, expect, it } from 'vitest';
import { serializeToJson } from '../../src/convert/schema.js';
import type { NowlineFile } from '../../src/generated/ast.js';
import { getServices } from '../helpers.js';

const SOURCE = 'nowline v1\n\nroadmap r "R" start:2026-01-05\n\nswimlane s\n  item a duration:1w\n';

async function build(uri: string) {
    const { shared } = getServices();
    const doc = shared.workspace.LangiumDocumentFactory.fromString<NowlineFile>(
        SOURCE,
        URI.parse(uri),
    );
    await shared.workspace.DocumentBuilder.build([doc], { validation: false });
    return doc;
}

describe('serializeToJson', () => {
    it('defaults file.uri to the document URI', async () => {
        const doc = await build('memory:///schema-default.nowline');
        expect(serializeToJson(doc, SOURCE).file.uri).toBe(doc.uri.toString());
    });

    it('emits the uri option verbatim, without percent-encoding', async () => {
        const doc = await build('memory:///schema-override.nowline');
        const uri = 'file:///tmp/a dir/é#%.nowline';
        const out = serializeToJson(doc, SOURCE, { uri });
        expect(out.file.uri).toBe(uri);
        // Only the envelope changes; the AST is the same as without the option.
        expect(out.ast).toEqual(serializeToJson(doc, SOURCE).ast);
    });

    it('emits $position by default and omits it when includePositions is false', async () => {
        const doc = await build('memory:///schema-positions.nowline');
        expect(serializeToJson(doc, SOURCE).ast.$position?.start).toEqual({
            line: 1,
            column: 1,
            offset: 0,
        });
        const bare = JSON.stringify(serializeToJson(doc, SOURCE, { includePositions: false }));
        expect(bare).not.toContain('$position');
    });

    // specs/break.md §8: Langium initializes every array, so without the omit rule each
    // item would gain `"breaks": []` and every existing file's JSON would change.
    it('omits an empty breaks array so a file with no break is unchanged', async () => {
        const doc = await build('memory:///schema-no-breaks.nowline');
        const json = JSON.stringify(serializeToJson(doc, SOURCE));
        expect(json).not.toContain('"breaks"');
        expect(json).toContain('"properties"');
    });

    it('emits breaks, with their properties, when an item has them', async () => {
        const source = `${SOURCE}    description "Why"
    break after:2w duration:1w
`;
        const { shared } = getServices();
        const doc = shared.workspace.LangiumDocumentFactory.fromString<NowlineFile>(
            source,
            URI.parse('memory:///schema-breaks.nowline'),
        );
        await shared.workspace.DocumentBuilder.build([doc], { validation: false });
        const out = serializeToJson(doc, source, { includePositions: false });
        const lane = (
            out.ast.roadmapEntries as Array<{ content: Array<Record<string, unknown>> }>
        )[0];
        const item = lane.content[0] as {
            description: unknown;
            breaks: Array<{ $type: string; properties: Array<{ key: string; value: string }> }>;
        };
        expect(item.description).toBeDefined();
        expect(item.breaks).toHaveLength(1);
        expect(item.breaks[0].$type).toBe('BreakDeclaration');
        expect(item.breaks[0].properties.map((p) => [p.key, p.value])).toEqual([
            ['after', '2w'],
            ['duration', '1w'],
        ]);
    });
});
