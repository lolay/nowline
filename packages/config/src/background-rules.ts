// The rule every surface applies to the `background` option: `none` is for the
// formats that can show a deck's or a page's own background through the
// drawing. The CLI, the MCP server, the VS Code extension, the Action and the
// export kernel call this module instead of keeping a copy, so the format
// list and its wording are written once.
//
// A check returns a violation as data; {@link describeBackgroundViolation}
// words it, naming the value by where it came from (`--background`, a setting,
// an Action input) as a {@link OptionSource}.
//
// This file is browser-safe, as `window-rules.ts` is: no `node:` imports, and
// the export kernel reaches it through the `@nowline/config/background-rules`
// subpath so its own entry stays browser-safe too.

import type { Background } from './export-options.js';

export type { Background };

import { type OptionSource, sourceName } from './surface-options.js';
import { formatList } from './window-rules.js';

/**
 * The formats `background: none` applies to: svg and png come out transparent,
 * pptx writes no slide background. PDF paints the page white whatever the SVG
 * holds and HTML keeps its page color, so they refuse it.
 */
export type BackgroundFormat = 'svg' | 'png' | 'pptx';
export const BACKGROUND_FORMATS: readonly BackgroundFormat[] = ['svg', 'png', 'pptx'];

export function isBackgroundFormat(format: string): format is BackgroundFormat {
    return (BACKGROUND_FORMATS as readonly string[]).includes(format);
}

export interface BackgroundViolation {
    rule: 'format';
    format: string;
}

/**
 * `format` is a violation when `background` is `none` and the format cannot
 * leave the background out. `theme`, and no value, are fine for every format.
 */
export function checkBackgroundFormat(
    background: Background | undefined,
    format: string,
): BackgroundViolation | undefined {
    return background === 'none' && !isBackgroundFormat(format)
        ? { rule: 'format', format }
        : undefined;
}

const FLAG_SOURCE: OptionSource = { kind: 'flag', name: '--background' };

/** A violation as a sentence without a lead (each surface adds its own), the value named by `source`. */
export function describeBackgroundViolation(
    violation: BackgroundViolation,
    source: OptionSource = FLAG_SOURCE,
): string {
    return `${sourceName(source)} none applies to ${formatList(BACKGROUND_FORMATS)}, not ${violation.format}.`;
}
