// A swimlane id as an `after:` or `before:` target reads like a group's: `after:`
// waits for the end of the lane's last work (wave-less work included), and
// `before:` caps at the start of its first (specs/dsl.md "Dependencies and
// Anchoring"). Engine C (`scheduleRoadmap`) and the pixel layout (engine A)
// are both checked, and neither draws an arrow for a lane reference.

import { describe, expect, it } from 'vitest';
import {
    collectLayoutInsights,
    layoutRoadmap,
    type PositionedItem,
    type PositionedRoadmap,
    type PositionedSwimlane,
    type PositionedTrackChild,
    scheduleRoadmap,
} from '../src/index.js';
import { parseAndResolve } from './helpers.js';

const TODAY = new Date(Date.UTC(2026, 0, 5));

const HEADER = `nowline v1

roadmap r "Probe" start:2026-01-05 scale:1w calendar:full length:16w

milestone beta "Beta" date:2026-01-19
`;

/** The plain-lane roadmap: `platform` is Design (2w) then Build (3w), ending at day 35. */
const PLATFORM = `
swimlane platform "Platform"
  item design "Design" duration:2w
  item build "Build" duration:3w
`;

async function scheduled(body: string, header: string = HEADER) {
    const { file, resolved } = await parseAndResolve(header + body);
    return scheduleRoadmap(file, resolved, { today: TODAY });
}

function dayOf(date: Date | undefined): number {
    if (!date) throw new Error('no date');
    return (date.getTime() - TODAY.getTime()) / 86_400_000;
}

type Schedule = Awaited<ReturnType<typeof scheduled>>;

const startOf = (schedule: Schedule, id: string): number => dayOf(schedule.items.get(id)?.start);

describe('a swimlane id in after:', () => {
    it('starts an item at the end of the lane, not at the end of its first item', async () => {
        const schedule = await scheduled(`${PLATFORM}
swimlane web "Web"
  item ship "Ship" duration:1w after:platform
`);
        expect(startOf(schedule, 'ship')).toBe(35);
    });

    it('reads a lane declared later, as a forward reference', async () => {
        const schedule = await scheduled(`
swimlane web "Web"
  item ship "Ship" duration:1w after:platform
${PLATFORM}`);
        expect(startOf(schedule, 'ship')).toBe(35);
    });

    it('starts a group and a parallel at the end of the lane', async () => {
        const schedule = await scheduled(`${PLATFORM}
swimlane web "Web"
  group g after:platform
    item in-group duration:1w
  parallel p after:platform
    item in-parallel duration:1w
`);
        expect(startOf(schedule, 'in-group')).toBe(35);
        expect(startOf(schedule, 'in-parallel')).toBe(42);
    });

    it("sets a floating milestone on the lane's end", async () => {
        const schedule = await scheduled(`${PLATFORM}
milestone platform-done "Platform done" after:platform
`);
        expect(dayOf(schedule.milestones.get('platform-done'))).toBe(35);
    });

    it("starts a lane's first work at the end of another lane", async () => {
        const schedule = await scheduled(`${PLATFORM}
swimlane qa "QA" after:platform
  item verify "Verify" duration:1w
  item sign-off "Sign-off" duration:1w
`);
        expect(startOf(schedule, 'verify')).toBe(35);
        expect(startOf(schedule, 'sign-off')).toBe(42);
    });

    it("ends the lane at a trailing parallel's latest track", async () => {
        const schedule = await scheduled(`
swimlane platform "Platform"
  item design "Design" duration:2w
  parallel tracks
    item short duration:1w
    item long duration:4w
swimlane web "Web"
  item ship "Ship" duration:1w after:platform
`);
        expect(startOf(schedule, 'ship')).toBe(42);
    });

    it('treats an empty lane as an empty group: it ends where it starts', async () => {
        const schedule = await scheduled(`
swimlane gate "Gate" after:beta
swimlane web "Web"
  item ship "Ship" duration:1w after:gate
`);
        expect(startOf(schedule, 'ship')).toBe(14);
    });

    it("counts a lane's wave-less background work in its end", async () => {
        const schedule = await scheduled(
            `
swimlane core "Core"
  item x "X" duration:1w wave:w1
  item background "Background" duration:3w
swimlane web "Web"
  item ship "Ship" duration:1w after:core
`,
            `nowline v1

roadmap r "Probe" start:2026-01-05 scale:1w calendar:full length:16w

wave w1 "W1"
`,
        );
        // x runs days 0-7, background 7-28 (no wave, lane order), then ship.
        expect(startOf(schedule, 'ship')).toBe(28);
    });
});

async function laidOut(body: string) {
    const { file, resolved } = await parseAndResolve(HEADER + body);
    const model = layoutRoadmap(file, resolved, { theme: 'light', today: TODAY });
    const schedule = scheduleRoadmap(file, resolved, { today: TODAY });
    return { model, schedule };
}

