// `link:` drawn beyond items (the roadmap header, a swimlane frame tab, a
// footnote entry) and `owner:` drawn beyond items and swimlanes (the
// roadmap header, group and parallel headers): layout resolves each and
// places it, and reserves the room it takes (specs/rendering.md).

import type { NowlineFile } from '@nowline/core';
import { describe, expect, it } from 'vitest';
import {
    CONTAINER_HEADER_BAND_PX,
    CONTAINER_HEADER_OWNER_GAP_PX,
    CONTAINER_HEADER_OWNER_GLYPH_PX,
    containerHeaderLabelRightX,
    containerHeaderOwnerX,
    containerHeaderRightSlots,
    FRAME_TAB_INNER_GAP_PX,
    frameTabGeometry,
    ITEM_LINK_ICON_TILE_SIZE_PX,
} from '../src/index.js';
import { layoutRoadmap } from '../src/layout.js';
import { resolveLinkTarget } from '../src/link-target.js';
import type {
    PositionedGroup,
    PositionedItem,
    PositionedParallel,
    PositionedRoadmap,
} from '../src/types.js';
import { parseAndResolve } from './helpers.js';

function errorsOf(file: NowlineFile): string[] {
    return (file.$document?.diagnostics ?? [])
        .filter((d) => d.severity === 1)
        .map((d) => d.message);
}

async function lay(source: string): Promise<PositionedRoadmap> {
    const { file, resolved } = await parseAndResolve(source);
    expect(errorsOf(file)).toEqual([]);
    return layoutRoadmap(file, resolved, {});
}

const PEOPLE = `person sam "Sam Chen"
team platform-team "Platform Team"
`;

describe('roadmap header link and owner', () => {
    it('resolves the owner to a person title and adds it below the author', async () => {
        const plain = await lay(`nowline v1

roadmap r "Header" start:2026-01-05 author:"Planning office"

swimlane s "S"
  item a "A" duration:2w
`);
        const owned = await lay(`nowline v1

roadmap r "Header" start:2026-01-05 author:"Planning office" owner:sam

${PEOPLE}
swimlane s "S"
  item a "A" duration:2w
`);
        expect(plain.header.ownerLines).toEqual([]);
        expect(plain.header.ownerKind).toBeUndefined();
        expect(owned.header.ownerLines).toEqual(['Sam Chen']);
        expect(owned.header.ownerKind).toBe('person');
        // One more subtitle line: the card grows by one author line height.
        expect(owned.header.cardBox.height).toBeGreaterThan(plain.header.cardBox.height);
    });

    it('names a team owner as a team, and an unknown id as itself', async () => {
        const team = await lay(`nowline v1

roadmap r "Header" start:2026-01-05 owner:platform-team

${PEOPLE}
swimlane s "S"
  item a "A" duration:2w
`);
        expect(team.header.ownerLines).toEqual(['Platform Team']);
        expect(team.header.ownerKind).toBe('team');
        const unknown = await lay(`nowline v1

roadmap r "Header" start:2026-01-05 owner:contractor

swimlane s "S"
  item a "A" duration:2w
`);
        expect(unknown.header.ownerLines).toEqual(['contractor']);
        expect(unknown.header.ownerKind).toBe('team');
    });

    it('places the link tile after the title and widens the card for it', async () => {
        const source = (link: string) => `nowline v1

roadmap r "Header" start:2026-01-05 ${link}

swimlane s "S"
  item a "A" duration:2w
`;
        const plain = await lay(source(''));
        const linked = await lay(source('link:https://github.com/acme/roadmap'));
        expect(plain.header.link).toBeUndefined();
        expect(linked.header.link).toMatchObject({
            icon: 'github',
            href: 'https://github.com/acme/roadmap',
        });
        expect(linked.header.link?.offsetX).toBeGreaterThan(0);
        expect(linked.header.cardBox.width).toBeGreaterThanOrEqual(plain.header.cardBox.width);
    });

    it('draws no tile for a link it would not open', () => {
        // Validation rejects these (NL.E0414); layout drops them too, for a
        // caller that renders without validating.
        expect(resolveLinkTarget('javascript:alert(1)')).toBeUndefined();
        expect(resolveLinkTarget('file:///etc/passwd')).toBeUndefined();
        expect(resolveLinkTarget(undefined)).toBeUndefined();
        expect(resolveLinkTarget('mailto:pm@example.com')).toEqual({
            icon: 'generic',
            href: 'mailto:pm@example.com',
        });
    });
});

