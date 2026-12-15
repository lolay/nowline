// Where the config file is (specs/paged-export.md D2). First found wins, with
// no merging and no directory walk:
//
//   1. an explicit file (`--config <file>`);
//   2. in the working directory: `.config/nowline/config.yaml`, then
//      `.config/nowline.yaml`;
//   3. in the user directory: `$XDG_CONFIG_HOME/nowline/config.yaml`, then
//      `$XDG_CONFIG_HOME/nowline.yaml` (`~/.config` by default; on Windows
//      `%APPDATA%\nowline\config.yaml`, then `%APPDATA%\nowline.yaml`).
//
// A `.yml` at a searched name is an error naming the `.yaml` path. The old
// `.nowlinerc` is no longer read: `findLegacyRc` finds one so a surface can
// fail instead of silently ignoring a file the user believes applies.
//
// Everything that touches the machine (file reads, the environment, the
// home directory, the platform) is injectable, so the Windows and XDG rules
// are tested on any OS.

import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { type NowlineRc, parseConfig } from './load-config.js';

/** A config file problem a surface reports as a usage error, without a lead. */
export class ConfigFileError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'ConfigFileError';
    }
}

export interface FindConfigOptions {
    /** The directory whose `.config/` is searched: the CLI's cwd, VS Code's workspace folder, MCP's root. */
    cwd: string;
    /** `--config <file>`: read this file only. Relative to `cwd`. */
    explicit?: string;
    /** Search `<cwd>/.config/`. Default true; false reads the user file only (VS Code with no workspace folder). */
    project?: boolean;
    /** Search the user directory when the project has no file. Default true. */
    userDir?: boolean;
    env?: Readonly<Record<string, string | undefined>>;
    homedir?: string;
    platform?: NodeJS.Platform;
    readFile?: (absPath: string) => Promise<string>;
    fileExists?: (absPath: string) => Promise<boolean>;
}

export interface FoundConfig {
    config: NowlineRc;
    /** Absolute path of the file used; undefined when none was found. */
    path?: string;
    /**
     * What a relative path in the file resolves against: the directory that
     * holds the file's `.config` directory, else the file's own directory.
     * Undefined when no file was found.
     */
    root?: string;
    /** Files found later in the lookup and not used, in lookup order. */
    shadowed: string[];
    /** Warnings to print unless quiet, without a lead. */
    warnings: string[];
}

/** The two names searched in each `.config`-style directory, in order. */
export const CONFIG_FILE_NAMES = [path.join('nowline', 'config.yaml'), 'nowline.yaml'] as const;

/** The project directory searched under the working directory. */
export const PROJECT_CONFIG_DIR = '.config';

/**
 * The user config directory: `%APPDATA%` on Windows, else `$XDG_CONFIG_HOME`
 * (when absolute, as the XDG spec requires), else `~/.config`.
 */
export function userConfigDir(
    options: Pick<FindConfigOptions, 'env' | 'homedir' | 'platform'> = {},
): string {
    const env = options.env ?? process.env;
    const home = options.homedir ?? os.homedir();
    const platform = options.platform ?? process.platform;
    const join = platform === 'win32' ? path.win32.join : path.join;
    if (platform === 'win32') {
        return env.APPDATA || join(home, 'AppData', 'Roaming');
    }
    const xdg = env.XDG_CONFIG_HOME;
    if (xdg && path.isAbsolute(xdg)) return xdg;
    return join(home, '.config');
}

/** The user config file `--init-config` writes by default: `<user dir>/nowline/config.yaml`. */
export function userConfigFile(
    options: Pick<FindConfigOptions, 'env' | 'homedir' | 'platform'> = {},
): string {
    const platform = options.platform ?? process.platform;
    const join = platform === 'win32' ? path.win32.join : path.join;
    return join(userConfigDir(options), 'nowline', 'config.yaml');
}

/**
 * Find and parse the config file. Throws {@link ConfigFileError} for a
 * missing `--config` file, a `.yml` at a searched name, or a file that can't
 * be parsed. No file is not an error: the config is empty.
 */
