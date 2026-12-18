import {
    BUILTIN_CAPACITY_ICONS,
    BUILTIN_ICON_NAMES,
    BUILTIN_STATUSES,
    CALENDAR_MODES,
    COLOR_NAMES,
    INCLUDE_MODES,
    NON_WORKING_DISPLAYS,
    STYLE_PROP_ENUMS,
    UNSET_VALUE,
    WEEKDAYS,
} from '@nowline/core/internal';
import { describe, expect, it } from 'vitest';
import { CompletionItemKind } from '../../src/lsp-protocol.js';
import { parseDocument, services } from '../helpers.js';

// Every closed value set the completion provider offers must be exactly core's
// table (packages/core/src/language/value-tables.ts), the one the validator
// checks against. Driven through the provider, so a local copy, a filter or a
// missed key in completion.ts fails here, not only a drifted re-export.
//
// Style keys are completed in both places they can be set: a `style` block
// (`key: value`, with a space after the colon) and a `default` line
// (`key:value`). The colour keys take hex too, which is free-form and not
// offered.

const ROADMAP = 'nowline v1\n\nroadmap r "R" start:2026-01-05 scale:1w\n\nswimlane s "S"\n';
const STYLE_BLOCK = 'nowline v1\n\nconfig\n\nstyle s\n  ';
const DEFAULT_LINE = 'nowline v1\n\nconfig\n\ndefault roadmap ';

const CASES: { key: string; expected: readonly string[]; source: string }[] = [
    // `none` unsets the key (specs/dsl.md § Defaults, "Unsetting a key").
    {
        key: 'status',
        expected: [...BUILTIN_STATUSES, UNSET_VALUE],
        source: `${ROADMAP}  item a "A" status:`,
    },
    { key: 'owner', expected: [UNSET_VALUE], source: `${ROADMAP}  item a "A" owner:` },
    { key: 'capacity', expected: [UNSET_VALUE], source: `${ROADMAP}  item a "A" capacity:` },
    { key: 'labels', expected: [UNSET_VALUE], source: `${ROADMAP}  item a "A" labels:` },
    // Inside a list `none` is NL.E0415, so it is not offered there.
    { key: 'labels:[', expected: [], source: `${ROADMAP}  item a "A" labels:[` },
    { key: 'icon', expected: BUILTIN_ICON_NAMES, source: `${ROADMAP}  item a "A" icon:` },
    {
        key: 'capacity-icon',
        expected: BUILTIN_CAPACITY_ICONS,
        source: 'nowline v1\n\nconfig\n\ndefault item capacity-icon:',
    },
    {
        key: 'every',
        expected: WEEKDAYS,
        source: 'nowline v1\n\nconfig\n\nnon-working w "W" every:',
    },
    {
        key: 'non-working',
        expected: NON_WORKING_DISPLAYS,
        source: 'nowline v1\n\nconfig\n\ndefault roadmap non-working:',
    },
    // Named by hand, not only through the loop below: the four slots, no `none`.
    {
        key: 'attribution-position (literal)',
        expected: ['auto', 'swimlane', 'header', 'bottom'],
        source: 'nowline v1\n\nconfig\n\ndefault roadmap attribution-position:',
    },
    ...Object.entries(STYLE_PROP_ENUMS).flatMap(([key, expected]) => [
        { key: `${key} (style block)`, expected, source: `${STYLE_BLOCK}${key}: ` },
        { key: `${key} (default line)`, expected, source: `${DEFAULT_LINE}${key}:` },
    ]),
    ...['bg', 'fg', 'text'].flatMap((key) => [
        { key: `${key} (style block)`, expected: COLOR_NAMES, source: `${STYLE_BLOCK}${key}: ` },
        { key: `${key} (default line)`, expected: COLOR_NAMES, source: `${DEFAULT_LINE}${key}:` },
    ]),
    {
        key: 'calendar',
        expected: CALENDAR_MODES,
        source: 'nowline v1\n\nroadmap r "R" start:2026-01-05 calendar:',
    },
    // The per-theme keys of a `color` declaration take the same built-in names.
    ...['light', 'dark', 'grayscale'].map((key) => ({
        key: `color ${key}`,
        expected: COLOR_NAMES,
        source: `nowline v1\n\nconfig\n\ncolor brand ${key}:`,
    })),
    ...['config', 'roadmap'].map((key) => ({
        key: `include ${key}`,
        expected: INCLUDE_MODES,
        source: `nowline v1\n\ninclude "shared.nowline" ${key}:`,
    })),
];

async function builtInValues(source: string): Promise<string[]> {
    const doc = await parseDocument(source);
    const lines = source.split('\n');
    const list = await services().Nowline.lsp.CompletionProvider!.getCompletion(doc, {
        textDocument: { uri: doc.uri.toString() },
        position: { line: lines.length - 1, character: lines.at(-1)!.length },
    });
    // The sources declare no labels, so every EnumMember is a built-in value.
    return (list?.items ?? [])
        .filter((item) => item.kind === CompletionItemKind.EnumMember)
        .map((item) => item.label);
}

describe('LSP completion: value sets match core', () => {
    it.each(CASES)('offers exactly the core table after $key:', async ({ expected, source }) => {
        expect(await builtInValues(source)).toEqual([...expected]);
    });
});

// A `bg:`, `fg:` or `text:` value may also name a `color` declaration
// (specs/dsl.md § Config Section, Colors). A `color` line's own values may
// not, so its keys offer only the built-in names.
describe('LSP completion: declared colors', () => {
    const CONFIG =
        'nowline v1\n\nconfig\n\ncolor brand "Brand" light:#2f855a dark:#48bb78\nstyle brand\n  bg: red\n';

    async function colorItems(source: string) {
        const doc = await parseDocument(source);
        const lines = source.split('\n');
        const list = await services().Nowline.lsp.CompletionProvider!.getCompletion(doc, {
            textDocument: { uri: doc.uri.toString() },
            position: { line: lines.length - 1, character: lines.at(-1)!.length },
        });
        return (list?.items ?? []).filter((item) => item.kind === CompletionItemKind.Color);
    }

    it.each([
        ['bg (style block)', `${CONFIG}style chip\n  bg: `],
        ['text (style block)', `${CONFIG}style chip\n  text: `],
        ['fg (default line)', `${CONFIG}default item fg:`],
    ])('offers the declared color after %s', async (_name, source) => {
        const items = await colorItems(source);
        expect(items.map((i) => [i.label, i.detail])).toEqual([['brand', 'color — Brand']]);
    });

    it('does not offer a color after style:, nor a style after bg:', async () => {
        const afterStyle = await colorItems(`${CONFIG}default item style:`);
        expect(afterStyle.map((i) => i.detail)).toEqual(['style']);
    });

    it('offers no color id after a color line key', async () => {
        expect(await colorItems(`${CONFIG}color edge dark:`)).toEqual([]);
    });
});
