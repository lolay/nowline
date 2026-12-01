// Styles on vocabulary and markers (specs/dsl.md "Styles on vocabulary and
// markers"): layout carries only the keys an author set (`AuthoredStyle`)
// for anchors, milestones, footnotes, size and owner tokens, lane-tab
// owners and statuses, so an unstyled file lays out exactly as before.

import type { NowlineFile } from '@nowline/core';
import { describe, expect, it } from 'vitest';
import { estimateFrameTabOwnerWidth } from '../src/frame-tab-geometry.js';
import { layoutRoadmap } from '../src/layout.js';
import type { PositionedItem, PositionedRoadmap, PositionedSwimlane } from '../src/types.js';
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

function item(model: PositionedRoadmap, id: string): PositionedItem {
    const lane = model.swimlanes[0] as PositionedSwimlane;
    const found = lane.children.find((c) => c.kind === 'item' && c.id === id);
    if (found?.kind !== 'item') throw new Error(`no item ${id}`);
    return found;
}

const STYLES = `config

style ink
  text: purple
  weight: bold

style gate
  bg: orange
  fg: orange
  border: dashed
  shadow: soft
  italic: true

style hold
  bg: #fef3c7
  fg: #b45309
  text: #78350f
`;

describe('authored styles on markers and footnotes', () => {
    it('carries only the keys the author set', async () => {
        const model = await lay(`nowline v1
${STYLES}
roadmap r start:2026-01-05 length:8w

anchor k "Kickoff" date:2026-01-05 style:gate
milestone m "GA" date:2026-02-02 style:gate
anchor plain date:2026-01-12

swimlane s
  item a duration:1w

footnote "N" on:a style:ink
footnote "Plain" on:a
`);
        const anchor = model.anchors.find((a) => a.id === 'k');
        expect(anchor?.authored).toEqual({
            bg: '#fb8c00',
            fg: '#fb8c00',
            border: 'dashed',
            shadow: 'soft',
            italic: true,
        });
        expect(model.anchors.find((a) => a.id === 'plain')?.authored).toBeUndefined();
        expect(model.milestones[0].authored?.bg).toBe('#fb8c00');
        expect(model.footnotes.entries.map((e) => e.authored)).toEqual([
            { text: '#8e24aa', weight: 'bold' },
            undefined,
        ]);
    });

    it('reads default anchor|milestone|footnote lines too', async () => {
        const model = await lay(`nowline v1

config

default anchor fg:navy
default milestone text:red
default footnote fg:green

roadmap r start:2026-01-05 length:8w

anchor k date:2026-01-05
milestone m date:2026-02-02

swimlane s
  item a duration:1w

footnote "N" on:a
`);
        expect(model.anchors[0].authored).toEqual({ fg: '#0d47a1' });
        expect(model.milestones[0].authored?.text).toBeDefined();
        expect(model.footnotes.entries[0].authored?.fg).toBeDefined();
    });

    it('measures a milestone label regular when its style sets weight:normal', async () => {
        const base = `nowline v1
config
style regular
  weight: normal
roadmap r start:2026-01-05 length:8w
`;
        const bold = await lay(
            `${base}milestone m "A long milestone title" date:2026-01-12\nswimlane s\n  item a duration:1w\n`,
        );
        const regular = await lay(
            `${base}milestone m "A long milestone title" date:2026-01-12 style:regular\nswimlane s\n  item a duration:1w\n`,
        );
        expect(regular.milestones[0].labelBox.width).toBeLessThan(
            bold.milestones[0].labelBox.width,
        );
    });
});

describe('footnote wrap with a styled font', () => {
    it('wraps a mono description sooner than a plain one', async () => {
        const words = Array.from({ length: 120 }, (_, i) => `word${i % 7}x`).join(' ');
        const source = (style: string) => `nowline v1
config
style code
  font: mono
roadmap r start:2026-01-05 length:4w
swimlane s
  item a duration:1w
footnote "N" on:a${style}
  description "${words}"
`;
        const plain = await lay(source(''));
        const mono = await lay(source(' style:code'));
        const rowTexts = (m: PositionedRoadmap) =>
            (m.footnotes.entries[0].descriptionLines ?? []).map((l) => l.text);
        expect(rowTexts(mono)).not.toEqual(rowTexts(plain));
        expect(rowTexts(mono).length).toBeGreaterThanOrEqual(rowTexts(plain).length);
    });
});

describe('marker label width', () => {
    it('measures an anchor label wide when its style sets font:mono', async () => {
        const base = `nowline v1
config
style code
  font: mono
roadmap r start:2026-01-05 length:8w
`;
        const plain = await lay(
            `${base}anchor k "A long anchor title" date:2026-01-12\nswimlane s\n  item a duration:1w\n`,
        );
        const mono = await lay(
            `${base}anchor k "A long anchor title" date:2026-01-12 style:code\nswimlane s\n  item a duration:1w\n`,
        );
        expect(mono.anchors[0].labelBox.width).toBeGreaterThan(plain.anchors[0].labelBox.width);
    });
});

