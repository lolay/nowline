// Where the extension's config file comes from (specs/paged-export.md D2, D9),
// kept free of `vscode` so it is unit-tested in plain Node:
//
//   - in the workspace folder that holds the roadmap: `.config/nowline/config.yaml`,
//     then `.config/nowline.yaml`;
//   - then the user config directory (`$XDG_CONFIG_HOME` or `~/.config`;
//     `%APPDATA%` on Windows) with the same two names;
//   - a roadmap outside every workspace folder reads the user file only.
//
// First found wins, as for the CLI. A problem the CLI stops on (a `.nowlinerc`
// the old walk would have read, a `.yml` at a searched name, a file that
// doesn't parse, a removed or misplaced key) becomes a notice with the CLI's
// text, and the config falls back to empty, so settings and defaults apply.

import * as path from 'node:path';
import {
    CONFIG_FILE_NAMES,
    ConfigFileError,
    checkConfigKeys,
    type FindConfigOptions,
    findConfig,
    findLegacyRc,
    legacyRcMessage,
    type NowlineRc,
    PROJECT_CONFIG_DIR,
    userConfigDir,
} from '@nowline/config';

/** A config problem or warning, in the CLI's words without its `nowline: ` lead. */
export interface ConfigNotice {
    message: string;
    /** The file the notice is about, for the notification's Open action. */
    file?: string;
    /** For a settings notice instead: the scope whose settings file holds the key. */
    settingScope?: 'global' | 'workspace' | 'workspaceFolder';
}

export interface ConfigLookup {
    /** The config to apply: `{}` when none was found or a notice made it unusable. */
    config: NowlineRc;
    /** Absolute path of the file `config` came from. */
    configPath?: string;
    /**
     * What a relative path in the file (`asset-root`, a font path) resolves
     * against: the directory holding the file's `.config` directory, else
     * the file's own directory.
     */
    root?: string;
    /** Problems and warnings to show the user, each once per session. */
    notices: ConfigNotice[];
}

export interface LookUpConfigOptions {
    /** The roadmap's absolute path. The `.nowlinerc` check walks up from its directory. */
    sourcePath: string;
    /** The workspace folder holding the roadmap; undefined reads the user file only. */
    workspaceFolder?: string;
    /** Seams for tests: the environment, home directory and file probes `findConfig` takes. */
    env?: FindConfigOptions['env'];
    homedir?: string;
    platform?: NodeJS.Platform;
    fileExists?: (absPath: string) => Promise<boolean>;
    readFile?: (absPath: string) => Promise<string>;
}

/** Find, read and check the config file for one roadmap. Never throws a config problem. */
export async function lookUpConfig(options: LookUpConfigOptions): Promise<ConfigLookup> {
    const sourceDir = path.dirname(path.resolve(options.sourcePath));
    const legacy = await findLegacyRc({
        startDir: sourceDir,
        homedir: options.homedir,
        fileExists: options.fileExists,
    });
    if (legacy !== undefined) {
        return { config: {}, notices: [{ message: legacyRcMessage(legacy), file: legacy }] };
    }

    let found: Awaited<ReturnType<typeof findConfig>>;
    try {
        found = await findConfig({
            // No workspace folder: `project: false` skips `<cwd>/.config/`, so
            // the directory passed here is never searched.
            cwd: options.workspaceFolder ?? sourceDir,
            project: options.workspaceFolder !== undefined,
            env: options.env,
            homedir: options.homedir,
            platform: options.platform,
            fileExists: options.fileExists,
            readFile: options.readFile,
        });
    } catch (err) {
        if (!(err instanceof ConfigFileError)) throw err;
        return {
            config: {},
            notices: [{ message: err.message, file: fileNamedIn(err.message, options) }],
        };
    }

    const notices: ConfigNotice[] = found.warnings.map((message) => ({
        message,
        file: found.path,
    }));
    if (found.path === undefined) return { config: {}, notices };
    const problems = checkConfigKeys(found.config);
    if (problems.length > 0) {
        for (const problem of problems) {
            notices.push({ message: `${found.path}: ${problem}`, file: found.path });
        }
        return { config: {}, notices };
    }
    return { config: found.config, configPath: found.path, root: found.root, notices };
}

