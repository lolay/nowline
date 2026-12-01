// A `before:` overrun (specs/rendering.md "Before Constraints"): an item's
// red tail covers only its own late part, and its `past <cap>` label keeps
// clear of an in-bar caption; a group's, parallel's or swimlane's overrun
// covers its body or band from the cap, behind its children.

import { describe, expect, it } from 'vitest';
import {
    collectLayoutInsights,
    layoutRoadmap,
    type PositionedGroup,
    type PositionedItem,
    type PositionedParallel,
    type PositionedRoadmap,
    type PositionedSwimlane,
    type PositionedTrackChild,
} from '../src/index.js';
import { parseAndResolve } from './helpers.js';

const TODAY = new Date(Date.UTC(2026, 0, 5));

const HEADER = `nowline v1

roadmap r "Probe" start:2026-01-05 scale:1w calendar:full length:12w

anchor freeze date:2026-01-19
`;

async function laidOut(body: string): Promise<PositionedRoadmap> {
    const { file, resolved } = await parseAndResolve(HEADER + body);
    return layoutRoadmap(file, resolved, { theme: 'light', today: TODAY });
}

/** Days from the roadmap start at chart x, to two decimals. */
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

describe('item before: tail', () => {
    it('starts at the cap when the item starts before it', async () => {
        const model = await laidOut(`
swimlane s "Team"
  item a "A" duration:3w before:freeze
`);
        const a = item(model, 'a');
        expect(a.hasOverflow).toBe(true);
        expect(dayAt(model, a.overflowBox?.x ?? 0)).toBe(14);
        expect(dayAt(model, (a.overflowBox?.x ?? 0) + (a.overflowBox?.width ?? 0))).toBe(21);
    });

    it('starts at the item when the item starts past the cap', async () => {
        // Regression: the tail ran from the cap, leftward over `a`.
        const model = await laidOut(`
swimlane s "Team"
  item a "A" duration:3w
  item b "B" duration:2w before:freeze
`);
        const b = item(model, 'b');
        expect(b.hasOverflow).toBe(true);
        expect(b.overflowBox?.x).toBe(b.dateSpan.startX);
        expect(b.overflowBox?.width).toBe(b.dateSpan.endX - b.dateSpan.startX);
    });
});

describe('item before: tail height', () => {
    it('covers a bar grown by a wrapped title', async () => {
        const model = await laidOut(`
swimlane s "Team"
  item a "A" duration:3w
  item b "A title long enough to wrap inside the bar" duration:5w before:freeze
`);
        const b = item(model, 'b');
        // Taller than the 56 px band: the title wrapped.
        expect(b.box.height).toBeGreaterThan(56);
        expect(b.overflowBox?.y).toBe(b.box.y);
        expect(b.overflowBox?.height).toBe(b.box.height);
    });
});

describe('item before: tail label', () => {
    it('centres on the tail when the caption is clear of it', async () => {
        const model = await laidOut(`
swimlane s "Team"
  item a "A rather long title that spills" duration:1d
  item b "B" duration:4w before:freeze
`);
        const b = item(model, 'b');
        // `b` starts on day 1, so its tail runs from the cap (day 14) to day 29.
        expect(b.textSpills).toBe(false);
        expect(b.overflowLabel?.text).toBe('past freeze');
        const tail = b.overflowBox;
        if (!tail) throw new Error('no tail');
        expect(b.overflowLabel?.x).toBe(tail.x + tail.width / 2);
    });

    it('is dropped when the in-bar caption leaves too little of the tail', async () => {
        const model = await laidOut(`
swimlane s "Team"
  item a "A" duration:3w
  item b "Build" duration:2w before:freeze
`);
        const b = item(model, 'b');
        expect(b.textSpills).toBe(false);
        expect(b.hasOverflow).toBe(true);
        expect(b.overflowLabel).toBeUndefined();
    });

    it('centres right of an in-bar caption the tail runs under', async () => {
        const model = await laidOut(`
swimlane s "Team"
  item a "A" duration:3w
  item b "Build" duration:6w before:freeze
`);
        const b = item(model, 'b');
        const tail = b.overflowBox;
        if (!tail || !b.overflowLabel) throw new Error('no labelled tail');
        expect(tail.x).toBe(b.dateSpan.startX);
        // Right of the caption, so not at the tail's centre.
        expect(b.overflowLabel.x).toBeGreaterThan(tail.x + tail.width / 2);
        expect(b.overflowLabel.x).toBeLessThan(tail.x + tail.width);
    });
});

function container(model: PositionedRoadmap, id: string): PositionedGroup | PositionedParallel {
    const walk = (
        children: PositionedTrackChild[],
    ): PositionedGroup | PositionedParallel | undefined => {
        for (const child of children) {
            if (child.kind === 'item') continue;
            if (child.id === id) return child;
            const found = walk(child.children);
            if (found) return found;
        }
        return undefined;
    };
    for (const lane of model.swimlanes) {
        const found = walk(lane.children);
        if (found) return found;
    }
    throw new Error(`no container ${id}`);
}