describe('styled vocabulary in items and lane tabs', () => {
    const roadmap = (decls: string, lane = 'swimlane s owner:core') => `nowline v1
${STYLES}
roadmap r start:2026-01-05 length:8w

${decls}

${lane}
  item a size:med owner:sam status:on-hold capacity:2
`;

    it('cuts the meta line into runs for a styled size and owner', async () => {
        const model = await lay(
            roadmap(
                'size med "M" effort:1w style:ink\nperson sam "Sam" style:ink\nteam core\nstatus on-hold',
            ),
        );
        const a = item(model, 'a');
        expect(a.metaText).toBe('M Sam');
        expect(a.metaRuns).toEqual([
            { text: 'M', style: { text: '#8e24aa', weight: 'bold' } },
            { text: ' ' },
            { text: 'Sam', style: { text: '#8e24aa', weight: 'bold' } },
        ]);
    });

    it('keeps one run when no token is styled', async () => {
        const model = await lay(
            roadmap('size med "M" effort:1w\nperson sam "Sam"\nteam core\nstatus on-hold'),
        );
        expect(item(model, 'a').metaRuns).toBeUndefined();
    });

    it('hides a size token whose style sets text:none', async () => {
        const model = await lay(
            roadmap(
                'size med "M" effort:1w style:hidden\nperson sam "Sam"\nteam core\nstatus on-hold',
            ).replace('config\n', 'config\n\nstyle hidden\n  text: none\n'),
        );
        expect(item(model, 'a').metaText).toBe('Sam');
    });

    it('tints the bar and colours the dot from a status style', async () => {
        const plain = await lay(
            roadmap('size med "M" effort:1w\nperson sam "Sam"\nteam core\nstatus on-hold'),
        );
        const styled = await lay(
            roadmap(
                'size med "M" effort:1w\nperson sam "Sam"\nteam core\nstatus on-hold style:hold',
            ),
        );
        const a = item(styled, 'a');
        expect(a.style.bg).toBe('#fef3c7');
        expect(a.style.fg).toBe('#b45309');
        expect(a.style.text).toBe('#78350f');
        expect(a.statusDotColor).toBe('#b45309');
        expect(item(plain, 'a').style.bg).not.toBe('#fef3c7');
    });

    it('colours the dot from a status set on default item', async () => {
        const model = await lay(
            roadmap(
                'size med "M" effort:1w\nperson sam "Sam"\nteam core\nstatus on-hold style:hold',
            )
                .replace('config\n', 'config\n\ndefault item status:on-hold\n')
                .replace(' status:on-hold capacity:2', ' capacity:2'),
        );
        const a = item(model, 'a');
        expect(a.style.bg).toBe('#fef3c7');
        expect(a.statusDotColor).toBe('#b45309');
    });

    it('keeps the theme dot when the item styles its own border', async () => {
        const model = await lay(
            roadmap(
                'size med "M" effort:1w\nperson sam "Sam"\nteam core\nstatus on-hold style:hold',
            ).replace('owner:sam status:on-hold', 'owner:sam status:on-hold style:gate'),
        );
        const a = item(model, 'a');
        expect(a.style.fg).toBe('#fb8c00');
        expect(a.statusDotColor).not.toBe('#b45309');
    });

    it("leaves the item's own style above the status style", async () => {
        const model = await lay(
            roadmap(
                'size med "M" effort:1w\nperson sam "Sam"\nteam core\nstatus on-hold style:hold',
            ).replace('owner:sam status:on-hold', 'owner:sam status:on-hold style:gate'),
        );
        expect(item(model, 'a').style.bg).toBe('#fb8c00');
    });

    it("styles the lane tab owner and swaps its glyph for the owner's icon", async () => {
        const model = await lay(
            roadmap(
                'size med "M" effort:1w\nperson sam "Sam"\nteam core "Core" style:badge\nstatus on-hold',
            ).replace('config\n', 'config\n\nstyle badge\n  text: purple\n  icon: time\n'),
        );
        const lane = model.swimlanes[0];
        expect(lane.owner).toBe('Core');
        expect(lane.ownerStyle).toEqual({ text: '#8e24aa', icon: 'time' });
        expect(lane.ownerIcon).toEqual({ kind: 'svg', name: 'time' });
    });

    it('drops the glyph slot for an owner whose style sets icon:none', async () => {
        const plain = await lay(
            roadmap('size med "M" effort:1w\nperson sam "Sam"\nteam core "Core"\nstatus on-hold'),
        );
        const bare = await lay(
            roadmap(
                'size med "M" effort:1w\nperson sam "Sam"\nteam core "Core" style:bare\nstatus on-hold',
            ).replace('config\n', 'config\n\nstyle bare\n  icon: none\n'),
        );
        expect(bare.swimlanes[0].ownerIcon).toEqual({ kind: 'none' });
        expect(bare.swimlanes[0].tab?.tabW).toBeLessThan(plain.swimlanes[0].tab?.tabW ?? 0);
    });

    it('measures a mono owner at a fixed advance, narrow letters included', () => {
        const owner = 'iiiiiiii';
        expect(estimateFrameTabOwnerWidth(owner, { font: 'mono' })).toBeGreaterThan(
            owner.length * 10 * 0.55,
        );
    });

    it('widens the lane tab for a bold owner', async () => {
        const plain = await lay(
            roadmap(
                'size med "M" effort:1w\nperson sam "Sam"\nteam core "Core Platform"\nstatus on-hold',
            ),
        );
        const bold = await lay(
            roadmap(
                'size med "M" effort:1w\nperson sam "Sam"\nteam core "Core Platform" style:ink\nstatus on-hold',
            ),
        );
        expect(bold.swimlanes[0].tab?.tabW).toBeGreaterThan(plain.swimlanes[0].tab?.tabW ?? 0);
    });
});