describe('roadmap header owner and link, regressions', () => {
    it('grows the above band so the owner line stays off the chart', async () => {
        const model = await lay(`nowline v1

config

default roadmap header-position:above

roadmap r "Platform and infrastructure roadmap" start:2026-01-05 author:"Planning office" owner:sam

${PEOPLE}
swimlane s "S"
  item a "A" duration:2w
`);
        const { header, timeline } = model;
        expect(header.titleLines.length).toBe(2);
        // Two title lines, the author and the owner need more than 72 px.
        expect(header.box.height).toBeGreaterThan(72);
        expect(header.box.height).toBeGreaterThanOrEqual(header.cardBox.height);
        expect(timeline.box.y).toBeGreaterThanOrEqual(header.box.y + header.box.height);
    });

    it('grows the above band for a linked title that wraps', async () => {
        const model = await lay(`nowline v1

config

default roadmap header-position:above

roadmap r "Platform and infrastructure roadmap" start:2026-01-05 author:"Planning office" link:https://example.com/r

swimlane s "S"
  item a "A" duration:2w
`);
        const { header, timeline } = model;
        expect(header.titleLines.length).toBeGreaterThanOrEqual(2);
        expect(header.box.height).toBeGreaterThanOrEqual(header.cardBox.height);
        expect(timeline.box.y).toBeGreaterThanOrEqual(header.box.y + header.box.height);
    });

    it('wraps a long monospace linked title so the tile stays in the card', async () => {
        const model = await lay(`nowline v1

config

default roadmap font:mono

roadmap r "abcdefghij klmnopqrs" start:2026-01-05 link:https://example.com/r

swimlane s "S"
  item a "A" duration:2w
`);
        const { header } = model;
        // 20 characters fit the 188 px wrap budget at 0.58 em, but draw
        // 0.6 em each in a monospace font, so the tile would pass the card.
        expect(header.titleLines.length).toBeGreaterThan(1);
        // The text column is the card less its 16 px padding on each side.
        expect((header.link?.offsetX ?? 0) + ITEM_LINK_ICON_TILE_SIZE_PX).toBeLessThanOrEqual(
            header.cardBox.width - 2 * 16 + 1e-9,
        );
    });

    it('places the tile past a monospace title', async () => {
        const source = (font: string) => `nowline v1

config

default roadmap font:${font}

roadmap r "ill" start:2026-01-05 link:https://example.com/r

swimlane s "S"
  item a "A" duration:2w
`;
        const sans = await lay(source('sans'));
        const mono = await lay(source('mono'));
        // Three narrow letters: the sans classes count 0.28 em each, a
        // monospace font draws 0.6 em each.
        expect(mono.header.link?.offsetX).toBeGreaterThanOrEqual(3 * 0.6 * 16);
        expect(mono.header.link?.offsetX).toBeGreaterThan(sans.header.link?.offsetX ?? 0);
    });
});

