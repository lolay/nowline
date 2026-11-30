// The roadmap's non-working display resolves through the style chain
// (m2p phase 4, decision 2): a roadmap with no `default roadmap non-working:`
// line resolves to `hide`, and the default line sets `show`. Also pins label
// precedence: with several styled labels, the first label's style wins.

import { isItemDeclaration, isSwimlaneDeclaration } from '@nowline/core';
import { describe, expect, it } from 'vitest';
import { resolveStyle, type StyleContext } from '../src/style-resolution.js';
import { darkTheme, grayscaleTheme, lightTheme, resolveColor } from '../src/themes/index.js';
import type { Theme } from '../src/themes/shape.js';
import { parseAndResolve } from './helpers.js';

async function resolveRoadmap(source: string): Promise<{ nonWorking?: string }> {
    const { file, resolved } = await parseAndResolve(source);
    const ctx: StyleContext = {
        theme: lightTheme,
        styles: resolved.config.styles,
        defaults: resolved.config.defaults,
        labels: resolved.content.labels,
        colors: resolved.config.colors,
    };
    return resolveStyle('roadmap', file.roadmapDecl?.properties ?? [], ctx) as {
        nonWorking?: string;
    };
}

const roadmap = 'roadmap r "R" start:2026-01-05 scale:1w\n\nswimlane s\n  item a duration:1w\n';

describe('resolveStyle for the roadmap: non-working', () => {
    it("is 'hide' with no default line", async () => {
        const style = await resolveRoadmap(`nowline v1\n\n${roadmap}`);
        expect(style.nonWorking).toBe('hide');
    });

    it("is 'show' from `default roadmap non-working:show`", async () => {
        const style = await resolveRoadmap(
            `nowline v1\n\nconfig\n\ndefault roadmap non-working:show\n\n${roadmap}`,
        );
        expect(style.nonWorking).toBe('show');
    });

    it("is 'hide' from `default roadmap non-working:hide`", async () => {
        const style = await resolveRoadmap(
            `nowline v1\n\nconfig\n\ndefault roadmap non-working:hide\n\n${roadmap}`,
        );
        expect(style.nonWorking).toBe('hide');
    });
});

describe('resolveStyle: multiple styled labels', () => {
    async function resolveItem(labels: string): Promise<{ bg?: string; fg?: string }> {
        const { file, resolved } = await parseAndResolve(
            [
                'nowline v1',
                '',
                'config',
                '',
                'style first',
                '  bg: red',
                '  fg: blue',
                '',
                'style second',
                '  bg: green',
                '',
                'roadmap r "R" start:2026-01-05 scale:1w',
                '',
                'label one style:first',
                'label two style:second',
                '',
                'swimlane s',
                `  item a duration:1w labels:${labels}`,
                '',
            ].join('\n'),
        );
        const ctx: StyleContext = {
            theme: lightTheme,
            styles: resolved.config.styles,
            defaults: resolved.config.defaults,
            labels: resolved.content.labels,
            colors: resolved.config.colors,
        };
        const lane = file.roadmapEntries.find(isSwimlaneDeclaration);
        const item = lane?.content.find(isItemDeclaration);
        return resolveStyle('item', item?.properties ?? [], ctx) as {
            bg?: string;
            fg?: string;
        };
    }

    it('gives the first label precedence on a key both labels set', async () => {
        const forward = await resolveItem('[one, two]');
        const reversed = await resolveItem('[two, one]');
        const red = (await resolveItem('one')).bg;
        const green = (await resolveItem('two')).bg;
        expect(red).not.toBe(green);
        expect(forward.bg).toBe(red);
        expect(reversed.bg).toBe(green);
    });

    it('still applies a key only a later label sets', async () => {
        const reversed = await resolveItem('[two, one]');
        expect(reversed.fg).toBe((await resolveItem('one')).fg);
    });
});

