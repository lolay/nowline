// `icon:` on every entity that takes `style:` (specs/rendering.md "Entity
// icons"): layout resolves each icon, places it in its entity's slot and
// reserves the room it takes; an entity with no `icon:` lays out as before.

import type { NowlineFile, SymbolDeclaration } from '@nowline/core';
import { describe, expect, it } from 'vitest';
import { wrapLedByIcon } from '../src/entity-icon.js';
import {
    CONTAINER_HEADER_BAND_PX,
    ENTITY_ICON_GAP_PX,
    ENTITY_ICON_SVG_NAMES,
    FRAME_TAB_TITLE_ICON_PX,
    frameTabGeometry,
    ITEM_CAPTION_TITLE_FONT_SIZE_PX,
    ITEM_TITLE_ICON_SIZE_PX,
    MARKER_LABEL_ICON_PX,
    resolveEntityIcon,
} from '../src/index.js';
import { layoutRoadmap } from '../src/layout.js';
import { fitItemCaption } from '../src/nodes/item-node.js';
import { estimateTextWidth } from '../src/text-measure.js';
import type {
    PositionedGroup,
    PositionedItem,
    PositionedParallel,
    PositionedRoadmap,
    PositionedSwimlane,
} from '../src/types.js';
import { parseAndResolve } from './helpers.js';

function errorsOf(file: NowlineFile): string[] {
    return (file.$document?.diagnostics ?? [])
        .filter((d) => d.severity === 1)
        .map((d) => d.message);
}

async function lay(source: string): Promise<PositionedRoadmap> {
    const { file, resolved } = await parseAndResolve(source);
    expect(errorsOf(file), source.slice(0, 60)).toEqual([]);
    return layoutRoadmap(file, resolved, {});
}

function items(model: PositionedRoadmap): PositionedItem[] {
    const out: PositionedItem[] = [];
    const walk = (o: unknown): void => {
        if (!o || typeof o !== 'object') return;
        if ((o as { kind?: string }).kind === 'item') out.push(o as PositionedItem);
        for (const v of Object.values(o)) walk(v);
    };
    walk(model.swimlanes);
    return out;
}

function item(model: PositionedRoadmap, id: string): PositionedItem {
    const found = items(model).find((i) => i.id === id);
    if (!found) throw new Error(`no item ${id}`);
    return found;
}

/** Every `icon`, `statusIcon` and `ownerIcon` key anywhere in the model. */
function iconKeys(o: unknown, path = ''): string[] {
    if (!o || typeof o !== 'object') return [];
    const out: string[] = [];
    for (const [k, v] of Object.entries(o)) {
        // A resolved style's `icon` is the raw string (`'none'` by default);
        // a drawn icon is an object.
        const isIconKey = k === 'icon' || k === 'statusIcon' || k === 'ownerIcon';
        if ((isIconKey && typeof v === 'object') || k === 'iconX') out.push(`${path}.${k}`);
        out.push(...iconKeys(v, `${path}.${k}`));
    }
    return out;
}

const NO_SYMBOLS = new Map<string, SymbolDeclaration>();

describe('resolveEntityIcon', () => {
    it('draws library names as SVG, multiplier as ×, literals as text and none as nothing', () => {
        expect(resolveEntityIcon('shield', NO_SYMBOLS)).toEqual({ kind: 'svg', name: 'shield' });
        expect(resolveEntityIcon('lock', NO_SYMBOLS)).toEqual({ kind: 'svg', name: 'lock' });
        expect(resolveEntityIcon('warning', NO_SYMBOLS)).toEqual({ kind: 'svg', name: 'warning' });
        expect(resolveEntityIcon('person', NO_SYMBOLS)).toEqual({ kind: 'svg', name: 'person' });
        expect(resolveEntityIcon('multiplier', NO_SYMBOLS)).toEqual({ kind: 'text', text: '×' });
        expect(resolveEntityIcon('💰', NO_SYMBOLS)).toEqual({ kind: 'text', text: '💰' });
        expect(resolveEntityIcon('none', NO_SYMBOLS)).toBeUndefined();
        expect(resolveEntityIcon(undefined, NO_SYMBOLS)).toBeUndefined();
    });

    it('library names are every built-in icon name but none and multiplier', () => {
        expect([...ENTITY_ICON_SVG_NAMES].sort()).toEqual(
            ['calendar', 'lock', 'people', 'person', 'points', 'shield', 'time', 'warning'].sort(),
        );
    });
});

