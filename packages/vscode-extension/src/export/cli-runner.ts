import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { resolveExportWidth } from '../preview/option-resolver.js';
import type { ExportSettings, ResolvedExportOptions } from './export-options.js';
import type { ExportRead } from './export-problems.js';
import type { ExportSource } from './export-source.js';
import {
    buildCliArgs,
    defaultExportTarget,
    EXPORT_TARGETS,
    type ExportTarget,
} from './export-targets.js';
import { type ExportFormat, exportInProcess } from './in-process.js';

export interface RunExportArgs {
    sourceUri: vscode.Uri;
    /** The `nowline.export.*` settings the user set; an untouched default is absent. */
    settings: ExportSettings;
    /** The export-only options resolved over the settings and the config file. */
    options: ResolvedExportOptions;
    outputChannel: vscode.OutputChannel;
    /**
     * The text and resolved options to export: the open preview's last render,
     * or the document resolved by the preview's chain when no preview is open.
     * The CLI override reads the file from disk instead of this text.
     */
    source: ExportSource;
    /**
     * Report the option problems `read` reads: the picker's own before it
     * opens, then the chosen format's once it is known. Omitted, none is.
     */
    reportProblems?: (read: ExportRead) => void;
}

/**
 * Drives the Export… command end to end:
 *  1. Prompt for format via QuickPick.
 *  2. Prompt for destination path via showSaveDialog.
 *  3. If `nowline.export.cliPath` is set to an explicit non-default value,
 *     spawn that CLI binary (CLI override escape hatch).
 *  4. Otherwise, run the export in-process (no CLI install required) using
 *     the bundled exporters and @resvg/resvg-wasm for PNG.
 *  5. On success show a status bar toast with "Reveal in Finder" / "Open".
 *
 * See `specs/ide.md` § Export to other formats.
 */
export async function runExportCommand(args: RunExportArgs): Promise<void> {
    const { sourceUri, settings, options, outputChannel, source, reportProblems } = args;

    // Reject a bad width before any prompt, the same way on both export paths.
    try {
        resolveExportWidth(settings.width);
    } catch (err) {
        void vscode.window.showErrorMessage(
            `Nowline: ${err instanceof Error ? err.message : String(err)}`,
        );
        return;
    }

    reportProblems?.('picker');
    const target = await pickExportTarget(options.defaultFormat);
    if (!target) return;
    reportProblems?.({ format: target.format });

    const sourceDir = path.dirname(sourceUri.fsPath);
    const sourceBase = path.basename(sourceUri.fsPath, path.extname(sourceUri.fsPath));
    const defaultUri = vscode.Uri.file(path.join(sourceDir, `${sourceBase}.${target.extension}`));

    const dest = await vscode.window.showSaveDialog({
        defaultUri,
        filters: target.fileFilters,
        saveLabel: `Export ${target.label}`,
    });
    if (!dest) return;

    outputChannel.show(/*preserveFocus*/ true);

    const useCliOverride = isExplicitCliPath(settings.cliPath);

    if (useCliOverride) {
        // Explicit cliPath: delegate to the external CLI binary unchanged.
        const cliPath = resolveCliPath(settings.cliPath, sourceUri);
        const cliArgs = buildCliArgs(
            target,
            sourceUri.fsPath,
            dest.fsPath,
            settings,
            source.options,
            options.pdf.pages,
        );
        outputChannel.appendLine(`$ ${quote(cliPath)} ${cliArgs.map(quote).join(' ')}`);
        try {
            // The CLI looks for `.config/nowline.yaml` in its working
            // directory, so it runs in the workspace folder, where the
            // extension looks too (specs/paged-export.md D2). The paths it is
            // given are absolute.
            const cwd = vscode.workspace.getWorkspaceFolder(sourceUri)?.uri.fsPath ?? sourceDir;
            await runCli(cliPath, cliArgs, cwd, outputChannel);
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            outputChannel.appendLine(`Export failed: ${message}`);
            const choice = await vscode.window.showErrorMessage(
                `Nowline export failed: ${message}`,
                'Show Output',
            );
            if (choice) outputChannel.show();
            return;
        }
    } else {
        // Default path: in-process export — no CLI install required.
        outputChannel.appendLine(`Nowline: exporting ${target.format} (in-process)…`);
        try {
            const result = await exportInProcess(
                source,
                target.format as ExportFormat,
                settings,
                options,
            );
            const bytes = result.isBinary
                ? (result.rendered as Uint8Array)
                : new TextEncoder().encode(result.rendered as string);
            await fs.writeFile(dest.fsPath, bytes);
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            outputChannel.appendLine(`Export failed: ${message}`);
            const choice = await vscode.window.showErrorMessage(
                `Nowline export failed: ${message}`,
                'Show Output',
            );
            if (choice) outputChannel.show();
            return;
        }
    }

    outputChannel.appendLine(`Wrote ${dest.fsPath}`);
    const reveal = await vscode.window.showInformationMessage(
        `Exported to ${path.basename(dest.fsPath)}`,
        'Reveal in Finder',
        'Open',
    );
    if (reveal === 'Reveal in Finder') {
        void vscode.commands.executeCommand('revealFileInOS', dest);
    } else if (reveal === 'Open') {
        void vscode.env.openExternal(dest);
    }
}

