// A label's style colours its own chip and never the entity it is on
// (specs/dsl.md § Label Declaration, lolay/nowline#279). The style chain used
// to layer each label's `style:` onto the host, so a tagged bar was
// filled with the chip's colours.

import { describe, expect, it } from 'vitest';
import {
    layoutRoadmap,
    type PositionedGroup,
    type PositionedItem,
    type PositionedTrackChild,
} from '../src/index.js';
import { lightTheme, resolveColor } from '../src/themes/index.js';
import { parseAndResolve } from './helpers.js';

const SOURCE = [
    'nowline v1',
    '',
    'config',
    '',
    'style blocked-style "Blocked"',
    '  bg: #e53e3e',
    '  fg: #e53e3e',
    '  text: #ffffff',
    '  border: dashed',
    '',
    'roadmap demo "Demo" start:2026-01-05 scale:1m',
    '',
    'label blocked "Blocked" style:blocked-style',
    '',
    'swimlane work "Work"',
    '  item a "Plain item" duration:2w',
    '  item b "Blocked item" duration:2w labels:blocked',
    '  group g "Tagged group" labels:blocked',
    '    item c "Inside" duration:1w',
    '  group h "Plain group"',
    '    item d "Inside too" duration:1w',
    '',
].join('\n');

function collect(children: PositionedTrackChild[], out: PositionedTrackChild[]): void {
    for (const child of children) {
        out.push(child);
        if (child.kind !== 'item') collect(child.children, out);
    }
}

async function layoutById(): Promise<Map<string, PositionedTrackChild>> {
    const { file, resolved } = await parseAndResolve(SOURCE);
    const model = layoutRoadmap(file, resolved, { today: new Date(Date.UTC(2026, 0, 5)) });
    const all: PositionedTrackChild[] = [];
    for (const lane of model.swimlanes) collect(lane.children, all);
    const byId = new Map<string, PositionedTrackChild>();
    for (const child of all) if (child.id) byId.set(child.id, child);
    return byId;
}

describe("a label's style stays on its chip", () => {
    it('leaves a tagged bar at the theme default fill, text and border', async () => {
        const byId = await layoutById();
        const plain = byId.get('a') as PositionedItem;
        const tagged = byId.get('b') as PositionedItem;
        expect(tagged.style.bg).toBe(plain.style.bg);
        expect(tagged.style.fg).toBe(plain.style.fg);
        expect(tagged.style.text).toBe(plain.style.text);
        expect(tagged.style.border).toBe(plain.style.border);
        expect(tagged.style.bg).not.toBe('#e53e3e');
    });

    it("colours the chip with the label's style", async () => {
        const tagged = (await layoutById()).get('b') as PositionedItem;
        expect(tagged.labelChips.map((chip) => chip.text)).toEqual(['Blocked']);
        const [chip] = tagged.labelChips;
        expect(chip.style.bg).toBe(resolveColor('#e53e3e', lightTheme));
        expect(chip.style.text).toBe(resolveColor('#ffffff', lightTheme));
        expect(chip.style.border).toBe('dashed');
    });

    it('leaves a tagged group at the default group style', async () => {
        const byId = await layoutById();
        const tagged = byId.get('g') as PositionedGroup;
        const plain = byId.get('h') as PositionedGroup;
        expect(tagged.style.bg).toBe(plain.style.bg);
        expect(tagged.style.border).toBe(plain.style.border);
    });
});
