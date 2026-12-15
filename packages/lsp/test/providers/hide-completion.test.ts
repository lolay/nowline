import { describe, expect, it } from 'vitest';
import { CompletionItemKind } from '../../src/lsp-protocol.js';
import { parseDocument, services } from '../helpers.js';

// `hide:` offers the parts the entity around the cursor draws (specs/dsl.md
// style table): every part on an item or in a style block, owner and capacity
// on a swimlane, owner on a group or parallel.

async function completionItems(source: string) {
    const doc = await parseDocument(source);
    const list = await services().Nowline.lsp.CompletionProvider!.getCompletion(doc, {
        textDocument: { uri: doc.uri.toString() },
        position: {
            line: source.split('\n').length - 1,
            character: source.split('\n').pop()!.length,
        },
    });
    return list?.items ?? [];
}

const enumMembers = (items: { kind?: number; label: string }[]) =>
    items.filter((i) => i.kind === CompletionItemKind.EnumMember).map((i) => i.label);

const ALL = ['remaining', 'duration', 'size', 'owner', 'capacity', 'status'];

describe('hide: completion', () => {
    it('offers every part and none on an item line', async () => {
        const items = await completionItems(
            'nowline v1\n\nroadmap r\n\nswimlane s\n  item x hide:',
        );
        expect(enumMembers(items)).toEqual([...ALL, 'none']);
    });

    it('offers every part in a style block', async () => {
        const items = await completionItems('nowline v1\n\nconfig\n\nstyle quiet\n  hide:');
        expect(enumMembers(items)).toEqual([...ALL, 'none']);
    });

    it('offers owner and capacity on a swimlane line', async () => {
        const items = await completionItems('nowline v1\n\nroadmap r\n\nswimlane s hide:');
        expect(enumMembers(items)).toEqual(['owner', 'capacity', 'none']);
    });

    it('offers owner on a group line and a default parallel line', async () => {
        const group = await completionItems(
            'nowline v1\n\nroadmap r\n\nswimlane s\n  group g hide:',
        );
        expect(enumMembers(group)).toEqual(['owner', 'none']);
        const parallel = await completionItems('nowline v1\n\nconfig\n\ndefault parallel hide:');
        expect(enumMembers(parallel)).toEqual(['owner', 'none']);
    });

    it('leaves none out inside a list', async () => {
        const items = await completionItems('nowline v1\n\nroadmap r\n\nswimlane s hide:[owner, ');
        expect(enumMembers(items)).toEqual(['owner', 'capacity']);
    });
});