describe('swimlane link tile', () => {
    it('puts the tile in the frame tab between the title and the owner', async () => {
        const model = await lay(`nowline v1

roadmap r "Lanes" start:2026-01-05

${PEOPLE}
swimlane s "Lane" owner:sam link:https://linear.app/acme/project/p
  item a "A" duration:2w
`);
        const lane = model.swimlanes[0];
        const tab = lane.tab;
        expect(tab).not.toBeNull();
        expect(tab).toEqual(frameTabGeometry(lane.box.x, 'Lane', 'Sam Chen', 0, 0, true));
        expect(lane.link).toMatchObject({ icon: 'linear', x: tab?.linkX });
        // The tile sits past the title and the owner glyph past the tile.
        expect(tab?.linkX).toBeGreaterThan(tab?.titleX ?? 0);
        expect(tab?.ownerX).toBe(
            (tab?.linkX ?? 0) + ITEM_LINK_ICON_TILE_SIZE_PX + FRAME_TAB_INNER_GAP_PX,
        );
        // Vertically inside the 22 px tab, which starts 10 px below the band.
        expect(lane.link?.y).toBe(lane.box.y + 14);
    });

    it('places the tile past a monospace title', async () => {
        const model = await lay(`nowline v1

config

style code
  font: mono

roadmap r "Lanes" start:2026-01-05

swimlane s "ill" style:code link:https://example.com/lane
  item a "A" duration:2w
`);
        const tab = model.swimlanes[0].tab;
        expect(model.swimlanes[0].style.font).toBe('mono');
        // Three narrow letters: 0.28 em each by the sans classes, 0.6 em
        // each in a monospace font, at 12 px.
        expect(tab?.linkX).toBeGreaterThanOrEqual(
            (tab?.titleX ?? 0) + 3 * 0.6 * 12 + FRAME_TAB_INNER_GAP_PX,
        );
    });

    it('leaves the tab as it was without a link', async () => {
        const model = await lay(`nowline v1

roadmap r "Lanes" start:2026-01-05

swimlane s "Lane"
  item a "A" duration:2w
`);
        const lane = model.swimlanes[0];
        expect(lane.link).toBeUndefined();
        expect(lane.tab?.linkX).toBe(0);
        expect(lane.tab).toEqual(frameTabGeometry(lane.box.x, 'Lane', undefined, 0, 0));
    });
});

describe('footnote link tile', () => {
    it('follows the title and pushes the description column right', async () => {
        const source = (link: string) => `nowline v1

roadmap r "Notes" start:2026-01-05 length:30w

swimlane s "S"
  item a "A" duration:2w

footnote n "A rather long footnote title" on:a ${link}
  description "Details."
`;
        const plain = (await lay(source(''))).footnotes.entries[0];
        const linked = (await lay(source('link:https://example.com/note'))).footnotes.entries[0];
        expect(plain.link).toBeUndefined();
        expect(linked.link).toMatchObject({ icon: 'generic', href: 'https://example.com/note' });
        const title = linked.titleLines[linked.titleLines.length - 1];
        expect(linked.link?.x).toBeGreaterThan(title.x);
        expect(linked.link?.y).toBeLessThan(title.y);
        const plainColumn = plain.descriptionLines?.[0].x ?? 0;
        const linkedColumn = linked.descriptionLines?.[0].x ?? 0;
        expect(linkedColumn).toBeGreaterThan(plainColumn);
        // The tile ends before the description starts.
        expect((linked.link?.x ?? 0) + ITEM_LINK_ICON_TILE_SIZE_PX).toBeLessThan(linkedColumn);
    });
});

describe('footnote link tile, regressions', () => {
    it('keeps the description column past the tile for a capitalised title', async () => {
        const model = await lay(`nowline v1

roadmap r "Notes" start:2026-01-05 length:30w

swimlane s "S"
  item a "A" duration:2w

footnote n "VENDOR CONTRACT TERMS" on:a link:https://example.com/note
  description "Details."
`);
        const entry = model.footnotes.entries[0];
        const column = entry.descriptionLines?.[0];
        expect(column?.y).toBe(entry.y);
        expect((entry.link?.x ?? 0) + ITEM_LINK_ICON_TILE_SIZE_PX).toBeLessThan(column?.x ?? 0);
    });
});

describe('footnote link tile, wrapping', () => {
    it('wraps a capitalised linked title so the tile stays in the panel', async () => {
        const source = (title: string) => `nowline v1

roadmap r "Notes" start:2026-01-05 length:6w

swimlane s "S"
  item a "A" duration:2w

footnote n "${title}" on:a link:https://example.com/note
`;
        // The title column runs from 32 px in to 16 px short of the panel's
        // right edge. Fill one line by the 0.58 em wrap estimate with wide
        // capitals, which the tile's semibold estimate counts at 0.9 em.
        const probe = await lay(source('X'));
        const columnWidth = probe.footnotes.box.width - 48;
        const words: string[] = [];
        while (((words.length + 1) * 4 - 1) * 0.58 * 11 <= columnWidth - 18) words.push('WWW');
        const model = await lay(source(words.join(' ')));
        const panel = model.footnotes.box;
        const entry = model.footnotes.entries[0];
        expect(entry.titleLines.length).toBeGreaterThan(1);
        expect((entry.link?.x ?? 0) + ITEM_LINK_ICON_TILE_SIZE_PX).toBeLessThanOrEqual(
            panel.x + panel.width - 16,
        );
    });
});

