import { describe, expect, it } from 'vitest';
import {
    type DefaultDeclaration,
    type EntityProperty,
    isDefaultDeclaration,
    isItemDeclaration,
    isSwimlaneDeclaration,
    type NowlineFile,
} from '../../src/generated/ast.js';
import { trackNodes } from '../../src/language/ast-walk.js';
import { withDefaultProps } from '../../src/language/default-props.js';
import { propValues } from '../../src/util/props.js';
import { parse } from '../helpers.js';

// specs/dsl.md § Defaults: a `default <entity>` line applies the keys in
// DEFAULT_APPLIED_KEYS to every entity of its type that does not set them.

function defaultsOf(file: NowlineFile): Map<string, DefaultDeclaration> {
    const defaults = new Map<string, DefaultDeclaration>();
    for (const entry of file.configEntries) {
        if (isDefaultDeclaration(entry) && !defaults.has(entry.entityType)) {
            defaults.set(entry.entityType, entry);
        }
    }
    return defaults;
}

/** Each item's applied properties as `key=value[,value]`, in order. */
async function appliedItemProps(defaultLine: string, items: string[]): Promise<string[][]> {
    const source = [
        'nowline v1',
        'config',
        defaultLine,
        'roadmap r start:2026-01-05',
        'swimlane s',
        ...items.map((item) => `  ${item}`),
        '',
    ].join('\n');
    const { ast } = await parse(source, { validate: false });
    const defaults = defaultsOf(ast);
    return [...trackNodes(ast.roadmapEntries.filter(isSwimlaneDeclaration))]
        .filter(isItemDeclaration)
        .map((item) => summarize(withDefaultProps('item', item.properties, defaults)));
}

function summarize(props: EntityProperty[]): string[] {
    return props.map((p) => `${p.key}=${propValues([p], p.key).join(',')}`);
}

describe('withDefaultProps', () => {
    it('adds the applied keys an item does not set', async () => {
        const [props] = await appliedItemProps(
            'default item status:at-risk labels:[a, b] capacity:2',
            ['item x duration:1w'],
        );
        expect(props).toEqual(['duration=1w', 'status=at-risk', 'labels=a,b', 'capacity=2']);
    });

    it("lets the item's own value win the whole key", async () => {
        const [props] = await appliedItemProps('default item status:at-risk labels:[a, b]', [
            'item x duration:1w status:done labels:[c]',
        ]);
        expect(props).toEqual(['duration=1w', 'status=done', 'labels=c']);
    });

    it('skips style keys and keys a default does not apply', async () => {
        const [props] = await appliedItemProps('default item shadow:subtle style:s owner:sam', [
            'item x duration:1w',
        ]);
        expect(props).toEqual(['duration=1w']);
    });

    it('returns the same array when nothing applies', async () => {
        const { ast } = await parse(
            'nowline v1\nconfig\ndefault item status:done\nroadmap r\nswimlane s\n  item x duration:1w status:planned\n',
            { validate: false },
        );
        const item = [...trackNodes(ast.roadmapEntries.filter(isSwimlaneDeclaration))].find(
            isItemDeclaration,
        );
        if (!item) throw new Error('no item');
        expect(withDefaultProps('item', item.properties, defaultsOf(ast))).toBe(item.properties);
        expect(withDefaultProps('item', item.properties, undefined)).toBe(item.properties);
        expect(withDefaultProps('roadmap', item.properties, defaultsOf(ast))).toBe(item.properties);
    });

    it('applies owner and status to a swimlane', async () => {
        const { ast } = await parse(
            'nowline v1\nconfig\ndefault swimlane owner:web status:at-risk link:https://example.com\nroadmap r\nswimlane s\n  item x duration:1w\n',
            { validate: false },
        );
        const lane = ast.roadmapEntries.find(isSwimlaneDeclaration);
        if (!lane) throw new Error('no lane');
        expect(summarize(withDefaultProps('swimlane', lane.properties, defaultsOf(ast)))).toEqual([
            'owner=web',
            'status=at-risk',
        ]);
    });
});

// specs/dsl.md § Defaults, "Unsetting a key": `none` (or `[]`) keeps the
// default off and then reads as no key at all.
describe('withDefaultProps: unsetting a key', () => {
    it('keeps each default off and drops the unset keys', async () => {
        const props = await appliedItemProps(
            'default item status:at-risk labels:[a, b] capacity:2',
            [
                'item x duration:1w status:none labels:none capacity:none',
                'item y duration:1w labels:[]',
            ],
        );
        expect(props).toEqual([['duration=1w'], ['duration=1w', 'status=at-risk', 'capacity=2']]);
    });

    // `findProp` reads the first occurrence, so a later duplicate stays unset.
    it('drops a later duplicate of an unset key', async () => {
        const props = await appliedItemProps('', ['item x duration:1w owner:none owner:sam']);
        expect(props).toEqual([['duration=1w']]);
    });

    it('drops an unset key with no default line', async () => {
        const props = await appliedItemProps('', ['item x duration:1w owner:none status:none']);
        expect(props).toEqual([['duration=1w']]);
    });

    it("does not apply a default line's own none", async () => {
        const props = await appliedItemProps('default item status:none labels:[] capacity:2', [
            'item x duration:1w',
        ]);
        expect(props).toEqual([['duration=1w', 'capacity=2']]);
    });

    it('drops unset keys for an entity no default applies to', async () => {
        const { ast } = await parse(
            'nowline v1\nroadmap r owner:none status:none author:"A"\nswimlane s\n  item x duration:1w\n',
            { validate: false },
        );
        const roadmap = ast.roadmapDecl;
        if (!roadmap) throw new Error('no roadmap');
        expect(summarize(withDefaultProps('roadmap', roadmap.properties, undefined))).toEqual([
            'author=A',
        ]);
        expect(summarize(withDefaultProps('wave', roadmap.properties, undefined))).toEqual([
            'author=A',
        ]);
    });

    it('cancels a default swimlane owner', async () => {
        const { ast } = await parse(
            'nowline v1\nconfig\ndefault swimlane owner:web\nroadmap r\nswimlane s owner:none\n  item x duration:1w\n',
            { validate: false },
        );
        const lane = ast.roadmapEntries.find(isSwimlaneDeclaration);
        if (!lane) throw new Error('no lane');
        expect(withDefaultProps('swimlane', lane.properties, defaultsOf(ast))).toEqual([]);
    });
});