/**
 * The searched file a `ConfigFileError` names, so its notification can open
 * it: the candidate path named first in the message (the `.yml` to rename,
 * not the `.yaml` it should become; or the file that failed to parse).
 */
function fileNamedIn(message: string, options: LookUpConfigOptions): string | undefined {
    const dirs = [userConfigDir(options)];
    if (options.workspaceFolder !== undefined) {
        dirs.unshift(path.join(path.resolve(options.workspaceFolder), PROJECT_CONFIG_DIR));
    }
    const candidates = dirs.flatMap((dir) =>
        CONFIG_FILE_NAMES.flatMap((name) => {
            const yaml = path.join(dir, name);
            return [yaml, yaml.replace(/\.yaml$/, '.yml')];
        }),
    );
    // Two candidates can only start at one position if one extends the
    // other; the longer is the full path.
    return candidates
        .map((candidate) => ({ candidate, at: message.indexOf(candidate) }))
        .filter(({ at }) => at >= 0)
        .sort((a, b) => a.at - b.at || b.candidate.length - a.candidate.length)[0]?.candidate;
}

/**
 * Shows each distinct notice once per session (one extension activation), so
 * a bad file is reported when it is first read and not on every keystroke.
 */
export class NoticeOnce {
    private readonly shown = new Set<string>();

    constructor(private readonly show: (notice: ConfigNotice) => void) {}

    report(notices: readonly ConfigNotice[]): void {
        for (const notice of notices) {
            if (this.shown.has(notice.message)) continue;
            this.shown.add(notice.message);
            this.show(notice);
        }
    }
}

// ---- nowline.ignoreConfigFile ----------------------------------------------

/** The scopes of a `WorkspaceConfiguration.inspect` result this module reads. */
export interface InspectedSetting<T> {
    globalValue?: T;
    workspaceValue?: T;
    workspaceFolderValue?: T;
}

export interface IgnoreConfigFile {
    /** Whether to skip the config file lookup. */
    ignore: boolean;
    /** Set when the old `nowline.ignoreRcFile` is still in the user's settings. */
    renameWarning?: string;
    /** Which settings file holds the old key, for the warning's action. */
    oldSettingScope?: ConfigNotice['settingScope'];
}

export const IGNORE_CONFIG_FILE_SETTING = 'nowline.ignoreConfigFile';
export const OLD_IGNORE_SETTING = 'nowline.ignoreRcFile';

/**
 * `nowline.ignoreConfigFile`, honoring the old `nowline.ignoreRcFile` when the
 * new one is not set, so renaming the setting changes nothing under the user;
 * the old one being set at all earns a warning naming the new one.
 */
export function readIgnoreConfigFile(
    current: InspectedSetting<boolean> | undefined,
    old: InspectedSetting<unknown> | undefined,
): IgnoreConfigFile {
    const oldScope = scopeOf(old);
    const renameWarning =
        oldScope === undefined
            ? undefined
            : `The ${OLD_IGNORE_SETTING} setting is now ${IGNORE_CONFIG_FILE_SETTING}. Rename it in your settings; until then the old value still applies.`;
    const explicit = mostSpecific(current);
    if (explicit !== undefined) {
        return { ignore: explicit === true, renameWarning, oldSettingScope: oldScope };
    }
    const fromOld = mostSpecific(old);
    return { ignore: fromOld === true, renameWarning, oldSettingScope: oldScope };
}

function mostSpecific<T>(inspected: InspectedSetting<T> | undefined): T | undefined {
    if (!inspected) return undefined;
    return inspected.workspaceFolderValue ?? inspected.workspaceValue ?? inspected.globalValue;
}

function scopeOf(
    inspected: InspectedSetting<unknown> | undefined,
): IgnoreConfigFile['oldSettingScope'] {
    if (!inspected) return undefined;
    if (inspected.workspaceFolderValue !== undefined) return 'workspaceFolder';
    if (inspected.workspaceValue !== undefined) return 'workspace';
    if (inspected.globalValue !== undefined) return 'global';
    return undefined;
}