/**
 * The format QuickPick. An rc `format` that names one of the targets
 * starts with that row highlighted, so Enter takes it; the list is unchanged.
 */
async function pickExportTarget(
    defaultFormat: string | undefined,
): Promise<ExportTarget | undefined> {
    const items = EXPORT_TARGETS.map((t) => ({
        label: t.label,
        description: t.format,
        detail: t.detail,
        target: t,
    }));
    const picker = vscode.window.createQuickPick<(typeof items)[number]>();
    picker.items = items;
    picker.placeholder = 'Export Nowline as…';
    picker.matchOnDescription = true;
    picker.matchOnDetail = true;
    const preselected = defaultExportTarget(defaultFormat);
    if (preselected) picker.activeItems = items.filter((item) => item.target === preselected);

    return new Promise<ExportTarget | undefined>((resolve) => {
        picker.onDidAccept(() => {
            resolve(picker.selectedItems[0]?.target);
            picker.hide();
        });
        // Resolving twice is a no-op, so the hide after an accept leaves the pick alone.
        picker.onDidHide(() => {
            resolve(undefined);
            picker.dispose();
        });
        picker.show();
    });
}

/**
 * Returns true when the user has explicitly configured a CLI path other than
 * the default 'nowline' sentinel. Only in that case do we shell out; otherwise
 * we use the in-process exporter.
 */
function isExplicitCliPath(raw: string): boolean {
    const trimmed = raw.trim();
    return trimmed !== '' && trimmed !== 'nowline';
}

/**
 * Resolve `nowline.export.cliPath`:
 *  - empty / 'nowline' → bare command name (PATH lookup at spawn time)
 *  - `${workspaceFolder}` substitution
 *  - relative path → resolved against the source file's workspace folder
 */
function resolveCliPath(raw: string, sourceUri: vscode.Uri): string {
    const trimmed = raw.trim();
    if (!trimmed || trimmed === 'nowline') return 'nowline';
    const folder = vscode.workspace.getWorkspaceFolder(sourceUri);
    const replaced = trimmed.replace(/\$\{workspaceFolder\}/g, folder?.uri.fsPath ?? '');
    if (path.isAbsolute(replaced)) return replaced;
    if (folder) return path.resolve(folder.uri.fsPath, replaced);
    return replaced;
}

function runCli(
    cliPath: string,
    cliArgs: string[],
    cwd: string,
    outputChannel: vscode.OutputChannel,
): Promise<void> {
    return new Promise<void>((resolve, reject) => {
        const child = spawn(cliPath, cliArgs, { cwd });
        child.stdout.on('data', (chunk: Buffer) => outputChannel.append(chunk.toString('utf8')));
        child.stderr.on('data', (chunk: Buffer) => outputChannel.append(chunk.toString('utf8')));
        child.on('error', (err) => reject(err));
        child.on('close', (code) => {
            if (code === 0) resolve();
            else reject(new Error(`nowline exited with code ${code}.`));
        });
    });
}

function quote(s: string): string {
    if (!/[\s"'$`]/.test(s)) return s;
    return `'${s.replace(/'/g, "'\\''")}'`;
}
