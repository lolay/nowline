// A swimlane id as an `after:` or `before:` target reads like a group's: `after:`
// waits for the end of the lane's last work (wave-less work included), and
// `before:` caps at the start of its first (specs/dsl.md "Dependencies and
// Anchoring"). Engine C (`scheduleRoadmap`) is checked here.

import { describe, expect, it } from 'vitest';
import { scheduleRoadmap } from '../src/index.js';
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
