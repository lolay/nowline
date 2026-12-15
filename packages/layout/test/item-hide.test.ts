// `hide:` on items (specs/dsl.md style table, specs/rendering.md "Item meta
// line"): each value leaves one part out of the meta line, and the nearest
// setting wins whole (the item's own line, then its `style:`, then
// `default item`). The hidden property keeps its effect.

import type { NowlineFile } from '@nowline/core';
import { describe, expect, it } from 'vitest';
import { layoutRoadmap } from '../src/layout.js';
import type { PositionedItem, PositionedRoadmap, PositionedSwimlane } from '../src/types.js';
import { parseAndResolve } from './helpers.js';

function diagnosticsOf(file: NowlineFile): string[] {
    return (file.$document?.diagnostics ?? []).map((d) => d.message);
}

async function lay(source: string): Promise<PositionedRoadmap> {
    const { file, resolved } = await parseAndResolve(source);
    expect(diagnosticsOf(file)).toEqual([]);
    return layoutRoadmap(file, resolved, {});
}

// For sources whose warnings are the point (an empty list, a key a person
// does not draw): lays out without asserting a clean file.
async function layWithWarnings(source: string): Promise<PositionedRoadmap> {
    const { file, resolved } = await parseAndResolve(source);
    return layoutRoadmap(file, resolved, {});
}

function item(model: PositionedRoadmap, id: string): PositionedItem {
    const lane = model.swimlanes[0] as PositionedSwimlane;
    const found = lane.children.find((c) => c.kind === 'item' && c.id === id);
    if (found?.kind !== 'item') throw new Error(`no item ${id}`);
    return found;
}

const ITEM = 'duration:3w status:in-progress owner:sam remaining:25% capacity:2';

const source = (config: string, items: string) => `nowline v1

config
${config}
roadmap plan start:2026-01-05 length:12w

person sam "Sam"

swimlane s
${items}
`;

describe('hide: on items', () => {
    it('shows every part with no hide:', async () => {
        const a = item(await lay(source('', `  item a ${ITEM}`)), 'a');
        expect(a.metaText).toBe('3w Sam — 25% left');
        expect(a.capacity?.text).toBe('2');
    });

    it('drops each part it names and keeps the rest', async () => {
        const model = await lay(
            source(
                '',
                [
                    `  item rem ${ITEM} hide:remaining`,
                    `  item d ${ITEM} hide:duration`,
                    `  item o ${ITEM} hide:owner`,
                    `  item c ${ITEM} hide:capacity`,
                    `  item all ${ITEM} hide:[remaining, duration, owner, capacity]`,
                ].join('\n'),
            ),
        );
        expect(item(model, 'rem').metaText).toBe('3w Sam');
        expect(item(model, 'd').metaText).toBe('Sam — 25% left');
        expect(item(model, 'o').metaText).toBe('3w — 25% left');
        expect(item(model, 'c').metaText).toBe('3w Sam — 25% left');
        expect(item(model, 'c').capacity).toBeNull();
        expect(item(model, 'all').metaText).toBeUndefined();
        expect(item(model, 'all').capacity).toBeNull();
    });

    it('hides the size token when size: drives the bar', async () => {
        const model = await lay(
            `nowline v1\n\nroadmap r start:2026-01-05\n\nsize med "M" effort:1w\n\nswimlane s\n  item a size:med owner:sam hide:size\n  item b size:med owner:sam hide:duration\n`,
        );
        expect(item(model, 'a').metaText).toBe('sam');
        expect(item(model, 'b').metaText).toBe('M sam');
    });

    it('keeps the bar width, progress and owner of a hidden part', async () => {
        const model = await lay(
            source('', `  item a ${ITEM}\n  item b ${ITEM} hide:[remaining, duration, owner]`),
        );
        const a = item(model, 'a');
        const b = item(model, 'b');
        expect(b.box.width).toBe(a.box.width);
        expect(b.progress).toBe(a.progress);
        expect(b.owner).toBe(a.owner);
    });

    it('takes the nearest setting whole: item line, then style, then default', async () => {
        const model = await lay(
            source(
                'default item hide:remaining\n\nstyle quiet\n  hide: [owner, duration]\n',
                [
                    `  item fromDefault ${ITEM}`,
                    `  item fromStyle ${ITEM} style:quiet`,
                    `  item ownLine ${ITEM} style:quiet hide:capacity`,
                    `  item cleared ${ITEM} style:quiet hide:none`,
                ].join('\n'),
            ),
        );
        expect(item(model, 'fromDefault').metaText).toBe('3w Sam');
        // The style's list replaces the default's, so remaining shows again.
        expect(item(model, 'fromStyle').metaText).toBe('25% left');
        expect(item(model, 'ownLine').metaText).toBe('3w Sam — 25% left');
        expect(item(model, 'ownLine').capacity).toBeNull();
        expect(item(model, 'cleared').metaText).toBe('3w Sam — 25% left');
    });

    it('lets a default line style: carry hide:', async () => {
        const model = await lay(
            source('style quiet\n  hide: owner\n\ndefault item style:quiet\n', `  item a ${ITEM}`),
        );
        expect(item(model, 'a').metaText).toBe('3w — 25% left');
    });

    it('still counts a hidden capacity toward the lane utilization', async () => {
        const lane = (hide: string) =>
            layWithWarnings(
                `nowline v1\n\nroadmap r start:2026-01-05\n\nswimlane s capacity:2\n  item a duration:2w capacity:3${hide}\n`,
            );
        const shown = (await lane('')).swimlanes[0];
        const hidden = (await lane(' hide:capacity')).swimlanes[0];
        expect(item(await lane(' hide:capacity'), 'a').capacity).toBeNull();
        expect(hidden.utilization).not.toBeNull();
        expect(hidden.utilization).toEqual(shown.utilization);
    });

    it('treats an empty list as unset, so the next layer applies', async () => {
        const model = await layWithWarnings(
            source(
                'default item hide:owner\n\nstyle empty\n  hide: []\n',
                [`  item ownEmpty ${ITEM} hide:[]`, `  item styleEmpty ${ITEM} style:empty`].join(
                    '\n',
                ),
            ),
        );
        expect(item(model, 'ownEmpty').metaText).toBe('3w — 25% left');
        expect(item(model, 'styleEmpty').metaText).toBe('3w — 25% left');
    });

    it('does not make a person style authored when it sets only hide:', async () => {
        const model = await layWithWarnings(
            `nowline v1\n\nconfig\n\nstyle quiet\n  hide: duration\n\nroadmap r start:2026-01-05\n\nperson sam "Sam" style:quiet\n\nswimlane s\n  item a duration:2w owner:sam\n`,
        );
        expect(item(model, 'a').metaText).toBe('2w Sam');
        expect(item(model, 'a').metaRuns).toBeUndefined();
    });
});
