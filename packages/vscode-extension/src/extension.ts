import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
    LanguageClient,
    type LanguageClientOptions,
    type ServerOptions,
    TransportKind,
} from 'vscode-languageclient/node';
import { runExportCommand } from './export/cli-runner.js';
import {
    type ExportOptionProblem,
    type ExportSettings,
    readExportSettings as inspectExportSettings,
    type ResolvedExportOptions,
    resolveExportOptions,
} from './export/export-options.js';
import { ExportProblemReporter } from './export/export-problems.js';
import type { ExportSource } from './export/export-source.js';
import { exportInProcess, initExportRuntime } from './export/in-process.js';
import { renderExportBytes, renderSvgForClipboard } from './export/kernel-render.js';
import { runNewRoadmapCommand } from './export/new-roadmap.js';
import {
    type ConfigNotice,
    IGNORE_CONFIG_FILE_SETTING,
    NoticeOnce,
    OLD_IGNORE_SETTING,
    readIgnoreConfigFile,
} from './io/config-lookup.js';
import { DisagreementTracker } from './io/disagreement-check.js';
import { readDocumentText } from './io/document-text.js';
import { RcConfigCache, type RcResolution } from './io/rc-config.js';
import { resolvePreviewOptions } from './preview/option-resolver.js';
import { PreviewManager } from './preview/preview-manager.js';
import {
    type DefaultFit,
    isDarkColorTheme,
    type NonWorkingMode,
    type NowlinePreview,
    type PreviewSettings,
    type PreviewWebviewMessage,
    type RefreshTrigger,
    type ThemeMode,
} from './preview/preview-panel.js';

let client: LanguageClient | undefined;
let previewManager: PreviewManager | undefined;
let rcCache: RcConfigCache | undefined;
let disagreementTracker: DisagreementTracker | undefined;
let exportOutputChannel: vscode.OutputChannel | undefined;
// Config file problems and the setting-rename warning, each shown once per
// session (one activation) however often the file is read.
const configNotices = new NoticeOnce(showConfigNotice);
// Export option problems: each shown once per config file version, and only
// to an export (or the Export… picker) that reads the option.
const exportProblems = new ExportProblemReporter(reportExportProblem);
// Drives the `nowline.previewMaximized` when-context that swaps the preview
// tab's expand/collapse title-bar icon. See togglePreviewFullscreen.
let previewMaximized = false;

// Mirrors the URL terminal in packages/core/src/language/nowline.langium —
// `https?://` followed by any non-whitespace, non-list-punctuation chars.
const URL_RE = /https?:\/\/[^\s[\],]+/g;