function dayAt(model: PositionedRoadmap, x: number): number {
    const { originX, pixelsPerDay } = model.timeline;
    return Math.round(((x - originX) / pixelsPerDay) * 100) / 100;
}

function item(model: PositionedRoadmap, id: string): PositionedItem {
    const walk = (children: PositionedTrackChild[]): PositionedItem | undefined => {
        for (const child of children) {
            if (child.kind === 'item') {
                if (child.id === id) return child;
            } else {
                const found = walk(child.children);
                if (found) return found;
            }
        }
        return undefined;
    };
    for (const lane of model.swimlanes) {
        const found = walk(lane.children);
        if (found) return found;
    }
    throw new Error(`no item ${id}`);
}

function lane(model: PositionedRoadmap, id: string): PositionedSwimlane {
    const found = model.swimlanes.find((l) => l.id === id);
    if (!found) throw new Error(`no lane ${id}`);
    return found;
}

/** Both engines' start day for `id`. */
function starts(laid: Awaited<ReturnType<typeof laidOut>>, id: string): [number, number] {
    return [dayAt(laid.model, item(laid.model, id).dateSpan.startX), startOf(laid.schedule, id)];
}

describe('a swimlane id in after: (pixel layout)', () => {
    it('places an item at the end of the lane, as the day scheduler does', async () => {
        const laid = await laidOut(`${PLATFORM}
swimlane web "Web"
  item ship "Ship" duration:1w after:platform
`);
        expect(starts(laid, 'ship')).toEqual([35, 35]);
    });

    it('reads a lane placed later, through the day scheduler', async () => {
        const laid = await laidOut(`
swimlane web "Web"
  item ship "Ship" duration:1w after:platform
${PLATFORM}`);
        expect(starts(laid, 'ship')).toEqual([35, 35]);
    });

    it("starts a lane's first work at the end of another lane", async () => {
        const laid = await laidOut(`${PLATFORM}
swimlane qa "QA" after:platform
  item verify "Verify" duration:1w
  item sign-off "Sign-off" duration:1w
`);
        expect(starts(laid, 'verify')).toEqual([35, 35]);
        expect(starts(laid, 'sign-off')).toEqual([42, 42]);
    });

    it('sets a floating milestone on the lane end', async () => {
        const laid = await laidOut(`${PLATFORM}
milestone platform-done "Platform done" after:platform
`);
        const milestone = laid.model.milestones.find((m) => m.id === 'platform-done');
        expect(dayAt(laid.model, milestone?.center.x ?? 0)).toBe(35);
    });

    it('draws no arrow and no slack arrow for a lane reference', async () => {
        const laid = await laidOut(`${PLATFORM}
swimlane web "Web"
  item ship "Ship" duration:1w after:platform
milestone platform-done "Platform done" after:platform
`);
        expect(laid.model.edges).toEqual([]);
        for (const m of laid.model.milestones) expect(m.slackArrows ?? []).toEqual([]);
    });
});

describe('a swimlane id in before:', () => {
    const BODY = `
swimlane platform "Platform" after:beta
  item design "Design" duration:2w
swimlane ops "Ops"
  item late "Late" duration:4w before:platform
  item early "Early" duration:1w before:platform
`;

    it("caps an item at the start of the lane's first work", async () => {
        const { model } = await laidOut(BODY);
        // platform starts at day 14 (after:beta); late runs days 0-28.
        const late = item(model, 'late');
        expect(late.hasOverflow).toBe(true);
        expect(late.overflowAnchorId).toBe('platform');
        expect(dayAt(model, late.overflowBox?.x ?? 0)).toBe(14);
        expect(dayAt(model, (late.overflowBox?.x ?? 0) + (late.overflowBox?.width ?? 0))).toBe(28);
    });

    it('leaves an item that ends by the cap alone', async () => {
        const { model } = await laidOut(`
swimlane platform "Platform" after:beta
  item design "Design" duration:2w
swimlane ops "Ops"
  item early "Early" duration:1w before:platform
`);
        expect(item(model, 'early').hasOverflow).toBe(false);
    });

    it('reports NL.I1003 for the item, naming the lane as the cap', async () => {
        const { model } = await laidOut(BODY);
        const insight = collectLayoutInsights(model, { locale: 'en-US' }).find(
            (i) => i.code === 'NL.I1003' && i.entityId === 'late',
        );
        expect(insight?.message).toContain('"platform"');
    });

    it("caps a lane at another lane's start", async () => {
        const { model } = await laidOut(`
swimlane platform "Platform" after:beta
  item design "Design" duration:2w
swimlane ops "Ops" before:platform
  item long "Long" duration:4w
`);
        const overflow = lane(model, 'ops').overflowBox;
        expect(overflow).toBeDefined();
        expect(lane(model, 'ops').overflowAnchorId).toBe('platform');
        expect(dayAt(model, overflow?.x ?? 0)).toBe(14);
    });
});