describe('fitItemCaption with an icon leading the title', () => {
    const lead = ITEM_TITLE_ICON_SIZE_PX + ENTITY_ICON_GAP_PX;

    it('keeps a title that fits beside the icon on one line', () => {
        expect(fitItemCaption('Auth', 200, 0, 200, 200, lead)).toEqual({
            textSpills: false,
            titleLines: ['Auth'],
        });
    });

    it('puts the icon alone on line 1 when the whole title fits line 2', () => {
        // "Auth hardening" is about 106 px: it misses line 1 beside the
        // 16 px icon but fits the 110 px line 2.
        expect(fitItemCaption('Auth hardening', 110, 0, 110, 110, lead)).toEqual({
            textSpills: false,
            titleLines: ['', 'Auth hardening'],
        });
    });

    it('word-wraps with the icon leading line 1 when the title fits no single line', () => {
        expect(fitItemCaption('Auth hardening', 90, 0, 90, 90, lead)).toEqual({
            textSpills: false,
            titleLines: ['Auth', 'hardening'],
        });
    });

    it('narrows line 1 only: line 2 keeps the full inner width', () => {
        // A width the title just fits: alone on line 1 without the icon, on
        // line 2 whole with it, never split.
        const width = estimateTextWidth('Key rotation', ITEM_CAPTION_TITLE_FONT_SIZE_PX) + 1;
        const without = fitItemCaption('Key rotation', width, 0, width, width);
        const withIcon = fitItemCaption('Key rotation', width, 0, width, width, lead);
        expect(without.titleLines).toEqual(['Key rotation']);
        expect(withIcon.titleLines).toEqual(['', 'Key rotation']);
    });

    it('is unchanged without an icon', () => {
        for (const width of [40, 90, 110, 200]) {
            expect(fitItemCaption('Auth hardening', width, 0, width, width, 0)).toEqual(
                fitItemCaption('Auth hardening', width, 0, width, width),
            );
        }
    });
});

describe('wrapLedByIcon', () => {
    const measure = (s: string): number => s.length * 10;
    const wrap = (first: number): string[] => (first >= 40 ? ['ab cd'] : ['ab', 'cd']);

    it('is the plain wrap without an icon', () => {
        expect(wrapLedByIcon('ab cd', 0, 50, 50, measure, wrap)).toEqual(['ab cd']);
    });

    it('fits beside the icon, then alone on line 2, then word-wraps', () => {
        expect(wrapLedByIcon('ab cd', 10, 60, 60, measure, wrap)).toEqual(['ab cd']);
        expect(wrapLedByIcon('ab cd', 20, 60, 60, measure, wrap)).toEqual(['', 'ab cd']);
        expect(wrapLedByIcon('ab cd', 20, 40, 40, measure, wrap)).toEqual(['ab', 'cd']);
    });
});

const SLOTS = `nowline v1

config

symbol budget unicode:"💰" ascii:"$"

style secure
  icon: shield

style money
  icon: budget

style hold
  icon: warning

style points-icon
  icon: points

style hidden
  icon: lock
  text: none

style launch
  icon: shield

roadmap r "Icons" start:2026-01-05 scale:1w length:12w

status on-hold "On hold" style:hold
size s3 "3" effort:1w style:points-icon
size xl "XL" effort:1w style:hidden
label sox "SOX" style:money
person sam "Sam" style:secure
person ana "Ana" style:hidden

anchor freeze "Freeze" date:2026-02-02 style:secure
milestone ga "GA" date:2026-03-02 style:launch

swimlane platform "Platform" owner:sam style:secure
  item auth "Auth" duration:3w style:secure labels:[sox]
  item pointed "Points" size:s3 owner:sam status:on-hold
  item quiet "Quiet" size:xl owner:ana
  group rollout "Rollout" style:hold owner:sam
    item canary "Canary" duration:2w

footnote vendor "Vendor" on:auth style:money
`;