export function activate(context: vscode.ExtensionContext): void {
    startLanguageClient(context);

    rcCache = new RcConfigCache((notices) => configNotices.report(notices));
    rcCache.setDisabled(readIgnoreConfigFileSetting());
    disagreementTracker = new DisagreementTracker();
    exportOutputChannel = vscode.window.createOutputChannel('Nowline Export');

    // Register the dist/ path so in-process PNG export can load resvg.wasm.
    initExportRuntime(path.join(context.extensionPath, 'dist'));

    // Seed the title-bar toggle to its "expand" state. A fresh window is
    // never maximized, and a window reload also resets the editor layout, so
    // false is always correct at activation.
    setPreviewMaximized(false);

    previewManager = new PreviewManager(context, {
        readSettings: readPreviewSettings,
        rcCache,
        vscodeLanguage: () => vscode.env.language,
        onMessage: handleWebviewMessage,
        // Clearing on dispose keeps the expand/collapse icon honest when a
        // maximized preview is closed (VS Code restores the layout for us).
        onDispose: () => setPreviewMaximized(false),
    });

    context.subscriptions.push(
        {
            dispose: () => {
                void client?.stop();
            },
        },
        { dispose: () => previewManager?.dispose() },
        { dispose: () => rcCache?.dispose() },
        { dispose: () => exportOutputChannel?.dispose() },
        vscode.commands.registerCommand('nowline.openLinkInSideBrowser', openLinkInSideBrowser),
        vscode.commands.registerCommand('nowline.openPreview', (uri?: vscode.Uri) =>
            openPreview(uri, vscode.ViewColumn.Active),
        ),
        vscode.commands.registerCommand('nowline.openPreviewToSide', (uri?: vscode.Uri) =>
            openPreview(uri, vscode.ViewColumn.Beside),
        ),
        vscode.commands.registerCommand('nowline.showSource', () => showSource()),
        vscode.commands.registerCommand('nowline.preview.expand', () => togglePreviewFullscreen()),
        vscode.commands.registerCommand('nowline.preview.collapse', () =>
            togglePreviewFullscreen(),
        ),
        vscode.commands.registerCommand('nowline.export', (uri?: vscode.Uri) => handleExport(uri)),
        vscode.commands.registerCommand('nowline.newRoadmap', () => runNewRoadmapCommand()),
        rcCache.onDidChange(() => {
            // A new version of the file: a value still wrong in it shows again.
            exportProblems.reset();
            previewManager?.refreshAll();
        }),
        vscode.workspace.onDidChangeTextDocument((e) => {
            if (e.document.languageId !== 'nowline') return;
            previewManager?.forEach((p) => {
                if (p.sourceUri.toString() === e.document.uri.toString()) {
                    p.refreshDebounced();
                }
            });
        }),
        vscode.workspace.onDidSaveTextDocument((doc) => {
            if (doc.languageId !== 'nowline') return;
            previewManager?.forEach((p) => {
                if (p.sourceUri.toString() === doc.uri.toString()) {
                    void p.refreshNow();
                }
            });
        }),
        vscode.window.onDidChangeActiveColorTheme(() => {
            // Panels whose theme resolves to `auto` follow the editor, so
            // re-render them all; cheap because parses are <10ms.
            previewManager?.propagateSettings(readPreviewSettings());
        }),
        vscode.workspace.onDidChangeConfiguration((e) => {
            const ignoreChanged =
                e.affectsConfiguration(IGNORE_CONFIG_FILE_SETTING) ||
                e.affectsConfiguration(OLD_IGNORE_SETTING);
            if (ignoreChanged) {
                rcCache?.setDisabled(readIgnoreConfigFileSetting());
                disagreementTracker?.reset();
            }
            if (e.affectsConfiguration('nowline.preview') || ignoreChanged) {
                disagreementTracker?.reset();
                previewManager?.propagateSettings(readPreviewSettings());
            }
        }),
    );
}

export function deactivate(): Thenable<void> | undefined {
    previewManager?.dispose();
    rcCache?.dispose();
    exportOutputChannel?.dispose();
    if (!client) return undefined;
    return client.stop();
}

function startLanguageClient(context: vscode.ExtensionContext): void {
    const serverModule = context.asAbsolutePath(path.join('dist', 'server.cjs'));

    const serverOptions: ServerOptions = {
        run: { module: serverModule, transport: TransportKind.ipc },
        debug: {
            module: serverModule,
            transport: TransportKind.ipc,
            options: { execArgv: ['--nolazy', '--inspect=6009'] },
        },
    };

    const clientOptions: LanguageClientOptions = {
        documentSelector: [{ scheme: 'file', language: 'nowline' }],
        synchronize: {
            fileEvents: vscode.workspace.createFileSystemWatcher('**/*.nowline'),
        },
        outputChannel: vscode.window.createOutputChannel('Nowline Language Server', { log: true }),
    };

    client = new LanguageClient('nowline', 'Nowline Language Server', serverOptions, clientOptions);

    client.start().catch((err) => {
        vscode.window.showErrorMessage(
            `Nowline language server failed to start: ${err instanceof Error ? err.message : String(err)}`,
        );
    });
}

async function openPreview(
    uri: vscode.Uri | undefined,
    viewColumn: vscode.ViewColumn,
): Promise<void> {
    if (!previewManager) return;
    const target = uri ?? activeNowlineUri();
    if (!target) {
        vscode.window.showInformationMessage('Open a .nowline file to use Nowline preview.');
        return;
    }
    await previewManager.openOrReveal(target, viewColumn);
    // Fire-and-forget shadow-warning check; rcCache hit is cached after the
    // first preview render, so this is a cheap second lookup.
    if (rcCache && disagreementTracker) {
        const rc = await rcCache.resolveFor(target.fsPath);
        disagreementTracker.check(rc.config, rc.rcPath, target);
    }
}

