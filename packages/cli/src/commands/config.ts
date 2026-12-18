// `nowline --print-config [effective]` and `nowline --init-config [<path>]`
// (specs/paged-export.md D3). Both write the file `@nowline/config`'s one
// generator renders from the key docs table.

import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import {
    CONFIG_KEY_DOCS,
    DEFAULT_SHARE_URL,
    type EffectiveValue,
    isPageFormat,
    type NowlineRc,
    PAGE_FORMATS,
    type PageFormat,
    pageOptionSpecs,
    parseShareUrl,
    readConfigKey,
    renderDefaultConfig,
    renderEffectiveConfig,
    SHARE_URL_ENV,
    shareUrlFromEnv,
    userConfigFile,
    type ValueSource,
} from '@nowline/config';
import { MinTextSizeParseError, PAGE_FLOOR_PT, parseMinTextSize } from '@nowline/export-core';
import type { ParsedArgs } from '../cli/args.js';
import { resolveCliOptions } from '../cli/options.js';
import { resolveLocaleOverride } from '../i18n/locale.js';
import { loadCliConfig } from '../io/config.js';
import { CliError, ExitCode } from '../io/exit-codes.js';
import { createLog } from '../io/log.js';
import { writeAndFlush } from '../io/stdio.js';
import { fullVersionString } from '../version.js';

export interface ConfigHandlerOptions {
    args: ParsedArgs;
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    /** Test seam for the user directory. */
    homedir?: string;
    /** Test seam: where text goes instead of stdout. */
    write?: (text: string) => Promise<void>;
}

export async function configHandler(options: ConfigHandlerOptions): Promise<void> {
    const { args } = options;
    const cwd = options.cwd ?? process.cwd();
    const env = options.env ?? process.env;
    const write = options.write ?? ((text: string) => writeAndFlush(process.stdout, text));

    if (args.mode === 'init-config') {
        const target = args.positional
            ? path.resolve(cwd, args.positional)
            : userConfigFile({ env, homedir: options.homedir });
        await writeNewFile(target, renderDefaultConfig(fullVersionString()));
        await write(`wrote ${target}\n`);
        return;
    }

    if (args.positional === undefined) {
        await write(renderDefaultConfig(fullVersionString()));
        return;
    }
    if (args.positional !== 'effective') {
        throw new CliError(
            ExitCode.InputError,
            `nowline: --print-config takes no argument, or "effective" (got "${args.positional}").`,
        );
    }
    await write(await effectiveConfig(args, cwd, env, options.homedir));
}

/**
 * Throw the bad share URL that wins: `--share-url`, else `NOWLINE_SHARE_URL`, else the config
 * file's, so a lower source's bad value stays unreported while a higher one outranks it.
 */
function checkShareUrl(
    flag: string | undefined,
    fromEnv: string | undefined,
    fromFile: unknown,
): void {
    const [raw, name] =
        flag !== undefined
            ? [flag, '--share-url']
            : fromEnv !== undefined
              ? [fromEnv, SHARE_URL_ENV]
              : [fromFile ?? undefined, 'config share-url'];
    const parsed = parseShareUrl(raw);
    if (!parsed.ok) {
        throw new CliError(ExitCode.InputError, `nowline: ${name} ${parsed.detail}.`);
    }
}

/** Write a file that must not exist yet, creating its directory. */
async function writeNewFile(target: string, text: string): Promise<void> {
    try {
        await fs.mkdir(path.dirname(target), { recursive: true });
        await fs.writeFile(target, text, { encoding: 'utf-8', flag: 'wx' });
    } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'EEXIST') {
            throw new CliError(
                ExitCode.OutputError,
                `nowline: ${target} already exists; not overwriting it.`,
            );
        }
        throw new CliError(
            ExitCode.OutputError,
            `nowline: cannot write ${target}: ${err instanceof Error ? err.message : String(err)}`,
        );
    }
}

/** The built-in default of each key that has a value (others fit the content, follow the input, ...). */
const DEFAULT_VALUES: Readonly<Record<string, unknown>> = {
    format: 'svg',
    theme: 'light',
    background: 'theme',
    headless: false,
    'use-system-fonts': false,
    'pdf.page-size': 'letter',
    'pdf.orientation': 'auto',
    'pdf.margin': '0.5in',
    'pdf.pages': 1,
    'pdf.min-text-size': PAGE_FLOOR_PT.pdf,
    'pptx.page-size': 'widescreen',
    'pptx.margin': 'blank',
    'pptx.min-text-size': PAGE_FLOOR_PT.pptx,
    'share-url': DEFAULT_SHARE_URL,
};