describe('icon slots on every entity', () => {
    it('leads an item title, replaces a status dot and leads size and owner tokens', async () => {
        const model = await lay(SLOTS);
        expect(item(model, 'auth').icon).toEqual({ kind: 'svg', name: 'shield' });
        const pts = item(model, 'pointed');
        expect(pts.statusIcon).toEqual({ kind: 'svg', name: 'warning' });
        expect(pts.icon).toBeUndefined();
        expect(pts.metaRuns?.map((r) => [r.text, r.icon?.kind, r.iconX])).toEqual([
            ['3', 'svg', 0],
            [' ', undefined, undefined],
            ['Sam', 'svg', expect.any(Number)],
        ]);
        // The owner's text clears its own icon.
        const owner = pts.metaRuns?.[2];
        expect(owner?.x).toBeCloseTo((owner?.iconX ?? 0) + 11 + ENTITY_ICON_GAP_PX);
    });

    it('keeps an icon that outlives text:none, alone in its slot', async () => {
        const quiet = item(await lay(SLOTS), 'quiet');
        // The size's token and the owner's name are hidden; both icons stay.
        expect(quiet.metaText).toBe(' ');
        expect(quiet.metaRuns?.map((r) => [r.text, r.icon?.kind])).toEqual([
            ['', 'svg'],
            [' ', undefined],
            ['', 'svg'],
        ]);
        // The separator starts past the icon-only token before it.
        expect(quiet.metaRuns?.[1].x).toBe(11);
    });

    it('draws a label chip icon and widens the chip for it', async () => {
        const auth = item(await lay(SLOTS), 'auth');
        const chip = auth.labelChips[0];
        expect(chip.icon).toEqual({ kind: 'text', text: '💰' });
        expect(chip.iconDx).toBeGreaterThan(0);
        expect(chip.box.width).toBeGreaterThan(Math.round(3 * 5.5 + 2 * 4));
    });

    it('leads the swimlane tab title and widens the tab', async () => {
        const model = await lay(SLOTS);
        const lane = model.swimlanes[0] as PositionedSwimlane;
        expect(lane.icon).toEqual({ kind: 'svg', name: 'shield' });
        expect(lane.ownerIcon).toEqual({ kind: 'svg', name: 'shield' });
        const plain = frameTabGeometry(lane.box.x, 'Platform', 'Sam', 0, 0, false, 'sans', {
            icon: 'shield',
        });
        expect(lane.tab?.iconX).toBe(plain.titleX);
        expect(lane.tab?.titleX).toBe(plain.titleX + FRAME_TAB_TITLE_ICON_PX + ENTITY_ICON_GAP_PX);
        expect(lane.tab?.tabW).toBe(plain.tabW + FRAME_TAB_TITLE_ICON_PX + ENTITY_ICON_GAP_PX);
    });

    it('leads a group header title and replaces its owner glyph', async () => {
        const model = await lay(SLOTS);
        const group = model.swimlanes[0].children.find(
            (c): c is PositionedGroup => c.kind === 'group',
        );
        expect(group?.icon).toEqual({ kind: 'svg', name: 'warning' });
        expect(group?.ownerIcon).toEqual({ kind: 'svg', name: 'shield' });
    });

    it('gives an untitled container with an icon a header row', async () => {
        const model = await lay(`nowline v1

config

style flag
  icon: warning
  bracket: none

style bare
  bracket: none

roadmap r start:2026-01-05 length:8w

swimlane s
  parallel style:flag
    item a duration:1w
  parallel style:bare
    item b duration:1w
`);
        const [flagged, plain] = model.swimlanes[0].children as PositionedParallel[];
        expect(flagged.headerHeight).toBe(CONTAINER_HEADER_BAND_PX);
        expect(plain.headerHeight).toBe(0);
        expect(flagged.icon).toEqual({ kind: 'svg', name: 'warning' });
    });

    it('puts a marker icon between the diamond and the label and widens the label box', async () => {
        const model = await lay(SLOTS);
        const freeze = model.anchors.find((a) => a.id === 'freeze');
        const ga = model.milestones.find((m) => m.id === 'ga');
        expect(freeze?.icon).toEqual({ kind: 'svg', name: 'shield' });
        expect(ga?.icon).toEqual({ kind: 'svg', name: 'shield' });
        const plain = await lay(SLOTS.replace('style:secure\nmilestone', '\nmilestone'));
        const plainFreeze = plain.anchors.find((a) => a.id === 'freeze');
        expect(plainFreeze?.icon).toBeUndefined();
        expect((freeze?.labelBox.width ?? 0) - (plainFreeze?.labelBox.width ?? 0)).toBeCloseTo(
            MARKER_LABEL_ICON_PX + ENTITY_ICON_GAP_PX,
        );
    });

    it('leads a footnote title in the panel, its first row past the icon', async () => {
        const model = await lay(SLOTS);
        const entry = model.footnotes.entries[0];
        expect(entry.icon).toEqual({ kind: 'text', text: '💰' });
        const plain = await lay(SLOTS.replace('on:auth style:money', 'on:auth'));
        const plainEntry = plain.footnotes.entries[0];
        expect(plainEntry.icon).toBeUndefined();
        expect(entry.titleLines[0].x - plainEntry.titleLines[0].x).toBe(11 + ENTITY_ICON_GAP_PX);
    });

    it('leads the roadmap header title', async () => {
        const model = await lay(
            SLOTS.replace('roadmap r "Icons"', 'roadmap r "Icons" style:secure'),
        );
        expect(model.header.icon).toEqual({ kind: 'svg', name: 'shield' });
        const plain = await lay(SLOTS);
        expect(plain.header.icon).toBeUndefined();
        expect(model.header.cardBox.width).toBeGreaterThanOrEqual(plain.header.cardBox.width);
    });
});

