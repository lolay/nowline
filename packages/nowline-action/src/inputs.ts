import * as path from 'node:path';

import * as core from '@actions/core';
import {
    BACKGROUND_SPEC,
    checkBackgroundFormat,
    checkPageBreakPages,
    checkWindowFormat,
    describeBackgroundViolation,
    describeWindowViolation,
    isPageFormat,
    minTextSizeSpec,
    type OptionSpec,
    PAGE_BREAK_SPEC,
    type PageFormat,
    pageOptionSpecs,
} from '@nowline/config';
import { normalizeThemeName, resolveToday, THEME_NAMES, type ThemeName } from '@nowline/layout';

import type { FlagValues, RenderOptions } from './cli.js';
import { EXTENSION_FORMATS, FILE_MODE_FORMATS, FLAG_INPUTS, MARKDOWN_FORMATS } from './flags.js';
import { splitArgs } from './split-args.js';

export type Mode = 'file' | 'markdown';
/** A format file mode renders: any CLI output format (`FILE_MODE_FORMATS`). */
export type Format =
    | 'svg'
    | 'png'
    | 'pdf'
    | 'html'
    | 'mermaid'
    | 'xlsx'
    | 'pptx'
    | 'msproj'
    | 'json'
    | 'nowline';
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

function quoteList(names: readonly string[]): string {
    return names.map((name) => `"${name}"`).join(', ');
}

/**
 * The format to render (specs/action-formats.md F1, F2): the `format` input,
 * else in file mode the output path's extension as the CLI maps it, else
 * `svg`. Names are canonical (`msproj`, not `ms-project`). Markdown mode
 * embeds each block as an image, so it takes only `MARKDOWN_FORMATS`.
 */