/**
 * Reverse of `openPreviewToSide`: from the preview's title-bar button, jump
 * back to the source. If a visible editor already shows the source, reveal
 * that editor in place; otherwise open it beside the active preview so we
 * don't blow the preview away.
 */
async function showSource(): Promise<void> {
    const active = previewManager?.getActive();
    if (!active) {
        vscode.window.showInformationMessage('No active Nowline preview.');
        return;
    }
    const uri = active.sourceUri;
    const existing = vscode.window.visibleTextEditors.find(
        (e) => e.document.uri.toString() === uri.toString(),
    );
    if (existing) {
        await vscode.window.showTextDocument(existing.document, {
            viewColumn: existing.viewColumn,
            preserveFocus: false,
        });
        return;
    }
    await vscode.window.showTextDocument(uri, {
        viewColumn: vscode.ViewColumn.Beside,
        preserveFocus: false,
    });
}

/**
 * Title-bar toggle that mirrors the free app's fullscreen button: expand the
 * preview to fill VS Code's editor area, then restore it. We piggy-back on the
 * built-in "Toggle Maximize Editor Group" so the action stays a clean,
 * reversible primitive — no fragile sidebar/panel state to remember. The
 * expand (`$(screen-full)`) ↔ restore (`$(screen-normal)`) icon swap is driven
 * by the `nowline.previewMaximized` context key we maintain here.
 *
 * VS Code doesn't surface editor-group maximize state to extensions, so if the
 * user un-maximizes another way (double-clicking the tab, the command palette)
 * the icon can briefly disagree; one more click re-syncs it.
 */
async function togglePreviewFullscreen(): Promise<void> {
    await vscode.commands.executeCommand('workbench.action.toggleMaximizeEditorGroup');
    setPreviewMaximized(!previewMaximized);
}

function setPreviewMaximized(value: boolean): void {
    previewMaximized = value;
    void vscode.commands.executeCommand('setContext', 'nowline.previewMaximized', value);
}

function activeNowlineUri(): vscode.Uri | undefined {
    const editor = vscode.window.activeTextEditor;
    if (editor?.document.languageId === 'nowline') return editor.document.uri;
    const open = vscode.workspace.textDocuments.find((d) => d.languageId === 'nowline');
    return open?.uri;
}

/**
 * `nowline.ignoreConfigFile`, or the old `nowline.ignoreRcFile` while the new
 * one is unset, with a one-time warning to rename the old one.
 */
function readIgnoreConfigFileSetting(): boolean {
    const cfg = vscode.workspace.getConfiguration('nowline');
    const setting = readIgnoreConfigFile(
        cfg.inspect<boolean>('ignoreConfigFile'),
        cfg.inspect<unknown>('ignoreRcFile'),
    );
    if (setting.renameWarning) {
        configNotices.report([
            { message: setting.renameWarning, settingScope: setting.oldSettingScope },
        ]);
    }
    return setting.ignore;
}

/**
 * A config file problem (or the rename warning) as a warning notification and
 * a line in the export output channel. Open shows the file (or the settings
 * file holding the old key).
 */
function showConfigNotice(notice: ConfigNotice): void {
    const message = `Nowline: ${notice.message}`;
    exportOutputChannel?.appendLine(`Nowline: warning: ${notice.message}`);
    const open = 'Open';
    const canOpen = notice.file !== undefined || notice.settingScope !== undefined;
    void Promise.resolve(
        vscode.window.showWarningMessage(message, ...(canOpen ? [open] : [])),
    ).then((choice) => {
        if (choice !== open) return;
        if (notice.file) {
            void vscode.window.showTextDocument(vscode.Uri.file(notice.file));
        } else if (notice.settingScope === 'global') {
            void vscode.commands.executeCommand('workbench.action.openSettingsJson');
        } else if (notice.settingScope === 'workspace') {
            void vscode.commands.executeCommand('workbench.action.openWorkspaceSettingsFile');
        } else {
            void vscode.commands.executeCommand('workbench.action.openFolderSettingsFile');
        }
    });
}