describe('waves', () => {
    const WAVES = `nowline v1

config

style flag
  icon: warning

roadmap r start:2026-01-05 scale:1w length:12w

wave one "First" style:flag
wave two "Second"

swimlane s
  item a "A" duration:4w wave:one
  item b "B" duration:4w wave:two
`;

    it('leads the strip label with the icon, centred with it in the halo', async () => {
        const model = await lay(WAVES);
        const [one, two] = model.waves ?? [];
        const draw = one?.strip.labelDraw;
        expect(draw?.icon).toEqual({ kind: 'svg', name: 'warning' });
        expect(draw?.iconX).toBeGreaterThanOrEqual(draw?.halo.x ?? 0);
        expect(draw?.x).toBeGreaterThan(draw?.iconX ?? 0);
        expect(two?.strip.labelDraw?.icon).toBeUndefined();
    });
});

describe('an entity without icon: lays out as before', () => {
    it('adds no icon field anywhere', async () => {
        const model = await lay(`nowline v1

config

style plain
  bg: blue

roadmap r "Plain" start:2026-01-05 length:8w

status hold style:plain
size med effort:1w style:plain
label l "L" style:plain
person p "P" style:plain
anchor k "K" date:2026-01-12 style:plain
milestone g "G" date:2026-02-02

swimlane s owner:p style:plain
  item a "A" size:med owner:p status:hold labels:[l]
  group "G" owner:p style:plain
    item b duration:1w

footnote "F" on:a
`);
        expect(iconKeys(model)).toEqual([]);
    });

    it('treats icon:none as no icon', async () => {
        const withNone = await lay(`nowline v1

config

style none-icon
  icon: none

roadmap r "Plain" start:2026-01-05 length:8w

swimlane s style:none-icon
  item a "A" duration:1w style:none-icon
`);
        expect(iconKeys(withNone)).toEqual([]);
    });
});

describe('an owner whose text:none hides the name but keeps an icon', () => {
    const SOURCE = `nowline v1

config

style quiet
  icon: lock
  text: none

style gone
  text: none

roadmap r "R" start:2026-01-05 length:8w owner:ana

person ana "Ana" style:quiet
person bo "Bo" style:gone

swimlane s owner:ana
  group g "G" owner:ana
    item a duration:1w
  group h "H" owner:bo
    item b duration:1w

footnote "N" on:a owner:ana
`;

    it('draws the icon alone in the tab, the headers and the footnote entry', async () => {
        const model = await lay(SOURCE);
        const lane = model.swimlanes[0] as PositionedSwimlane;
        expect(lane.owner).toBe('');
        expect(lane.ownerIcon).toEqual({ kind: 'svg', name: 'lock' });
        const [g, h] = lane.children as PositionedGroup[];
        expect(g.owner).toBe('');
        expect(g.ownerIcon).toEqual({ kind: 'svg', name: 'lock' });
        // Without an icon, text:none hides the owner altogether.
        expect(h.owner).toBeUndefined();
        expect(model.header.ownerLines).toEqual(['']);
        expect(model.header.ownerIcon).toEqual({ kind: 'svg', name: 'lock' });
        expect(model.footnotes.entries[0].owner?.lines.map((l) => l.text)).toEqual(['']);
    });
});