/**
 * The resolved values for this command line, each with its source. It runs
 * the checks a render runs (a `.nowlinerc`, removed keys, bad values), so it
 * doubles as a check of the setup.
 */
async function effectiveConfig(
    args: ParsedArgs,
    cwd: string,
    env: NodeJS.ProcessEnv,
    homedir: string | undefined,
): Promise<string> {
    const log = createLog(args.logLevel);
    const found = await loadCliConfig({ explicit: args.config, cwd, log, env, homedir });
    const { config } = found;

    // Report bad values as a render would: the shared ones, then each paged
    // format's block. The page flags apply to the format -f names; with none,
    // to each format whose grammar takes them (`--page-size letter` is PDF's,
    // `--page-size 16:9` PowerPoint's).
    const context = { configRoot: found.root, cwd };
    resolveCliOptions(args, config, context).assertValid();
    const pinned = args.format && isPageFormat(args.format) ? args.format : undefined;
    const pageArgs = {
        pdf:
            pinned === 'pptx'
                ? withoutPageFlags(args)
                : pinned
                  ? args
                  : pageFlagsFor(args, 'pdf', pdfSplits(args, config, context)),
        pptx:
            pinned === 'pdf' ? withoutPageFlags(args) : pinned ? args : pageFlagsFor(args, 'pptx'),
    };
    for (const format of pinned ? [pinned] : PAGE_FORMATS) {
        // The background rule is held against the format -f names, below.
        const pageFormatArgs = { ...pageArgs[format], background: undefined };
        resolveCliOptions(pageFormatArgs, config, context).assertExportSettingsValid(format);
    }
    resolveCliOptions(args, config, context).assertBackgroundValid(args.format);

    const flags: Record<string, [string, unknown]> = {
        format: ['--format', args.format],
        theme: ['--theme', args.theme || undefined],
        width: ['--width', args.width],
        from: ['--from', args.from],
        until: ['--until', args.until],
        split: ['--split', args.split],
        'page-break': ['--page-break', args.pageBreak],
        locale: ['--locale', args.locale],
        background: ['--background', args.background],
        'asset-root': ['--asset-root', args.assetRoot],
        'share-url': ['--share-url', args.shareUrl],
        'font-sans': ['--font-sans', args.fontSans],
        'font-mono': ['--font-mono', args.fontMono],
        headless: ['--headless', args.headless || undefined],
        'use-system-fonts': ['--use-system-fonts', args.useSystemFonts || undefined],
        'pdf.page-size': ['--page-size', pageArgs.pdf.pageSize],
        'pdf.orientation': ['--orientation', pageArgs.pdf.orientation],
        'pdf.margin': ['--margin', pageArgs.pdf.margin],
        'pdf.pages': ['--pages', pageArgs.pdf.pages],
        'pdf.min-text-size': ['--min-text-size', points(pageArgs.pdf.minTextSize)],
        'pptx.page-size': ['--page-size', pageArgs.pptx.pageSize],
        'pptx.margin': ['--margin', pageArgs.pptx.margin],
        'pptx.min-text-size': ['--min-text-size', points(pageArgs.pptx.minTextSize)],
    };
    const envVars: Record<string, string | undefined> = {
        'share-url': shareUrlFromEnv(env) !== undefined ? SHARE_URL_ENV : undefined,
        'font-sans': env.NOWLINE_FONT_SANS ? 'NOWLINE_FONT_SANS' : undefined,
        'font-mono': env.NOWLINE_FONT_MONO ? 'NOWLINE_FONT_MONO' : undefined,
        headless:
            env.NOWLINE_HEADLESS === '1' || env.NOWLINE_HEADLESS === 'true'
                ? 'NOWLINE_HEADLESS'
                : undefined,
    };

    // The share URL is read by `--mcp`, not a render, but `effective` doubles as a check of the
    // setup, so the value that would win is checked here as the server checks it.
    checkShareUrl(args.shareUrl, shareUrlFromEnv(env), readConfigKey(config, 'share-url'));

    const values: Record<string, EffectiveValue> = {};
    for (const { key } of CONFIG_KEY_DOCS) {
        const [flagName, flagValue] = flags[key] ?? ['', undefined];
        const fromFile = readConfigKey(config, key);
        let entry: EffectiveValue;
        if (
            (key === 'from' || key === 'until' || key === 'split' || key === 'page-break') &&
            flagValue === '-'
        ) {
            // `--from -`, `--until -`, `--split -` and `--page-break -` clear the config value.
            entry = { value: undefined, source: { kind: 'flag', name: flagName } };
        } else if (flagValue !== undefined && flagValue !== '') {
            entry = { value: flagValue, source: { kind: 'flag', name: flagName } };
        } else if (key === 'locale') {
            entry = localeEntry(args, env, fromFile);
        } else if (envVars[key] !== undefined) {
            const name = envVars[key] as string;
            entry = { value: key === 'headless' ? true : env[name], source: { kind: 'env', name } };
        } else if (fromFile !== undefined && fromFile !== null && fromFile !== '') {
            // YAML reads an unquoted date as a Date: print it as written.
            const value = Array.isArray(fromFile) ? fromFile.map(asWritten) : asWritten(fromFile);
            entry = { value, source: { kind: 'file' } };
        } else {
            entry = { value: DEFAULT_VALUES[key], source: { kind: 'default' } };
        }
        values[key] = entry;
    }
    return renderEffectiveConfig({
        version: fullVersionString(),
        path: found.path,
        shadowed: found.shadowed,
        values,
    });
}

