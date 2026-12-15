// `nowline --print-config [effective]` and `nowline --init-config [<path>]`
// (specs/paged-export.md D3). Both write the file `@nowline/config`'s one
// generator renders from the key docs table.

import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import {
    CONFIG_KEY_DOCS,
    type EffectiveValue,
    isPageFormat,
    readConfigKey,
    renderDefaultConfig,
    renderEffectiveConfig,
    userConfigFile,
    type ValueSource,
} from '@nowline/config';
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
    headless: false,
    'use-system-fonts': false,
    'pdf.page-size': 'letter',
    'pdf.orientation': 'auto',
    'pdf.margin': '0.5in',
    'pptx.page-size': '13.333x7.5in',
    'pptx.margin': '0.5in',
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
    // format's block (the flags apply to the one -f names, else to both).
    const cliOptions = resolveCliOptions(args, config, { configRoot: found.root, cwd });
    cliOptions.assertValid();
    const formats = args.format && isPageFormat(args.format) ? [args.format] : ['pdf', 'pptx'];
    for (const format of formats) {
        if (format === 'pptx' && args.orientation && formats.length === 2) continue;
        cliOptions.assertExportSettingsValid(format);
    }

    const pageFlagApplies = (key: string) =>
        args.format === undefined ||
        !isPageFormat(args.format) ||
        key.startsWith(`${args.format}.`);
    const flags: Record<string, [string, unknown]> = {
        format: ['--format', args.format],
        theme: ['--theme', args.theme || undefined],
        width: ['--width', args.width],
        locale: ['--locale', args.locale],
        'asset-root': ['--asset-root', args.assetRoot],
        'font-sans': ['--font-sans', args.fontSans],
        'font-mono': ['--font-mono', args.fontMono],
        headless: ['--headless', args.headless || undefined],
        'use-system-fonts': ['--use-system-fonts', args.useSystemFonts || undefined],
        'pdf.page-size': ['--page-size', pageFlagApplies('pdf.') ? args.pageSize : undefined],
        'pdf.orientation': [
            '--orientation',
            pageFlagApplies('pdf.') ? args.orientation : undefined,
        ],
        'pdf.margin': ['--margin', pageFlagApplies('pdf.') ? args.margin : undefined],
        'pptx.page-size': ['--page-size', pageFlagApplies('pptx.') ? args.pageSize : undefined],
        'pptx.margin': ['--margin', pageFlagApplies('pptx.') ? args.margin : undefined],
    };
    const envVars: Record<string, string | undefined> = {
        'font-sans': env.NOWLINE_FONT_SANS ? 'NOWLINE_FONT_SANS' : undefined,
        'font-mono': env.NOWLINE_FONT_MONO ? 'NOWLINE_FONT_MONO' : undefined,
        headless:
            env.NOWLINE_HEADLESS === '1' || env.NOWLINE_HEADLESS === 'true'
                ? 'NOWLINE_HEADLESS'
                : undefined,
    };

    const values: Record<string, EffectiveValue> = {};
    for (const { key } of CONFIG_KEY_DOCS) {
        const [flagName, flagValue] = flags[key] ?? ['', undefined];
        const fromFile = readConfigKey(config, key);
        let entry: EffectiveValue;
        if (flagValue !== undefined && flagValue !== '') {
            entry = { value: flagValue, source: { kind: 'flag', name: flagName } };
        } else if (key === 'locale') {
            entry = localeEntry(args, env, fromFile);
        } else if (envVars[key] !== undefined) {
            const name = envVars[key] as string;
            entry = { value: key === 'headless' ? true : env[name], source: { kind: 'env', name } };
        } else if (fromFile !== undefined && fromFile !== null && fromFile !== '') {
            entry = { value: fromFile, source: { kind: 'file' } };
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