function readPreviewSettings(): PreviewSettings {
    const cfg = vscode.workspace.getConfiguration('nowline.preview');
    const refreshOn = (cfg.get<string>('refreshOn') ?? 'keystroke') as RefreshTrigger;
    const debounceMs = cfg.get<number>('debounceMs') ?? 200;
    const theme = (cfg.get<string>('theme') ?? 'auto') as ThemeMode;
    const defaultFit = (cfg.get<string>('defaultFit') ?? 'fitPage') as DefaultFit;
    const showMinimap = cfg.get<boolean>('showMinimap') ?? true;
    const locale = cfg.get<string>('locale') ?? '';
    const now = cfg.get<string>('now') ?? 'auto';
    const timezone = cfg.get<string>('timezone') ?? '';
    const nonWorking = (cfg.get<string>('nonWorking') ?? 'file') as NonWorkingMode;
    const strict = cfg.get<boolean>('strict') ?? false;
    const showLinks = cfg.get<boolean>('showLinks') ?? true;
    const width = cfg.get<number>('width') ?? 0;
    const from = cfg.get<string>('from') ?? '';
    const until = cfg.get<string>('until') ?? '';
    const assetRoot = cfg.get<string>('assetRoot') ?? '';
    return {
        refreshOn,
        debounceMs,
        theme,
        defaultFit,
        showMinimap,
        locale,
        now,
        timezone,
        nonWorking,
        strict,
        showLinks,
        width,
        from,
        until,
        assetRoot,
    };
}

/**
 * What an export of `sourceUri` renders. With a preview open, the text and
 * options of its last render, so Save, Copy SVG, the copy-PNG fallback and Export… write
 * the diagram the preview drew. With none open (or before its first render),
 * the editor's text, or the file when it isn't open, through the preview's
 * own chain: settings, then the config file, then the editor.
 */
async function exportSourceFor(sourceUri: vscode.Uri): Promise<ExportSource> {
    const shown = previewManager?.getForSource(sourceUri)?.lastRender();
    if (shown) return shown;
    const rc = await resolveConfigFor(sourceUri);
    return {
        text: await readDocumentText(sourceUri),
        sourcePath: sourceUri.fsPath,
        options: resolvePreviewOptions({
            settings: readPreviewSettings(),
            rc: rc.config,
            rcPath: rc.rcPath,
            configRoot: rc.root,
            vscodeLanguage: vscode.env.language,
            isDarkTheme: isDarkColorTheme(),
        }),
    };
}

/** The `nowline.export.*` settings the user set; an untouched default is absent (read through `inspect`). */
function readExportSettings(): ExportSettings {
    const cfg = vscode.workspace.getConfiguration('nowline.export');
    return inspectExportSettings((key) => cfg.inspect(key));
}

interface ExportConfig {
    settings: ExportSettings;
    options: ResolvedExportOptions;
}

/**
 * The export-only options for `sourceUri`: the settings the user set over the
 * config file for it (nothing when `nowline.ignoreConfigFile` is on, which the
 * cache honors), then the kernel's defaults. A value that fails its parser is
 * replaced by the default and the export still runs. It is reported, the way
 * the preview reports a bad width, for the export's `format` (only the options
 * that format reads); `'deferred'` leaves that to the caller, for the Export…
 * command, which learns the format from its picker.
 */
async function exportConfigFor(
    sourceUri: vscode.Uri,
    report: { format: string } | 'deferred',
): Promise<ExportConfig> {
    const settings = readExportSettings();
    const rc = await resolveConfigFor(sourceUri);
    const options = resolveExportOptions({
        settings,
        rc: rc.config,
        rcPath: rc.rcPath,
        rcRoot: rc.root,
    });
    if (report !== 'deferred') exportProblems.report(options.problems, report);
    return { settings, options };
}

