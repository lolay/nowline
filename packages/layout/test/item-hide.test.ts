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

describe('hide:status', () => {
    const narrow = (config: string, items: string) => `nowline v1

config
${config}
roadmap plan start:2026-11-02 scale:1w length:8w

swimlane s
${items}
`;
    const lines = (i: PositionedItem) => i.titleLines ?? [i.title];

    it('leaves the dot out and keeps the status tint', async () => {
        const model = await lay(
            narrow(
                '',
                '  item a duration:2w status:done\n  item b duration:2w status:done hide:status',
            ),
        );
        const a = item(model, 'a');
        const b = item(model, 'b');
        expect(a.statusHidden).toBeUndefined();
        expect(b.statusHidden).toBe(true);
        expect(b.status).toBe('done');
        expect(b.style.bg).toBe(a.style.bg);
        expect(b.style.fg).toBe(a.style.fg);
    });

    it('does not spill a dot from a narrow bar', async () => {
        const model = await lay(
            narrow(
                'default item hide:status',
                '  item a "N" duration:1d status:at-risk\n  item b "N" duration:1d status:at-risk hide:none',
            ),
        );
        expect(item(model, 'a').dotSpills).toBe(false);
        expect(item(model, 'a').dotSpillCx).toBeNull();
        expect(item(model, 'b').dotSpills).toBe(true);
        expect(item(model, 'a').decorationsRightX).toBeLessThan(item(model, 'b').decorationsRightX);
    });

    it("gives the title's first line the dot's room", async () => {
        const model = await lay(
            narrow(
                '',
                '  item a "Done work" duration:12d status:done\n  item b "Done work" duration:12d status:done hide:status',
            ),
        );
        expect(lines(item(model, 'a'))).toEqual(['Done', 'work']);
        expect(lines(item(model, 'b'))).toEqual(['Done work']);
    });

    it("keeps a link tile in a bar that only lacked the dot's column", async () => {
        const model = await lay(
            narrow(
                '',
                '  item a "A" duration:4d link:https://example.com\n  item b "B" duration:4d link:https://example.com hide:status',
            ),
        );
        expect(item(model, 'a').iconSpills).toBe(true);
        expect(item(model, 'b').iconSpills).toBe(false);
    });

    it('moves a before: glyph into the corner the dot left', async () => {
        const model = await lay(
            narrow(
                '',
                '  item a duration:2w before:2026-12-31\n  item b duration:2w before:2026-12-31 hide:status',
            ),
        );
        const right = (i: PositionedItem) => {
            const pin = i.inlineDatePins?.find((p) => p.side === 'before');
            if (!pin) throw new Error('no before pin');
            return i.box.x + i.box.width - (pin.glyphTopLeft.x + pin.glyphSize);
        };
        expect(right(item(model, 'a'))).toBe(21);
        expect(right(item(model, 'b'))).toBe(6);
    });

    it("keeps a before: glyph left of a footnote run that took the dot's place", async () => {
        const model = await lay(
            narrow(
                '',
                '  item a duration:2w before:2026-12-31\n  item b duration:2w before:2026-12-31 hide:status\nfootnote f1 "Note" on:[a, b]',
            ),
        );
        const right = (i: PositionedItem) => {
            const pin = i.inlineDatePins?.find((p) => p.side === 'before');
            if (!pin) throw new Error('no before pin');
            return i.box.x + i.box.width - (pin.glyphTopLeft.x + pin.glyphSize);
        };
        // Both glyphs sit 4 px left of the same run: it ends 22 px in
        // beside the dot, 7 px in without it.
        expect(item(model, 'b').footnoteSpills).toBe(false);
        expect(right(item(model, 'a')) - 22).toBe(right(item(model, 'b')) - 7);
    });
});