function readFormat(mode: Mode, output: string | undefined): Format {
    const raw = core.getInput('format');
    if (mode === 'markdown') {
        const format = raw || 'svg';
        if (!MARKDOWN_FORMATS.includes(format)) {
            const known = FILE_MODE_FORMATS.includes(format);
            throw new Error(
                `markdown mode embeds each block as an image, so format must be "svg" or "png" (got "${format}").` +
                    (known ? ` Render ${format} from a .nowline file in file mode.` : ''),
            );
        }
        return format as Format;
    }
    if (raw !== '') {
        if (!FILE_MODE_FORMATS.includes(raw)) {
            throw new Error(`format must be one of ${quoteList(FILE_MODE_FORMATS)} (got "${raw}")`);
        }
        return raw as Format;
    }
    const ext = output ? path.extname(output).toLowerCase() : '';
    // The CLI refuses to guess here (MS Project XML or some other XML); the
    // action always passes `-f`, so it has to refuse itself or write SVG bytes
    // into a `.xml` file.
    if (ext === '.xml') {
        throw new Error(
            'cannot infer the format from the .xml extension; set format: msproj for MS Project XML output.',
        );
    }
    return (Object.hasOwn(EXTENSION_FORMATS, ext) ? EXTENSION_FORMATS[ext] : 'svg') as Format;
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

/** Each window input names itself in a sentence, as `from` and not `--from`. */
const WINDOW_SOURCES = {
    from: { kind: 'input', name: 'from' },
    until: { kind: 'input', name: 'until' },
    split: { kind: 'input', name: 'split' },
    pageBreak: { kind: 'input', name: 'page-break' },
    pages: { kind: 'input', name: 'pages' },
} as const;

const PAGE_INPUT_FORMATS: Readonly<Record<string, string>> = {
    'page-size': 'pdf and pptx',
    orientation: 'pdf',
    margin: 'pdf and pptx',
    pages: 'pdf',
    'min-text-size': 'pdf and pptx',
};

/**
 * The page inputs against the resolved format, with the CLI's exit-2 cases
 * (`misplacedPageFlag` in the CLI): a page input with a format that doesn't
 * page, `orientation` or `pages` with pptx, and then each value in the
 * grammar of the format's own page options (`pageOptionSpecs`, the parsers the
 * CLI uses). `start` is left to the CLI, as `width` is.
 */
export function checkPageInputs(format: Format, flags: FlagValues): void {
    const given = (input: string): boolean => {
        const value = flags[input];
        return typeof value === 'string' && value !== '';
    };
    // `from` and `until` draw, and `split` cuts pages: a date with a format that
    // takes none is an error, as in the CLI, and the format lists are config's.
    // `-` clears a bound, so it is not one. The dates themselves, and how they
    // sit beside each other, are the CLI's.
    for (const option of ['from', 'until', 'split'] as const) {
        if (!given(option) || flags[option] === '-') continue;
        const violation = checkWindowFormat(option, format);
        if (violation) throw new Error(describeWindowViolation(violation, WINDOW_SOURCES));
    }
    // `page-break` starts pages at lanes, so it takes the paged formats, as `split`
    // does; `-` clears it. Which ids the roadmap has is the kernel's check.
    if (given('page-break') && flags['page-break'] !== '-') {
        const violation = checkWindowFormat('pageBreak', format);
        if (violation) throw new Error(describeWindowViolation(violation, WINDOW_SOURCES));
    }
    // `background: none` is for the formats that can leave it out; the rule and
    // its wording are config's. A bad value is the CLI's to report, and the
    // config file's key is not read for the other formats.
    if (given('background')) {
        const verdict = BACKGROUND_SPEC.parse(flags.background);
        const violation = verdict.ok ? checkBackgroundFormat(verdict.value, format) : undefined;
        if (violation) {
            throw new Error(
                describeBackgroundViolation(violation, { kind: 'input', name: 'background' }),
            );
        }
    }
    if (format === 'pptx' && given('orientation')) {
        throw new Error(
            "orientation applies to pdf only; a PowerPoint slide's shape comes from page-size.",
        );
    }
    if (format === 'pptx' && given('pages')) {
        throw new Error(
            'pages applies to pdf only; PowerPoint export always splits when the text would fall below the floor (min-text-size, default 8 pt).',
        );
    }
    if (!isPageFormat(format)) {
        for (const [input, formats] of Object.entries(PAGE_INPUT_FORMATS)) {
            if (given(input))
                throw new Error(`${input} applies to ${formats} output, not ${format}.`);
        }
        return;
    }
    const specs = pageOptionSpecs(format as PageFormat);
    const checks: [string, OptionSpec<unknown> | undefined][] = [
        ['page-size', specs.pageSize],
        ['orientation', specs.orientation],
        ['margin', specs.margin],
        ['pages', specs.pages],
        ['min-text-size', minTextSizeSpec(format as PageFormat)],
    ];
    for (const [input, spec] of checks) {
        const raw = flags[input];
        if (!spec || typeof raw !== 'string' || raw === '') continue;
        const verdict = spec.parse(raw);
        if (!verdict.ok) throw new Error(pageValueError(input, raw, verdict));
    }
    // The CLI also rejects a floor on a PDF that stays one page. The action sees
    // only the `pages` input, so a floor beside `pages: 1` fails here; with `pages`
    // empty the config file's `pdf: pages` may still make it `auto`, and the CLI decides.
    if (format === 'pdf' && given('min-text-size') && given('pages')) {
        const pages = specs.pages?.parse(flags.pages);
        if (pages?.ok && pages.value !== 'auto') {
            throw new Error('min-text-size applies to pdf with pages: auto, and to pptx.');
        }
    }
    // Likewise a page break needs a PDF that pages: `pages: 1` fails here, and with
    // `pages` empty the config file's `pdf: pages` may still make it `auto`.
    if (format === 'pdf' && given('page-break') && flags['page-break'] !== '-' && given('pages')) {
        const ids = PAGE_BREAK_SPEC.parse(flags['page-break']);
        const pages = specs.pages?.parse(flags.pages);
        const violation =
            ids.ok && pages?.ok
                ? checkPageBreakPages(ids.value ?? undefined, pages.value, false)
                : undefined;
        if (violation) throw new Error(describeWindowViolation(violation, WINDOW_SOURCES));
    }
}

/** A rejected page value in the CLI's wording (`formatOptionError`), naming the input. */
function pageValueError(
    input: string,
    raw: string,
    verdict: { detail: string; expected?: readonly string[] },
): string {
    const lead = `invalid ${input} "${raw}"`;
    const { detail, expected } = verdict;
    const choices = expected && expected.length > 0 ? choiceList(expected) : undefined;
    if (input === 'page-size' && choices) return `${lead} ${detail}. Expected ${choices}.`;
    if (choices) return `${lead}. Expected ${choices}.`;
    // The page size and margin parsers carry their own message after a colon.
    if (input === 'page-size' || input === 'margin') return `${lead}: ${detail}`;
    return `${lead}. ${detail.charAt(0).toUpperCase()}${detail.slice(1)}.`;
}

// `a`, `a or b`, `a, b, or c`.
function choiceList(names: readonly string[]): string {
    if (names.length <= 2) return names.join(' or ');
    return `${names.slice(0, -1).join(', ')}, or ${names[names.length - 1]}`;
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

/**
 * Markdown mode reads no includes: a block is one self-contained source, as in
 * the embed, so the CLI gets `--no-includes` (which `include-root` cannot be
 * combined with). Refuse the input instead of ignoring it.
 */
export function checkMarkdownInputs(inputs: Pick<ActionInputs, 'mode' | 'flags'>): void {
    if (inputs.mode !== 'markdown') return;
    const root = inputs.flags['include-root'];
    if (typeof root === 'string' && root !== '') {
        throw new Error(
            'include-root does not apply in markdown mode: a nowline block is a single file and reads no includes. Remove include-root, or render the .nowline file in file mode.',
        );
    }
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

    const format = readFormat(mode, output);
    const flags = readFlagInputs(process.cwd());
    checkPageInputs(format, flags);

    const inputs: ActionInputs = {
        mode,
        input,
        output,
        files,
        outputDir,
        format,
        theme: readTheme(),
        nonWorking: readNonWorking(),
        now: readNow(),
        flags,
        extraArgs: splitArgs(core.getInput('args')),
        cliVersion,
    };
    checkMarkdownInputs(inputs);
    return inputs;
}