/** The config file for `sourceUri`, or none without the cache. */
async function resolveConfigFor(sourceUri: vscode.Uri): Promise<RcResolution> {
    return rcCache
        ? rcCache.resolveFor(sourceUri.fsPath)
        : { config: {}, rcPath: undefined, root: undefined };
}

function reportExportProblem(problem: ExportOptionProblem): void {
    exportOutputChannel?.appendLine(`Nowline: warning: ${problem.message}`);
    const { file } = problem;
    const open = 'Open';
    void vscode.window
        .showWarningMessage(`Nowline: ${problem.message}`, ...(file ? [open] : []))
        .then((choice) => {
            if (choice === open && file) {
                void vscode.window.showTextDocument(vscode.Uri.file(file));
            }
        });
}

function handleWebviewMessage(msg: PreviewWebviewMessage, source: NowlinePreview): void {
    switch (msg.type) {
        case 'goto':
            void handleGoto(msg.file, msg.line, msg.column);
            return;
        case 'openProblems':
            void vscode.commands.executeCommand('workbench.actions.view.problems');
            return;
        case 'save':
            void handleSave(msg.format, msg.body, source);
            return;
        case 'copySvg':
            void handleCopySvg(source);
            return;
        case 'copyPngFallback':
            void handleCopyPngFallback(msg.body, source);
            return;
        case 'fatal':
            // Webview-side rasterize / clipboard failures surface here so
            // the user sees a notification instead of a silent dead button.
            vscode.window.showErrorMessage(`Nowline preview: ${msg.message}`);
            return;
        case 'viewOptions':
            // Toolbar overrides are handled inside NowlinePreview; the
            // external dispatcher should never see them.
            return;
    }
}

async function handleGoto(file: string, line: number, column: number): Promise<void> {
    if (!file) return;
    const target = vscode.Uri.file(file);
    const editor = await vscode.window.showTextDocument(target, {
        preserveFocus: false,
        viewColumn: vscode.ViewColumn.One,
    });
    const lspLine = Math.max(0, line - 1);
    const lspCol = Math.max(0, column - 1);
    const range = new vscode.Range(lspLine, lspCol, lspLine, lspCol);
    editor.selection = new vscode.Selection(range.start, range.end);
    editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
}

async function handleSave(
    format: 'svg' | 'png',
    body: string | Uint8Array,
    source: NowlinePreview,
): Promise<void> {
    const ext = format === 'png' ? 'png' : 'svg';
    const defaultName = `${source.sourceBasename()}.${ext}`;
    const defaultDir = path.dirname(source.sourceUri.fsPath);
    const target = await vscode.window.showSaveDialog({
        defaultUri: vscode.Uri.file(path.join(defaultDir, defaultName)),
        filters: format === 'png' ? { PNG: ['png'] } : { SVG: ['svg'] },
        saveLabel: `Save ${ext.toUpperCase()}`,
    });
    if (!target) return;

    let bytes: Uint8Array;
    // Re-render via the kernel rather than persisting the webview's bytes:
    // the saved file then matches "Nowline: Export…" byte-for-byte. The
    // preview's SVG pins the bundled family (paired with an injected
    // @font-face), which a standalone .svg cannot resolve; the kernel emits
    // the portable FONT_STACK. `body` is ignored.
    void body;
    try {
        const config = await exportConfigFor(source.sourceUri, { format });
        bytes = await renderExportBytes(
            await exportSourceFor(source.sourceUri),
            format,
            config.settings,
            config.options,
        );
    } catch (err) {
        const what = format === 'png' ? 'PNG rasterization' : 'SVG export';
        vscode.window.showErrorMessage(
            `Nowline: ${what} failed: ${err instanceof Error ? err.message : String(err)}`,
        );
        return;
    }

    try {
        await vscode.workspace.fs.writeFile(target, bytes);
        vscode.window.setStatusBarMessage(`Nowline: saved ${path.basename(target.fsPath)}`, 4000);
    } catch (err) {
        vscode.window.showErrorMessage(
            `Nowline: failed to save ${ext.toUpperCase()}: ${err instanceof Error ? err.message : String(err)}`,
        );
    }
}