describe('group and parallel owners', () => {
    it('places the owner past a monospace title', async () => {
        const model = await lay(`nowline v1

config

style code
  font: mono

roadmap r "Containers" start:2026-01-05 scale:1w

${PEOPLE}
swimlane s "S"
  group g "Infra" style:code owner:sam
    item a "A" duration:4w
`);
        const group = model.swimlanes[0].children[0] as PositionedGroup;
        expect(group.style.font).toBe('mono');
        const ownerX = containerHeaderOwnerX(group.box.x, false, group.title, group.style.font);
        // "Infra" in a monospace font: 5 × 0.6 em × 10 px, then the gap.
        expect(ownerX).toBeGreaterThanOrEqual(group.box.x + 30 + CONTAINER_HEADER_OWNER_GAP_PX);
        expect(containerHeaderOwnerX(group.box.x, false, group.title)).toBeLessThan(ownerX);
    });

    it('resolves each owner and reserves it in the header', async () => {
        const model = await lay(`nowline v1

roadmap r "Containers" start:2026-01-05 scale:1w

${PEOPLE}
swimlane s "S"
  group g "G" owner:sam
    item a "A" duration:1w
  parallel p "P" owner:platform-team
    item b "B" duration:1w
    item c "C" duration:1w
  item d "D" duration:1w
`);
        const [group, parallel] = model.swimlanes[0].children as [
            PositionedGroup,
            PositionedParallel,
            PositionedItem,
        ];
        expect(group.owner).toBe('Sam Chen');
        expect(group.ownerKind).toBe('person');
        expect(parallel.owner).toBe('Platform Team');
        expect(parallel.ownerKind).toBe('team');
        // The owner follows the title one gap past its end.
        expect(containerHeaderOwnerX(group.box.x, false, 'G')).toBeGreaterThan(
            group.box.x + CONTAINER_HEADER_OWNER_GAP_PX,
        );
    });

    it('moves the next sibling down a row when the owner runs past the container', async () => {
        const source = (owner: string) => `nowline v1

roadmap r "Containers" start:2026-01-05 scale:1w

swimlane s "S"
  group g "G" ${owner}
    item a "A" duration:4w
  item next "Next" duration:4w
`;
        const plain = await lay(source(''));
        const owned = await lay(source('owner:a-very-long-owner-id-indeed'));
        const plainNext = plain.swimlanes[0].children[1] as PositionedItem;
        const ownedNext = owned.swimlanes[0].children[1] as PositionedItem;
        expect(ownedNext.box.y).toBeGreaterThan(plainNext.box.y);
    });

    it('reserves a monospace owner at a monospace em per character', () => {
        const owner = 'illi-lili-ilil';
        const sans = containerHeaderLabelRightX(0, false, 'G', owner);
        const mono = containerHeaderLabelRightX(0, false, 'G', owner, 'mono');
        const ownerStart = containerHeaderOwnerX(0, false, 'G', 'mono');
        expect(mono).toBeGreaterThan(sans ?? 0);
        // Glyph, gap, then 14 characters at 0.6 em × 10 px.
        expect(mono).toBeGreaterThanOrEqual(
            ownerStart + CONTAINER_HEADER_OWNER_GLYPH_PX + 3 + 14 * 0.6 * 10,
        );
    });

    it('keeps the footnote run clear of the owner', () => {
        const box = { x: 0, width: 40 };
        const withoutOwner = containerHeaderRightSlots({
            box,
            title: 'G',
            hasAfterGlyph: false,
            hasBeforeGlyph: false,
            footnoteWidth: 6,
        });
        const withOwner = containerHeaderRightSlots({
            box,
            title: 'G',
            owner: 'Samantha Rodriguez',
            hasAfterGlyph: false,
            hasBeforeGlyph: false,
            footnoteWidth: 6,
        });
        expect(withOwner.footnoteRightX).toBeGreaterThan(withoutOwner.footnoteRightX ?? 0);
    });

    it('gives an untitled parallel with an owner a header', async () => {
        const model = await lay(`nowline v1

config

style plain
  bracket: none

roadmap r "Containers" start:2026-01-05 scale:1w

${PEOPLE}
swimlane s "S"
  parallel owner:sam style:plain
    item a "A" duration:1w
    item b "B" duration:1w
`);
        const parallel = model.swimlanes[0].children[0] as PositionedParallel;
        expect(parallel.title).toBeUndefined();
        expect(parallel.owner).toBe('Sam Chen');
        expect(parallel.headerHeight).toBe(CONTAINER_HEADER_BAND_PX);
    });

    it('draws a default group or parallel owner, and a block owner over it', async () => {
        const model = await lay(`nowline v1

config

default group owner:sam
default parallel owner:platform-team

roadmap r "Defaults" start:2026-01-05 scale:1w

${PEOPLE}
swimlane s "S"
  group g "G"
    item a "A" duration:1w
  group h "H" owner:platform-team
    item b "B" duration:1w
  parallel p "P"
    item c "C" duration:1w
    item d "D" duration:1w
`);
        const [g, h, p] = model.swimlanes[0].children as [
            PositionedGroup,
            PositionedGroup,
            PositionedParallel,
        ];
        expect(g.owner).toBe('Sam Chen');
        expect(h.owner).toBe('Platform Team');
        expect(p.owner).toBe('Platform Team');
    });

    it("draws a wave group's header for a default group owner, as for its own", async () => {
        const model = await lay(`nowline v1

config

default group owner:sam

roadmap r "Waves" start:2026-01-05 scale:1w

${PEOPLE}
wave w1
wave w2

swimlane s "S"
  group wave:w1
    item a "A" duration:1w
  item b "B" duration:1w wave:w2
`);
        const group = model.swimlanes[0].children[0] as PositionedGroup;
        expect(group.waveOnly).toBeUndefined();
        expect(group.owner).toBe('Sam Chen');
        expect(group.headerHeight).toBe(CONTAINER_HEADER_BAND_PX);
    });

    it('draws the header of a wave group that carries an owner', async () => {
        const source = (owner: string) => `nowline v1

roadmap r "Waves" start:2026-01-05 scale:1w

${PEOPLE}
wave w1
wave w2

swimlane s "S"
  group wave:w1 ${owner}
    item a "A" duration:1w
  item b "B" duration:1w wave:w2
`;
        const bare = (await lay(source(''))).swimlanes[0].children[0] as PositionedGroup;
        const owned = (await lay(source('owner:sam'))).swimlanes[0].children[0] as PositionedGroup;
        expect(bare.waveOnly).toBe(true);
        expect(bare.owner).toBeUndefined();
        expect(owned.waveOnly).toBeUndefined();
        expect(owned.owner).toBe('Sam Chen');
        expect(owned.headerHeight).toBe(CONTAINER_HEADER_BAND_PX);
    });
});

// specs/dsl.md § Defaults, "Unsetting a key": `owner:none` draws no owner,
// on the roadmap line and on a container whose default line sets one.
describe('owner:none draws no owner', () => {
    it('leaves the roadmap header and a defaulted group without an owner', async () => {
        const model = await lay(`nowline v1

config

default group owner:sam

roadmap r "Unset" start:2026-01-05 scale:1w author:"Planning office" owner:none

${PEOPLE}
swimlane s "S"
  group g "G" owner:none
    item a "A" duration:1w
  group h "H"
    item b "B" duration:1w
`);
        expect(model.header.ownerLines).toEqual([]);
        expect(model.header.ownerKind).toBeUndefined();
        const [unset, kept] = model.swimlanes[0].children as [PositionedGroup, PositionedGroup];
        expect(unset.owner).toBeUndefined();
        expect(kept.owner).toBe('Sam Chen');
    });
});
