import * as os from 'node:os';
import * as path from 'node:path';
import { type NowlineRc, userConfigDir } from '@nowline/config';
import * as vscode from 'vscode';
import { type ConfigNotice, lookUpConfig } from './config-lookup.js';

/**
 * Cache around {@link lookUpConfig}: the config file for a roadmap is the one
 * in the workspace folder that holds it (`.config/nowline/config.yaml`, then
 * `.config/nowline.yaml`), else the user's (specs/paged-export.md D2, D9). A
 * roadmap outside every workspace folder reads the user file only. Entries
 * are keyed by the source directory and its workspace folder: the folder
 * decides the file, and the directory decides which `.nowlinerc` the
 * migration check finds.
 *
 * The cache is invalidated wholesale when:
 *  - a config file (either name, or a `.yml` at either name) under the
 *    workspace or in the user config directory, or a `.nowlinerc` anywhere
 *    under the workspace or in the home directory, is created / changed /
 *    deleted;
 *  - the `nowline.ignoreConfigFile` setting flips (handled by the manager,
 *    not by this cache);
 *  - the cache is disposed.
 *
 * A problem with the file is shown once per session by `onNotices` and the
 * roadmap renders from settings and defaults; it is cached like a good
 * file, so a keystroke doesn't re-read the disk.
 */
export class RcConfigCache implements vscode.Disposable {
    private readonly entries = new Map<string, Promise<CacheEntry>>();
    private readonly watchers: vscode.FileSystemWatcher[];
    private readonly emitter = new vscode.EventEmitter<RcChangeEvent>();
    private disabled = false;

    /** Fires whenever the cache is invalidated by a config file change. */
    readonly onDidChange: vscode.Event<RcChangeEvent> = this.emitter.event;

    constructor(private readonly onNotices: (notices: readonly ConfigNotice[]) => void) {
        const userDir = vscode.Uri.file(userConfigDir());
        const patterns: vscode.GlobPattern[] = [
            ...WORKSPACE_PATTERNS,
            ...USER_NAMES.map((name) => new vscode.RelativePattern(userDir, name)),
            new vscode.RelativePattern(vscode.Uri.file(os.homedir()), '.nowlinerc'),
        ];
        this.watchers = patterns.map((pattern) => {
            const watcher = vscode.workspace.createFileSystemWatcher(pattern);
            watcher.onDidCreate((uri) => this.handleChange(uri, 'created'));
            watcher.onDidChange((uri) => this.handleChange(uri, 'changed'));
            watcher.onDidDelete((uri) => this.handleChange(uri, 'deleted'));
            return watcher;
        });
    }

    /** Toggle the lookup off or on (driven by `nowline.ignoreConfigFile`). */
    setDisabled(disabled: boolean): void {
        if (this.disabled === disabled) return;
        this.disabled = disabled;
        this.entries.clear();
        this.emitter.fire({ kind: 'settings-toggled' });
    }

    /**
     * Resolve the config file for the roadmap at `sourcePath`. Returns an
     * empty config when the cache is disabled, no file is found, or the file
     * has a problem (shown once as a notification).
     */
    async resolveFor(sourcePath: string): Promise<RcResolution> {
        if (this.disabled) return { config: {}, rcPath: undefined, root: undefined };
        const source = path.resolve(sourcePath);
        const folder = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(source))?.uri.fsPath;
        const key = `${path.dirname(source)}\u0000${folder ?? ''}`;
        let entry = this.entries.get(key);
        if (!entry) {
            entry = lookUpConfig({ sourcePath: source, workspaceFolder: folder }).then(
                (found) => ({
                    config: found.config,
                    rcPath: found.configPath,
                    root: found.root,
                    notices: found.notices,
                }),
                (err: unknown) => ({
                    config: {},
                    rcPath: undefined,
                    root: undefined,
                    notices: [{ message: err instanceof Error ? err.message : String(err) }],
                }),
            );
            this.entries.set(key, entry);
        }
        const resolved = await entry;
        this.onNotices(resolved.notices);
        return { config: resolved.config, rcPath: resolved.rcPath, root: resolved.root };
    }

    dispose(): void {
        for (const watcher of this.watchers) watcher.dispose();
        this.emitter.dispose();
        this.entries.clear();
    }

    private handleChange(uri: vscode.Uri, kind: RcWatcherKind): void {
        this.entries.clear();
        this.emitter.fire({ kind, uri });
    }
}

/** Each searched name, plus its `.yml` (an error the user should see go away). */
const USER_NAMES = ['nowline/config.yaml', 'nowline.yaml', 'nowline/config.yml', 'nowline.yml'];
const WORKSPACE_PATTERNS = [
    ...USER_NAMES.map((name) => `**/.config/${name}`),
    // A `.nowlinerc` blocks the config until it is deleted.
    '**/.nowlinerc',
];

interface CacheEntry extends RcResolution {
    notices: readonly ConfigNotice[];
}

export interface RcResolution {
    config: NowlineRc;
    /** Absolute path of the config file, or undefined when none applies. */
    rcPath: string | undefined;
    /** What a relative path in the file resolves against; undefined with no file. */
    root: string | undefined;
}

export type RcWatcherKind = 'created' | 'changed' | 'deleted';

export type RcChangeEvent = { kind: 'settings-toggled' } | { kind: RcWatcherKind; uri: vscode.Uri };