async function handleCopySvg(source: NowlinePreview): Promise<void> {
    // The kernel's portable SVG, as Save SVG writes it: the preview's own SVG
    // pins a bundled font a pasted copy cannot resolve.
    try {
        const config = await exportConfigFor(source.sourceUri, { format: 'svg' });
        const svg = await renderSvgForClipboard(
            await exportSourceFor(source.sourceUri),
            config.settings,
            config.options,
        );
        await vscode.env.clipboard.writeText(svg);
        vscode.window.setStatusBarMessage('Nowline: SVG copied to clipboard', 4000);
    } catch (err) {
        vscode.window.showErrorMessage(
            `Nowline: Copy SVG failed: ${err instanceof Error ? err.message : String(err)}`,
        );
    }
}

async function handleCopyPngFallback(_body: Uint8Array, source: NowlinePreview): Promise<void> {
    // Re-rasterize via the kernel (WASM) so the temp file is canonical —
    // matches "Nowline: Export... → PNG" byte-for-byte (plan s7).
    let pngBytes: Uint8Array;
    try {
        const config = await exportConfigFor(source.sourceUri, { format: 'png' });
        const result = await exportInProcess(
            await exportSourceFor(source.sourceUri),
            'png',
            config.settings,
            config.options,
        );
        pngBytes = result.rendered as Uint8Array;
    } catch (err) {
        vscode.window.showErrorMessage(
            `Nowline: failed to write PNG fallback: ${err instanceof Error ? err.message : String(err)}`,
        );
        return;
    }

    const tmpFile = path.join(os.tmpdir(), `nowline-${source.sourceBasename()}-${Date.now()}.png`);
    const target = vscode.Uri.file(tmpFile);
    try {
        await vscode.workspace.fs.writeFile(target, pngBytes);
    } catch (err) {
        vscode.window.showErrorMessage(
            `Nowline: failed to write PNG fallback: ${err instanceof Error ? err.message : String(err)}`,
        );
        return;
    }
    const choice = await vscode.window.showInformationMessage(
        `Clipboard PNG copy not available; saved to ${tmpFile}.`,
        'Reveal in Finder',
    );
    if (choice) {
        void vscode.commands.executeCommand('revealFileInOS', target);
    }
}

async function handleExport(uri: vscode.Uri | undefined): Promise<void> {
    const target = uri ?? activeNowlineUri();
    if (!target) {
        vscode.window.showInformationMessage('Open a .nowline file to use Nowline export.');
        return;
    }
    if (!exportOutputChannel) return;
    const config = await exportConfigFor(target, 'deferred');
    await runExportCommand({
        sourceUri: target,
        settings: config.settings,
        options: config.options,
        outputChannel: exportOutputChannel,
        source: await exportSourceFor(target),
        // The format is picked inside the command, so it reports at that point.
        reportProblems: (read) => exportProblems.report(config.options.problems, read),
    });
}

/**
 * Open the URL nearest to the cursor in the built-in Simple Browser side
 * panel. Falls back to a prompt when no URL is found on the current line.
 */
async function openLinkInSideBrowser(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    let url = editor ? findUrlNearCursor(editor) : undefined;
    if (!url) {
        url = await vscode.window.showInputBox({
            prompt: 'URL to open in the side browser',
            placeHolder: 'https://example.com',
            validateInput: (value) =>
                /^https?:\/\//.test(value) ? null : 'Must start with http:// or https://',
        });
    }
    if (!url) return;
    await vscode.commands.executeCommand('simpleBrowser.show', url);
}

function findUrlNearCursor(editor: vscode.TextEditor): string | undefined {
    const line = editor.document.lineAt(editor.selection.active.line).text;
    const cursorChar = editor.selection.active.character;
    let bestUrl: string | undefined;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const match of line.matchAll(URL_RE)) {
        const start = match.index ?? 0;
        const end = start + match[0].length;
        // Distance: 0 when cursor is inside the URL; otherwise distance to the
        // nearest edge.
        const distance =
            cursorChar < start ? start - cursorChar : cursorChar > end ? cursorChar - end : 0;
        if (distance < bestDistance) {
            bestDistance = distance;
            bestUrl = match[0];
        }
    }
    return bestUrl;
}
