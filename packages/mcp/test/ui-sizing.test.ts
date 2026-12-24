// The in-chat preview's height policy (`ui/sizing.ts`): the diagram at the
// view's width, floored at what the zoom toolbar needs, capped at the host's
// limit; and filled to the space a side pane or fullscreen gives.

import { describe, expect, it } from 'vitest';
import {
    DEFAULT_MAX_HEIGHT_PX,
    desiredHeight,
    fillHeight,
    gesturesFor,
    type HostSizing,
    MIN_HEIGHT_PX,
    PREPAINT_HEIGHT_PX,
} from '../src/ui/sizing.js';

const inline = (maxHeight?: number): HostSizing => ({
    displayMode: 'inline',
    containerDimensions: maxHeight === undefined ? undefined : { maxHeight },
    viewportHeight: 600,
});

describe('in-chat preview sizing', () => {
    it('sizes a short roadmap to its aspect, with no room kept for the menus', () => {
        // 900 x 100 at width 800: the aspect asks for ~89 px, and that is what it gets.
        const h = desiredHeight({ host: inline(900), natural: { w: 900, h: 100 }, width: 800 });
        expect(h).toBe(89);
    });

    it('floors a very flat roadmap at what the toolbar needs', () => {
        const h = desiredHeight({ host: inline(900), natural: { w: 1000, h: 20 }, width: 1000 });
        expect(h).toBe(MIN_HEIGHT_PX);
        // The toolbar (27 px, 8 px from the top) with its margin fits in the floor.
        expect(MIN_HEIGHT_PX).toBeGreaterThanOrEqual(27 + 8 + 8);
    });

    it('follows the diagram for a typical roadmap, with no padding', () => {
        // 1000 x 500 at width 760: 380 px.
        const h = desiredHeight({ host: inline(900), natural: { w: 1000, h: 500 }, width: 760 });
        expect(h).toBe(380);
    });

    it('rounds the aspect height up to a whole pixel', () => {
        const h = desiredHeight({ host: inline(900), natural: { w: 1000, h: 501 }, width: 761 });
        expect(h).toBe(Math.ceil(501 * 0.761));
    });

    it('caps at the host limit, and at the default without one', () => {
        const tall = { w: 1000, h: 4000 };
        expect(desiredHeight({ host: inline(700), natural: tall, width: 1000 })).toBe(700);
        expect(desiredHeight({ host: inline(), natural: tall, width: 1000 })).toBe(
            DEFAULT_MAX_HEIGHT_PX,
        );
    });

    it('never goes below the floor, even under a smaller host limit', () => {
        const h = desiredHeight({ host: inline(30), natural: { w: 1000, h: 20 }, width: 1000 });
        expect(h).toBe(MIN_HEIGHT_PX);
    });

    it('reports a modest non-zero height before the first paint', () => {
        expect(desiredHeight({ host: inline(900), natural: null, width: 800 })).toBe(
            PREPAINT_HEIGHT_PX,
        );
        expect(desiredHeight({ host: inline(300), natural: null, width: 800 })).toBe(300);
    });

    it('fills the host height in fullscreen, whatever the diagram asks for', () => {
        const host: HostSizing = {
            displayMode: 'fullscreen',
            containerDimensions: { height: 820 },
            viewportHeight: 600,
        };
        expect(desiredHeight({ host, natural: { w: 900, h: 100 }, width: 800 })).toBe(820);
        expect(desiredHeight({ host, natural: { w: 900, h: 5000 }, width: 800 })).toBe(820);
    });

    it('fills the iframe viewport in fullscreen when the host gives no dimensions', () => {
        const host: HostSizing = { displayMode: 'fullscreen', viewportHeight: 777 };
        expect(desiredHeight({ host, natural: { w: 900, h: 100 }, width: 800 })).toBe(777);
    });

    it('fills a fixed container height (a side pane) while inline', () => {
        const host: HostSizing = {
            displayMode: 'inline',
            containerDimensions: { height: 640 },
            viewportHeight: 300,
        };
        expect(fillHeight(host)).toBe(640);
        expect(desiredHeight({ host, natural: { w: 900, h: 100 }, width: 360 })).toBe(640);
    });

    it('does not fill when the host gives only a ceiling', () => {
        expect(fillHeight(inline(900))).toBeNull();
    });
});

describe('in-chat preview gestures', () => {
    it('leaves one finger to the chat unless the view is fullscreen', () => {
        expect(gesturesFor('inline')).toBe('cooperative');
        expect(gesturesFor(undefined)).toBe('cooperative');
        expect(gesturesFor('fullscreen')).toBe('full');
    });
});