// A `style:` ref on a `default <entity>` line applies at level 2: the
// referenced block first, then the line's raw props, both below label styles
// and the entity's own `style:`.
describe('resolveStyle: `default <entity> style:`', () => {
    async function resolveItem(config: string, itemProps = '') {
        const { file, resolved } = await parseAndResolve(
            `nowline v1\n\nconfig\n\n${config}\n\nroadmap r "R" start:2026-01-05 scale:1w\n\nswimlane s\n  item a duration:1w${itemProps}\n`,
        );
        const ctx: StyleContext = {
            theme: lightTheme,
            styles: resolved.config.styles,
            defaults: resolved.config.defaults,
            labels: resolved.content.labels,
            colors: resolved.config.colors,
        };
        const lane = file.roadmapEntries.find(isSwimlaneDeclaration);
        const item = lane?.content.find(isItemDeclaration);
        return resolveStyle('item', item?.properties ?? [], ctx);
    }

    it('applies the referenced style block', async () => {
        const plain = await resolveItem('style flagged\n  border: dashed');
        const flagged = await resolveItem(
            'style flagged\n  border: dashed\n\ndefault item style:flagged',
        );
        expect(plain.border).not.toBe('dashed');
        expect(flagged.border).toBe('dashed');
    });

    it("lets the default line's raw props override its style block", async () => {
        const style = await resolveItem(
            'style flagged\n  bg: red\n  border: dashed\n\ndefault item bg:blue style:flagged',
        );
        expect(style.bg).toBe(resolveColor('blue', lightTheme));
        expect(style.border).toBe('dashed');
    });

    it("yields to the entity's own `style:`", async () => {
        const style = await resolveItem(
            'style flagged\n  border: dashed\n\nstyle calm\n  border: dotted\n\ndefault item style:flagged',
            ' style:calm',
        );
        expect(style.border).toBe('dotted');
    });
});

// A `color` declaration (specs/rendering.md § Custom Colors): a color key that
// names it takes the value for the theme being rendered, a named value
// resolves in that theme, and a theme the color leaves out keeps whatever the
// key would have been without it.
describe('resolveStyle: custom colors per theme', () => {
    const config = [
        'color brand light:#2f855a dark:#48bb78',
        'color alert light:#b91c1c dark:red',
        'color edge dark:yellow',
        'style chip',
        '  bg: brand',
        '  text: alert',
        'default item fg:edge',
    ].join('\n');

    async function resolveItem(theme: Theme, itemProps = ' style:chip') {
        const { file, resolved } = await parseAndResolve(
            `nowline v1\n\nconfig\n\n${config}\n\nroadmap r "R" start:2026-01-05 scale:1w\n\nswimlane s\n  item a duration:1w${itemProps}\n`,
        );
        const ctx: StyleContext = {
            theme,
            styles: resolved.config.styles,
            defaults: resolved.config.defaults,
            labels: resolved.content.labels,
            colors: resolved.config.colors,
        };
        const item = file.roadmapEntries
            .find(isSwimlaneDeclaration)
            ?.content.find(isItemDeclaration);
        return resolveStyle('item', item?.properties ?? [], ctx);
    }

    it('takes the light: value under the light theme', async () => {
        const style = await resolveItem(lightTheme);
        expect(style.bg).toBe('#2f855a');
        expect(style.text).toBe('#b91c1c');
    });

    it('takes the dark: value under the dark theme, a named one in the dark palette', async () => {
        const style = await resolveItem(darkTheme);
        expect(style.bg).toBe('#48bb78');
        expect(style.text).toBe(resolveColor('red', darkTheme));
        expect(style.fg).toBe(resolveColor('yellow', darkTheme));
    });

    it('keeps the default for a theme the color leaves out', async () => {
        const plain = await resolveItem(grayscaleTheme, '');
        const styled = await resolveItem(grayscaleTheme);
        expect(styled.bg).toBe(plain.bg);
        expect(styled.text).toBe(plain.text);
        expect(styled.fg).toBe(plain.fg);
        // Under light, `edge` has no value either: the border is the theme's.
        expect((await resolveItem(lightTheme)).fg).toBe(lightTheme.entities.item.fg);
    });
});
