// The strip under the in-chat preview: what a tool result lists, which of it
// the view validates and draws for the host's state, and how it counts toward
// the iframe height. The DOM and handshake are covered by the AppBridge e2e leg.

import { DEFAULT_SHARE_BASE, decodeText } from '@nowline/share-link';
import { describe, expect, it } from 'vitest';
import { previewActions, previewResultMeta } from '../src/preview-actions.js';
import { parseStripActions, parseStripActionsFromMeta } from '../src/ui/payload.js';
import { desiredHeight, type HostSizing, MIN_HEIGHT_PX } from '../src/ui/sizing.js';
import { STRIP_HEIGHT_PX, visibleBySlot } from '../src/ui/strip.js';

const SOURCE = 'nowline v1\n\nroadmap r "R" start:2026-01-05\n';

describe('what the result lists', () => {
    it('lists Expand centred and the Nowline link on the right', () => {
        const actions = previewActions(SOURCE);
        expect(actions.map((a) => [a.id, a.slot, a.kind])).toEqual([
            ['expand', 'center', 'display-mode'],
            ['nowline', 'end', 'link'],
        ]);
    });

    it('links to the share link for this source at the default origin', () => {
        const link = previewActions(SOURCE).find((a) => a.kind === 'link');
        expect(link?.kind === 'link' && link.href.startsWith(`${DEFAULT_SHARE_BASE}#text=`)).toBe(
            true,
        );
        const hash = new URL((link as { href: string }).href).hash;
        expect(decodeText(hash.slice('#text='.length))).toBe(SOURCE);
    });

    it('round-trips through the result _meta the view parses', () => {
        const meta = JSON.parse(JSON.stringify(previewResultMeta(SOURCE)));
        expect(parseStripActionsFromMeta(meta)).toEqual(previewActions(SOURCE));
    });

    it('offers nothing when a result has no _meta, so no stale list outlives its roadmap', () => {
        expect(parseStripActionsFromMeta(undefined)).toEqual([]);
        expect(parseStripActionsFromMeta({})).toEqual([]);
        expect(parseStripActionsFromMeta({ 'nowline/preview': 'x' })).toEqual([]);
    });
});

describe('parseStripActions', () => {
    it('drops entries that are malformed or of a kind the view does not know', () => {
        const raw = [
            { id: 'a', slot: 'start', label: 'Save', kind: 'call-tool', tool: 'save' },
            { id: 'b', slot: 'middle', label: 'X', kind: 'link', href: 'https://x.test' },
            { id: 'c', slot: 'end', label: '', kind: 'link', href: 'https://x.test' },
            { id: 'd', slot: 'end', label: 'Ok', kind: 'link', href: 'https://x.test/p' },
            'nope',
            null,
        ];
        expect(parseStripActions(raw)).toEqual([
            { id: 'd', slot: 'end', label: 'Ok', kind: 'link', href: 'https://x.test/p' },
        ]);
    });

    it('refuses a link that is not http(s), so a result cannot open anything else', () => {
        const bad = ['javascript:alert(1)', 'data:text/html,x', '//x.test', 'file:///etc/passwd'];
        for (const href of bad) {
            expect(
                parseStripActions([{ id: 'x', slot: 'end', label: 'X', kind: 'link', href }]),
            ).toEqual([]);
        }
    });

    it('treats a missing or non-array list as no actions', () => {
        expect(parseStripActions(undefined)).toEqual([]);
        expect(parseStripActions({})).toEqual([]);
    });
});

describe('which actions the strip draws', () => {
    const actions = parseStripActions(previewActions(SOURCE));

    it('offers Expand only while the host offers fullscreen', () => {
        const ids = (available: string[], current?: string) =>
            Object.values(visibleBySlot(actions, available, current))
                .flat()
                .map((a) => a.id);
        expect(ids(['inline', 'fullscreen'], 'inline')).toEqual(['expand', 'nowline']);
        expect(ids(['inline'], 'inline')).toEqual(['nowline']);
        expect(ids([], undefined)).toEqual(['nowline']);
    });

    it('stops offering Expand once the view is in fullscreen', () => {
        const slots = visibleBySlot(actions, ['inline', 'fullscreen'], 'fullscreen');
        expect(slots.center).toEqual([]);
        expect(slots.end.map((a) => a.id)).toEqual(['nowline']);
    });

    it('puts an action in the slot the result names, one the view has no code for included', () => {
        const later = parseStripActions([
            ...previewActions(SOURCE),
            { id: 'dl', slot: 'start', label: 'Download', kind: 'link', href: 'https://x.test/d' },
        ]);
        const slots = visibleBySlot(later, ['fullscreen'], 'inline');
        expect(slots.start.map((a) => a.id)).toEqual(['dl']);
        expect(slots.center.map((a) => a.id)).toEqual(['expand']);
    });
});

describe('the strip in the iframe height', () => {
    const host: HostSizing = {
        displayMode: 'inline',
        containerDimensions: { maxHeight: 900 },
        viewportHeight: 600,
    };

    it('adds the strip to the diagram, with no padding', () => {
        const h = desiredHeight({
            host,
            natural: { w: 1000, h: 500 },
            width: 760,
            chrome: STRIP_HEIGHT_PX,
        });
        expect(h).toBe(380 + STRIP_HEIGHT_PX);
    });

    it('keeps the floor for the diagram area, not the whole frame', () => {
        const h = desiredHeight({
            host,
            natural: { w: 900, h: 100 },
            width: 800,
            chrome: STRIP_HEIGHT_PX,
        });
        expect(h).toBe(MIN_HEIGHT_PX + STRIP_HEIGHT_PX);
    });

    it('counts the strip against the host limit', () => {
        const h = desiredHeight({
            host: { ...host, containerDimensions: { maxHeight: 700 } },
            natural: { w: 1000, h: 4000 },
            width: 1000,
            chrome: STRIP_HEIGHT_PX,
        });
        expect(h).toBe(700);
    });

    it('fills the host height in a pane or fullscreen, the strip inside it', () => {
        const fullscreen: HostSizing = {
            displayMode: 'fullscreen',
            containerDimensions: { height: 820 },
            viewportHeight: 600,
        };
        expect(
            desiredHeight({
                host: fullscreen,
                natural: { w: 900, h: 100 },
                width: 800,
                chrome: STRIP_HEIGHT_PX,
            }),
        ).toBe(820);
    });
});
