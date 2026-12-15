// How the CLI finds and checks its config file (specs/paged-export.md D2,
// D11). The lookup lives in `@nowline/config` so the VS Code extension, MCP
// and the GitHub Action read the same files the same way; this module adds
// the CLI's error wording and its `-v` lines.

import * as path from 'node:path';
import {
    ConfigFileError,
    checkConfigKeys,
    findConfig,
    findLegacyRc,
    legacyRcMessage,
    type NowlineRc,
} from '@nowline/config';
import { CliError, ExitCode } from './exit-codes.js';
import type { Log } from './log.js';

export { type NowlineRc, parseConfig } from '@nowline/config';

export interface CliConfig {
    config: NowlineRc;
    /** The file used; undefined when none was found. */
    path?: string;
    /** What a relative path in the file resolves against; undefined without a file. */
    root?: string;
    /** Files found later in the lookup and not used. */
    shadowed: string[];
}

export interface LoadCliConfigOptions {
    /** `--config <file>`, relative to `cwd`. */
    explicit?: string;
    /** Whose `.config/` is searched. */
    cwd: string;
    /** Where the old `.nowlinerc` walk started: the input's directory, or `cwd` for stdin. */
    legacyStartDir?: string;
    /** `-v` lines and the both-names warning. */
    log?: Log;
    /** Skip the `.nowlinerc` check (`--print-config`, `--init-config`: the migration tools). */
    skipLegacyCheck?: boolean;
    /** Test seams. */
    env?: Readonly<Record<string, string | undefined>>;
    homedir?: string;
}

/**
 * Find the config, or throw a usage error (exit 2): a `.nowlinerc` that
 * would have applied, a missing `--config` file, a `.yml`, an unparseable
 * file, or a removed or misplaced key (one line per problem). No file is not
 * an error. Under `-v` it prints `nowline: config=<path>` (or `=none`) and
 * `nowline: config-shadowed=<path>` for each file found and not used.
 */
export async function loadCliConfig(options: LoadCliConfigOptions): Promise<CliConfig> {
    const { log } = options;
    if (!options.skipLegacyCheck) {
        const legacy = await findLegacyRc({
            startDir: options.legacyStartDir ?? options.cwd,
            homedir: options.homedir,
        });
        if (legacy) throw new CliError(ExitCode.InputError, `nowline: ${legacyRcMessage(legacy)}`);
    }

    let found: Awaited<ReturnType<typeof findConfig>>;
    try {
        found = await findConfig({
            cwd: options.cwd,
            explicit: options.explicit,
            env: options.env,
            homedir: options.homedir,
        });
    } catch (err) {
        if (err instanceof ConfigFileError) {
            throw new CliError(ExitCode.InputError, `nowline: ${err.message}`);
        }
        throw err;
    }

    for (const warning of found.warnings) log?.notice(`warning: ${warning}`);
    log?.verbose(`nowline: config=${found.path ?? 'none'}`);
    for (const shadowed of found.shadowed) log?.verbose(`nowline: config-shadowed=${shadowed}`);

    const problems = checkConfigKeys(found.config);
    if (problems.length > 0) {
        throw new CliError(
            ExitCode.InputError,
            problems.map((problem) => `nowline: ${found.path}: ${problem}`).join('\n'),
        );
    }
    return { config: found.config, path: found.path, root: found.root, shadowed: found.shadowed };
}

/** The directory the old `.nowlinerc` walk started from for an input argument. */
export function legacyStartDir(inputArg: string, cwd: string): string {
    return inputArg === '-' ? cwd : path.dirname(path.resolve(cwd, inputArg));
}