export async function findConfig(options: FindConfigOptions): Promise<FoundConfig> {
    const readFile = options.readFile ?? ((p) => fs.readFile(p, 'utf-8'));
    const fileExists = options.fileExists ?? defaultFileExists;

    if (options.explicit !== undefined) {
        const abs = path.resolve(options.cwd, options.explicit);
        if (!(await fileExists(abs))) {
            throw new ConfigFileError(`--config ${options.explicit}: no such file.`);
        }
        return {
            config: await parse(abs, readFile),
            path: abs,
            root: configRoot(abs),
            shadowed: [],
            warnings: [],
        };
    }

    const projectDir = path.join(path.resolve(options.cwd), PROJECT_CONFIG_DIR);
    const userDir = options.userDir === false ? undefined : userConfigDir(options);
    const warnings: string[] = [];

    let found = options.project === false ? [] : await filesIn(projectDir, fileExists, true);
    // The user directory is read only when the project has no file; one it
    // holds anyway shows as shadowed under -v.
    const userFiles = userDir ? await filesIn(userDir, fileExists, found.length === 0) : [];
    if (found.length === 0) found = userFiles;
    else found = [...found, ...userFiles];

    const [used, ...shadowed] = found;
    if (used === undefined) return { config: {}, shadowed: [], warnings };
    const sibling = shadowed[0];
    if (sibling !== undefined && sameSearchDir(used, sibling)) {
        warnings.push(`${sibling} is ignored; using ${used}.`);
    }
    return {
        config: await parse(used, readFile),
        path: used,
        root: configRoot(used),
        shadowed,
        warnings,
    };
}

/**
 * The config files under one search directory, in name order. With
 * `checkYml`, a `.yml` at a searched name is an error naming the `.yaml`.
 */
async function filesIn(
    dir: string,
    fileExists: (p: string) => Promise<boolean>,
    checkYml: boolean,
): Promise<string[]> {
    const files: string[] = [];
    for (const name of CONFIG_FILE_NAMES) {
        const candidate = path.join(dir, name);
        if (checkYml) {
            const yml = candidate.replace(/\.yaml$/, '.yml');
            if (await fileExists(yml)) {
                throw new ConfigFileError(`${yml}: rename it to ${candidate}; only .yaml is read.`);
            }
        }
        if (await fileExists(candidate)) files.push(candidate);
    }
    return files;
}

/** Whether two found files came from the same search directory. */
function sameSearchDir(a: string, b: string): boolean {
    const dirOf = (file: string) =>
        path.basename(path.dirname(file)) === 'nowline' && path.basename(file) === 'config.yaml'
            ? path.dirname(path.dirname(file))
            : path.dirname(file);
    return dirOf(a) === dirOf(b);
}

/**
 * The directory a relative path in `file` resolves against: the one holding
 * the file's `.config` directory (`<repo>/.config/nowline.yaml` and
 * `<repo>/.config/nowline/config.yaml` both give `<repo>`), else the file's
 * own directory.
 */
export function configRoot(file: string): string {
    let dir = path.dirname(file);
    for (let i = 0; i < 2; i++) {
        if (path.basename(dir) === PROJECT_CONFIG_DIR) return path.dirname(dir);
        dir = path.dirname(dir);
    }
    return path.dirname(file);
}

export interface FindLegacyRcOptions {
    /** Where the old walk started: the input file's directory, or the cwd for stdin. */
    startDir: string;
    homedir?: string;
    fileExists?: (absPath: string) => Promise<boolean>;
}

/**
 * The first `.nowlinerc` the old lookup would have read (walking up from
 * `startDir` to the filesystem root), else `~/.nowlinerc`; undefined when
 * there is none. Nowline no longer reads it, so a surface fails on it rather
 * than render with settings the user believes apply.
 */
export async function findLegacyRc(options: FindLegacyRcOptions): Promise<string | undefined> {
    const fileExists = options.fileExists ?? defaultFileExists;
    let dir = path.resolve(options.startDir);
    while (true) {
        const candidate = path.join(dir, '.nowlinerc');
        if (await fileExists(candidate)) return candidate;
        const parent = path.dirname(dir);
        if (parent === dir) break;
        dir = parent;
    }
    const home = path.join(options.homedir ?? os.homedir(), '.nowlinerc');
    return (await fileExists(home)) ? home : undefined;
}

/** The message for a found `.nowlinerc`, without a lead. */
export function legacyRcMessage(file: string): string {
    return `${file} is no longer read. Move its settings to .config/nowline.yaml with kebab-case keys (nowline --print-config shows them all), then delete it.`;
}

async function parse(file: string, readFile: (p: string) => Promise<string>): Promise<NowlineRc> {
    let contents: string;
    try {
        contents = await readFile(file);
    } catch (err) {
        throw new ConfigFileError(
            `cannot read ${file}: ${err instanceof Error ? err.message : String(err)}`,
        );
    }
    try {
        return parseConfig(contents, file);
    } catch (err) {
        throw new ConfigFileError(err instanceof Error ? err.message : String(err));
    }
}

async function defaultFileExists(absPath: string): Promise<boolean> {
    try {
        return (await fs.stat(absPath)).isFile();
    } catch {
        return false;
    }
}
