// Every flag `nowline` accepts, in a module with no runtime imports, so a
// script can load it with Node's built-in type stripping and no build: the
// GitHub Action's flag-parity check (packages/nowline-action/scripts/
// check-flag-parity.mjs) reads it in `make lint`. Keep it import-free; a type-only
// import is erased and fine.

import type { ParseArgsConfig } from 'node:util';

/**
 * Every flag `nowline` accepts. Exported so a test can check that `--help` and
 * `nowline.1` document each one, and so the action's parity check can list them.
 */
export const ARGV_OPTIONS = {
    help: { type: 'boolean', short: 'h' },
    version: { type: 'boolean', short: 'V' },
    verbose: { type: 'boolean', short: 'v' },
    quiet: { type: 'boolean', short: 'q' },

    output: { type: 'string', short: 'o' },
    format: { type: 'string', short: 'f' },
    'input-format': { type: 'string' },
    config: { type: 'string' },

    serve: { type: 'boolean' },
    init: { type: 'boolean' },
    mcp: { type: 'boolean' },
    'mcp-install': { type: 'boolean' },
    'mcp-uninstall': { type: 'boolean' },
    'print-config': { type: 'boolean' },
    'init-config': { type: 'boolean' },
    'dry-run': { type: 'boolean', short: 'n' },

    theme: { type: 'string', short: 't' },
    // `--now <date>` overrides the now-line position; without it, the
    // CLI defaults to today's calendar date. Use `--now -` to
    // suppress the now-line entirely (Unix-`-` sentinel; same idea
    // as `-o -` for stdout).
    now: { type: 'string' },
    // `--from <date>` starts a drawn render at a date (inclusive: the first day
    // drawn) and `--until <date>` stops it at one; `-` clears a config file's
    // `from:` or `until:`. `--from` is not `--start`, the MS Project start date.
    from: { type: 'string' },
    until: { type: 'string' },
    // `--split <date>[,<date>...]` cuts a pdf or pptx render into pieces in one
    // file, each date the first day of a new piece; `-` clears a config file's
    // `split:`.
    split: { type: 'string' },
    // `--page-break <id>[,<id>...]` starts a new page or slide at each listed
    // swimlane of a pdf or pptx render; `-` clears a config file's `page-break:`.
    'page-break': { type: 'string' },
    // `--timezone` controls which civil date is "today" when --now is
    // omitted. Accepts IANA names, ISO offsets, "UTC", "Z", or "local".
    timezone: { type: 'string' },
    'no-links': { type: 'boolean' },
    scale: { type: 'string', short: 's' },
    strict: { type: 'boolean' },
    width: { type: 'string', short: 'w' },
    'non-working': { type: 'string' },
    // `--background <theme|none>`: `none` leaves the canvas background out (svg, png, pptx).
    background: { type: 'string' },
    'asset-root': { type: 'string' },
    'include-root': { type: 'string' },
    'no-includes': { type: 'boolean' },

    port: { type: 'string', short: 'p' },
    host: { type: 'string' },
    open: { type: 'boolean' },

    'diagnostic-format': { type: 'string' },

    template: { type: 'string' },

    // MCP
    root: { type: 'string' },
    'no-skills': { type: 'boolean' },
    'no-local-files': { type: 'boolean' },
    'share-url': { type: 'string' },
    scope: { type: 'string' },
    server: { type: 'string' },

    // Format-specific (m2c)
    'page-size': { type: 'string' },
    orientation: { type: 'string' },
    margin: { type: 'string' },
    pages: { type: 'string' },
    'min-text-size': { type: 'string' },
    'font-sans': { type: 'string' },
    'font-mono': { type: 'string' },
    headless: { type: 'boolean' },
    'use-system-fonts': { type: 'boolean' },
    start: { type: 'string' },

    // Localization (m-loc-b)
    locale: { type: 'string' },
} satisfies NonNullable<ParseArgsConfig['options']>;
