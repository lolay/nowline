import * as path from 'node:path';

import * as core from '@actions/core';
import { normalizeThemeName, resolveToday, THEME_NAMES, type ThemeName } from '@nowline/layout';

import type { FlagValues, RenderOptions } from './cli.js';
import { FLAG_INPUTS } from './flags.js';
import { splitArgs } from './split-args.js';

export type Mode = 'file' | 'markdown';
export type Format = 'svg' | 'png';
export type Theme = ThemeName;
/** A non-working display. Duplicates layout's `NonWorkingDisplay`, which the Action could now import as it does themes. */
export type NonWorking = 'hide' | 'show';

export interface ActionInputs {
    mode: Mode;
    input?: string;
    output?: string;
    files: string;
    outputDir: string;
    format: Format;
    /** Undefined when the input is empty, so the config file's theme or the CLI's own `light` applies. */
    theme?: Theme;
    /** Undefined when the input is empty, so the file's own key still applies. */
    nonWorking?: NonWorking;
    /** `-` or a date for `--now`; undefined leaves the CLI default (today). */
    now?: string;
    /**
     * The other flag inputs that are set (`width`, `no-links`, ...), by input
     * name; path inputs already resolved against the repo root. `config` is
     * also set when the run setup finds a config file at the repo root
     * (`resolveConfigInput`).
     */
    flags: FlagValues;
    /** Extra CLI arguments, appended after every flag the Action sets. */
    extraArgs: readonly string[];
    cliVersion?: string;
}

export interface RunResult {
    rendered: number;
    failed: number;
    changedFiles: string[];
}

function readMode(): Mode {
    const raw = core.getInput('mode') || 'file';
    if (raw !== 'file' && raw !== 'markdown') {
        throw new Error(`mode must be "file" or "markdown" (got "${raw}")`);
    }
    return raw;
}

function readFormat(): Format {
    const raw = core.getInput('format') || 'svg';
    if (raw !== 'svg' && raw !== 'png') {
        throw new Error(`format must be "svg" or "png" (got "${raw}")`);
    }
    return raw;
}

function readTheme(): Theme | undefined {
    const raw = core.getInput('theme');
    if (raw === '') return undefined;
    // Layout's parser, bundled (tree-shaken to a few hundred bytes), so the
    // Action accepts exactly the themes the lock-step CLI renders.
    const theme = normalizeThemeName(raw);
    if (!theme) {
        const choices = THEME_NAMES.map((name) => `"${name}"`).join(', ');
        throw new Error(`theme must be one of ${choices} (got "${raw}")`);
    }
    return theme;
}

function readNonWorking(): NonWorking | undefined {
    const raw = core.getInput('non-working');
    if (raw === '') return undefined;
    if (raw !== 'hide' && raw !== 'show') {
        throw new Error(`non-working must be "hide" or "show" (got "${raw}")`);
    }
    return raw;
}

function readNow(): string | undefined {
    const raw = core.getInput('now');
    if (raw === '') return undefined;
    // Layout's parser, the one the CLI's `--now` uses, so the Action accepts
    // exactly what the CLI does and a typo fails here, not mid-render.
    if (raw === '-' || resolveToday({ now: raw })) return raw;
    throw new Error(
        `now must be "-" or a date like 2026-01-15 or 2026-01-15T09:00:00Z (got "${raw}")`,
    );
}

// Read and checked by their own readers above, then passed as typed fields.
const TYPED_INPUTS = new Set(['theme', 'non-working', 'now']);

// The CLI's own test for "a font path, not an alias" (export-core's font
// resolver), so an alias such as `dejavu` is passed as written.
function looksLikeFontPath(raw: string): boolean {
    return (
        path.isAbsolute(raw) ||
        raw.startsWith('.') ||
        raw.includes('/') ||
        raw.includes('\\') ||
        /\.(ttf|otf|ttc)$/i.test(raw)
    );
}

/**
 * Read every flag input in the table that has no reader of its own. Values
 * are left to the CLI to check, so its error lands in the log; a switch must
 * be `true` or `false`. A relative path resolves against `repoRoot`, because
 * markdown-mode renders run from each markdown file's directory.
 */
export function readFlagInputs(repoRoot: string): FlagValues {
    const flags: Record<string, string | true> = {};
    for (const { input, kind } of FLAG_INPUTS) {
        if (TYPED_INPUTS.has(input)) continue;
        const raw = core.getInput(input);
        if (raw === '') continue;
        if (kind === 'switch') {
            const lower = raw.toLowerCase();
            if (lower === 'true') flags[input] = true;
            else if (lower !== 'false') {
                throw new Error(`${input} must be "true" or "false" (got "${raw}")`);
            }
        } else if (kind === 'path' || (kind === 'font' && looksLikeFontPath(raw))) {
            flags[input] = path.resolve(repoRoot, raw);
        } else {
            flags[input] = raw;
        }
    }
    return flags;
}

/** The render options every CLI call in a run shares. */
export function renderOptions(inputs: ActionInputs): RenderOptions {
    return {
        format: inputs.format,
        theme: inputs.theme,
        nonWorking: inputs.nonWorking,
        now: inputs.now,
        flags: inputs.flags,
        extraArgs: inputs.extraArgs,
    };
}

export function parseInputs(): ActionInputs {
    const mode = readMode();
    const input = core.getInput('input') || undefined;
    const output = core.getInput('output') || undefined;
    const files = core.getInput('files') || '**/*.md';
    const outputDir = core.getInput('output-dir') || '.nowline/';
    const cliVersion = core.getInput('cli-version') || undefined;

    if (mode === 'file') {
        if (!input) throw new Error('file mode requires the "input" input');
        if (!output) throw new Error('file mode requires the "output" input');
    }

    return {
        mode,
        input,
        output,
        files,
        outputDir,
        format: readFormat(),
        theme: readTheme(),
        nonWorking: readNonWorking(),
        now: readNow(),
        flags: readFlagInputs(process.cwd()),
        extraArgs: splitArgs(core.getInput('args')),
        cliVersion,
    };
}