/** A config value as written: a date YAML read as a Date is its `YYYY-MM-DD`. */
function asWritten(value: unknown): unknown {
    return value instanceof Date ? value.toISOString().slice(0, 10) : value;
}

/** A `--min-text-size` flag as the number of points a config file writes (`7.5pt` is 7.5). */
function points(raw: string | undefined): number | string | undefined {
    if (raw === undefined || raw === '') return raw;
    try {
        return parseMinTextSize(raw);
    } catch (err) {
        if (err instanceof MinTextSizeParseError) return raw;
        throw err;
    }
}

/** `args` with no page flags: the ones a format other than -f's never reads. */
function withoutPageFlags(args: ParsedArgs): ParsedArgs {
    return {
        ...args,
        pageSize: undefined,
        orientation: undefined,
        margin: undefined,
        pages: undefined,
        minTextSize: undefined,
    };
}

/**
 * `args` with the page flags `format` reads when no -f names a paged format:
 * `--orientation` and `--pages` for PDF only, `--min-text-size` for PDF only when it
 * splits, and `--page-size` or `--margin` unless the
 * value is the other format's alone (a value neither takes stays, so its
 * error is reported).
 */
function pageFlagsFor(args: ParsedArgs, format: PageFormat, splits = true): ParsedArgs {
    const other: PageFormat = format === 'pdf' ? 'pptx' : 'pdf';
    const takes = (target: PageFormat, key: 'pageSize' | 'margin', value: string) =>
        pageOptionSpecs(target)[key].parse(value).ok;
    const keep = (key: 'pageSize' | 'margin'): string | undefined => {
        const value = args[key];
        if (value === undefined || value === '') return value;
        return takes(format, key, value) || !takes(other, key, value) ? value : undefined;
    };
    return {
        ...args,
        pageSize: keep('pageSize'),
        margin: keep('margin'),
        orientation: format === 'pdf' ? args.orientation : undefined,
        pages: format === 'pdf' ? args.pages : undefined,
        // A floor given on the command line is an error for a PDF that stays
        // one page, and with no -f the PDF block is only a candidate.
        minTextSize: format === 'pdf' && !splits ? undefined : args.minTextSize,
        // Likewise a page break: only a PDF that pages can take one.
        pageBreak: format === 'pdf' && !splits ? undefined : args.pageBreak,
    };
}

/** Whether PDF would split for these flags and config: `--pages` or `pdf: pages` is `auto`. */
function pdfSplits(
    args: ParsedArgs,
    config: NowlineRc | null,
    context: { configRoot?: string; cwd?: string },
): boolean {
    return resolveCliOptions(args, config, context).page('pdf').pages === 'auto';
}

/** The locale's value and source: the flag, then LC_ALL / LC_MESSAGES / LANG, then the file. */
function localeEntry(args: ParsedArgs, env: NodeJS.ProcessEnv, fromFile: unknown): EffectiveValue {
    const resolved = resolveLocaleOverride({
        flag: args.locale,
        env,
        rc: typeof fromFile === 'string' ? fromFile : undefined,
    });
    const source: ValueSource =
        resolved.source === 'env' && resolved.envVar
            ? { kind: 'env', name: resolved.envVar }
            : resolved.source === 'rc'
              ? { kind: 'file' }
              : resolved.source === 'flag'
                ? { kind: 'flag', name: '--locale' }
                : { kind: 'default' };
    return { value: resolved.tag, source };
}