function lane(model: PositionedRoadmap, id: string): PositionedSwimlane {
    const found = model.swimlanes.find((l) => l.id === id);
    if (!found) throw new Error(`no lane ${id}`);
    return found;
}

describe('group and parallel before: overrun', () => {
    const body = `
swimlane s "Team"
  group api "API" before:freeze
    item a "A" duration:1w
    item b "B" duration:2w before:freeze
    item c "C" duration:1w
  parallel p "P" before:freeze
    item d "D" duration:1w before:freeze
    item e "E" duration:2w
`;

    it('covers the body from the cap to the end', async () => {
        const model = await laidOut(body);
        const api = container(model, 'api');
        const box = api.overflowBox;
        if (!box) throw new Error('no overrun');
        expect(dayAt(model, box.x)).toBe(14);
        expect(box.x + box.width).toBe(api.box.x + api.box.width);
        expect(box.y).toBe(api.box.y + api.headerHeight);
        expect(box.y + box.height).toBe(api.box.y + api.box.height);
        expect(api.overflowAnchorId).toBe('freeze');
    });

    it('covers the whole body when the container starts past the cap', async () => {
        const model = await laidOut(body);
        const p = container(model, 'p');
        expect(p.overflowBox?.x).toBe(p.box.x);
        expect(p.overflowBox?.width).toBe(p.box.width);
    });

    it('does not paint the children that carry no before: of their own', async () => {
        const model = await laidOut(body);
        expect(item(model, 'b').hasOverflow).toBe(true);
        expect(item(model, 'c').hasOverflow).toBe(false);
        expect(item(model, 'd').hasOverflow).toBe(true);
        expect(item(model, 'e').hasOverflow).toBe(false);
    });

    it('applies an inline before: date too', async () => {
        const model = await laidOut(`
swimlane s "Team"
  group g "G" before:2026-01-12
    item a "A" duration:2w
`);
        const box = container(model, 'g').overflowBox;
        expect(box && dayAt(model, box.x)).toBe(7);
    });

    it('reads a forward reference to later work', async () => {
        const model = await laidOut(`
swimlane s "Team"
  group g "G" before:late
    item a "A" duration:3w

swimlane t "Other"
  item lead "Lead" duration:1w
  item late "Late" duration:1w
`);
        const box = container(model, 'g').overflowBox;
        expect(box && dayAt(model, box.x)).toBe(7);
    });

    it('is omitted when the container ends by its cap', async () => {
        const model = await laidOut(`
swimlane s "Team"
  group g "G" before:freeze
    item a "A" duration:2w
`);
        expect(container(model, 'g').overflowBox).toBeUndefined();
    });

    it('is omitted for an empty block past its cap', async () => {
        const model = await laidOut(`
swimlane s "Team"
  item a "A" duration:3w
  parallel p "P" before:freeze
`);
        expect(container(model, 'p').overflowBox).toBeUndefined();
        expect(collectLayoutInsights(model).some((i) => i.message.includes('"p"'))).toBe(false);
    });

    it('reports NL.I1003 for each overrunning container', async () => {
        const model = await laidOut(body);
        const messages = collectLayoutInsights(model)
            .filter((i) => i.code === 'NL.I1003')
            .map((i) => i.message);
        expect(messages).toContain('Group "api" extends past its "before:" anchor "freeze".');
        expect(messages).toContain(
            'Parallel block "p" extends past its "before:" anchor "freeze".',
        );
        expect(messages).toContain('Item "b" extends past its "before:" anchor "freeze".');
        expect(messages.some((m) => m.includes('"c"'))).toBe(false);
    });
});

describe('swimlane before: overrun', () => {
    const body = `
swimlane core "Core"
  item x "X" duration:1w

swimlane docs "Docs" before:freeze
  item d "Write" duration:2w
  item e "Review" duration:1w before:freeze
  item f "Publish" duration:1w
`;

    it('covers the full band height from the cap to the lane end', async () => {
        const model = await laidOut(body);
        const docs = lane(model, 'docs');
        const box = docs.overflowBox;
        if (!box) throw new Error('no overrun');
        expect(dayAt(model, box.x)).toBe(14);
        expect(dayAt(model, box.x + box.width)).toBe(28);
        expect(box.y).toBe(docs.box.y);
        expect(box.height).toBe(docs.box.height);
        expect(lane(model, 'core').overflowBox).toBeUndefined();
    });

    it('reports NL.I1003 for the lane', async () => {
        const model = await laidOut(body);
        const messages = collectLayoutInsights(model).map((i) => i.message);
        expect(messages).toContain('Swimlane "docs" extends past its "before:" anchor "freeze".');
    });
});
