// `default <entity>` bulk state (specs/dsl.md § Defaults): `default item`
// supplies `status:`, `labels:` and `capacity:` to every item that doesn't
// set them, and `default swimlane` supplies `owner:`. The entity's own value
// wins the whole key.

import { describe, expect, it } from 'vitest';
import {
    layoutRoadmap,
    type PositionedItem,
    type PositionedRoadmap,
    type PositionedTrackChild,
    scheduleRoadmap,
} from '../src/index.js';
import { parseAndResolve, parseAndResolveFiles } from './helpers.js';

function collectItems(children: PositionedTrackChild[], out: PositionedItem[]): void {
    for (const child of children) {
        if (child.kind === 'item') out.push(child);
        else collectItems(child.children, out);
    }
}

function itemsById(model: PositionedRoadmap): Map<string, PositionedItem> {
    const items: PositionedItem[] = [];
    for (const lane of model.swimlanes) collectItems(lane.children, items);
    return new Map(items.map((item) => [item.id ?? '', item]));
}

async function lay(source: string): Promise<PositionedRoadmap> {
    const { file, resolved } = await parseAndResolve(source);
    return layoutRoadmap(file, resolved, { theme: 'light' });
}

const ROADMAP = `nowline v1

config

default item status:at-risk labels:[platform] capacity:2

roadmap r "Defaults" start:2026-01-05 scale:1w

label platform "Platform"
label web "Web"
size m effort:2w

swimlane eng "Engineering" capacity:4
  item bare "Bare" duration:2w
  item own "Own" duration:2w status:done labels:[web] capacity:1
  parallel p
    item nested "Nested" duration:1w
    item sized "Sized" size:m
`;

describe('default item bulk state', () => {
    it('applies status, labels and capacity where the item sets none', async () => {
        const items = itemsById(await lay(ROADMAP));
        const bare = items.get('bare');
        expect(bare?.status).toBe('at-risk');
        expect(bare?.labelChips.map((chip) => chip.text)).toEqual(['Platform']);
        expect(bare?.capacity?.value).toBe(2);
        // Inside a parallel too.
        expect(items.get('nested')?.status).toBe('at-risk');
        expect(items.get('nested')?.capacity?.value).toBe(2);
    });

    it("keeps the item's own value for each key, whole", async () => {
        const own = itemsById(await lay(ROADMAP)).get('own');
        expect(own?.status).toBe('done');
        expect(own?.labelChips.map((chip) => chip.text)).toEqual(['Web']);
        expect(own?.capacity?.value).toBe(1);
    });

    it('divides a sized item by the default capacity in the schedule', async () => {
        const { file, resolved } = await parseAndResolve(ROADMAP);
        const schedule = scheduleRoadmap(file, resolved, {
            today: new Date(Date.UTC(2026, 0, 5)),
        });
        // `size m effort:2w` at the default `capacity:2`: one week of work days.
        expect(schedule.items.get('sized')?.days).toBe(5);
    });

    it('draws nothing from the default line when it sets no applied key', async () => {
        const plain = itemsById(await lay(ROADMAP.replace(/^default item .*$/m, ''))).get('bare');
        expect(plain?.status).toBe('planned');
        expect(plain?.labelChips).toEqual([]);
        expect(plain?.capacity).toBeNull();
    });

    it("keeps an isolated include's items on its own defaults", async () => {
        const { file, resolved } = await parseAndResolveFiles({
            'main.nowline': `nowline v1

include "./partner.nowline" config:isolate roadmap:isolate

config

default item status:blocked

roadmap r "Main" start:2026-01-05

swimlane mine "Mine"
  item a "A" duration:1w
`,
            'partner.nowline': `nowline v1

config

default item status:done

roadmap p "Partner" start:2026-01-05

swimlane theirs "Theirs"
  item b "B" duration:1w
`,
        });
        const model = layoutRoadmap(file, resolved, { theme: 'light' });
        expect(itemsById(model).get('a')?.status).toBe('blocked');
        const regionItems: PositionedItem[] = [];
        for (const region of model.includes) {
            for (const lane of region.nestedSwimlanes) collectItems(lane.children, regionItems);
        }
        expect(regionItems.map((item) => item.status)).toEqual(['done']);
    });
});

describe('default swimlane owner', () => {
    it('labels the lane tab with the default owner when the lane sets none', async () => {
        const model = await lay(`nowline v1

config

default swimlane owner:web

roadmap r "Owners" start:2026-01-05

team web "Web Team"
person sam "Sam Chen"

swimlane a "A"
  item x duration:1w
swimlane b "B" owner:sam
  item y duration:1w
`);
        const [a, b] = model.swimlanes;
        expect(a.owner).toBe('Web Team');
        expect(a.ownerKind).toBe('team');
        expect(b.owner).toBe('Sam Chen');
    });
});

// specs/dsl.md § Defaults, "Unsetting a key": `none` (or `labels:[]`) keeps
// the default off, and the entity draws as if no line named the key.
describe('unsetting a defaulted key', () => {
    it('draws an item with none as if neither it nor the default set the key', async () => {
        const items = itemsById(
            await lay(
                ROADMAP.replace(
                    'item own "Own" duration:2w status:done labels:[web] capacity:1',
                    'item own "Own" duration:2w status:none labels:none capacity:none\n  item empty "Empty" duration:2w labels:[]',
                ),
            ),
        );
        const own = items.get('own');
        expect(own?.status).toBe('planned');
        expect(own?.labelChips).toEqual([]);
        expect(own?.capacity).toBeNull();
        const empty = items.get('empty');
        expect(empty?.labelChips).toEqual([]);
        expect(empty?.status).toBe('at-risk');
    });

    it('gives an item with owner:none no owner', async () => {
        const items = itemsById(
            await lay(
                ROADMAP.replace(
                    'item bare "Bare" duration:2w',
                    'item bare "Bare" duration:2w owner:none',
                ),
            ),
        );
        expect(items.get('bare')?.owner).toBeUndefined();
    });

    it('draws no owner on a lane with owner:none', async () => {
        const model = await lay(`nowline v1

config

default swimlane owner:web

roadmap r "Owners" start:2026-01-05

team web "Web Team"

swimlane a "A" owner:none
  item x duration:1w
`);
        expect(model.swimlanes[0].owner).toBeUndefined();
    });
});
