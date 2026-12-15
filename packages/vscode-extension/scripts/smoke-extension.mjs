#!/usr/bin/env node

// Smoke test: load the bundled extension entry (dist/extension.cjs) with a
// stubbed `vscode` module and run activate(), asserting that it loads without
// throwing and registers its commands. Exits non-zero on failure so CI /
// pre-commit catches an extension that crashes at module-load or activation.
//
// This guards the class of bug where an ESM dependency uses a top-level
// `import.meta.url` (rewritten to undefined when esbuild bundles to CJS) and
// throws at require() time — which manifests in the editor as
// "Activating extension 'nowline.vscode-nowline' failed" plus "command ... not
// found". The server bundle is covered by smoke-server.mjs; this covers the
// extension bundle.
//
// It then runs the bundled `nowline.export` command for SVG, PNG and PDF and
// checks the bytes it writes. PNG and PDF read files that bundle.mjs copies
// next to the bundle (dist/resvg.wasm, dist/data/*.afm); a missing copy loads
// fine and activates fine, and only fails when a user exports. The PNG width
// is checked against the SVG's at the default scale of 1.

import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import Module from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const bundlePath = resolve(root, 'dist', 'extension.cjs');

if (!existsSync(bundlePath)) {
    console.error(`extension bundle not found: ${bundlePath}`);
    console.error('run `pnpm --filter ./packages/vscode-extension build` first');
    process.exit(1);
}

// A "universal" value: usable as a class to extend, a constructor, a function,
// or an enum object. Any vscode API surface the extension touches that we did
// not concretely stub resolves to this, so only genuine extension errors fail
// the smoke test.
function makeUniversal() {
    const fn = function universal() {
        return makeUniversal();
    };
    return new Proxy(fn, {
        get(_t, prop) {
            if (prop === 'prototype') return fn.prototype;
            if (prop === 'then') return undefined; // not a thenable
            if (prop === Symbol.toPrimitive) return () => 0;
            if (prop === 'dispose') return () => {};
            return makeUniversal();
        },
        construct() {
            return makeUniversal();
        },
        apply() {
            return makeUniversal();
        },
    });
}

const disposable = { dispose() {} };
const noopEvent = () => disposable;

// What the export command is driven through: the format the QuickPick accepts
// and the path the save dialog returns. Set per export by exportThroughCommand.
const exportPrompt = { format: undefined, dest: undefined };

// A QuickPick that accepts the row for `exportPrompt.format` as soon as it shows.
function makeQuickPick() {
    const picker = {
        items: [],
        activeItems: [],
        selectedItems: [],
        placeholder: '',
        matchOnDescription: false,
        matchOnDetail: false,
        onDidAccept(cb) {
            picker.accept = cb;
            return disposable;
        },
        onDidHide(cb) {
            picker.hidden = cb;
            return disposable;
        },
        show() {
            picker.selectedItems = picker.items.filter(
                (item) => item.description === exportPrompt.format,
            );
            picker.accept?.();
        },
        hide() {
            picker.hidden?.();
        },
        dispose() {},
    };
    return picker;
}

// Concrete members must be own enumerable properties: esbuild's `__toESM`
// interop snapshots own keys at require() time, so a bare Proxy fallback would
// be lost for things like `vscode.EventEmitter`.
const base = {
    version: '1.105.0',
    env: { language: 'en-US' },
    window: {
        // Lines go to stderr so an export failure names its cause.
        createOutputChannel: () => ({
            appendLine: (line) => console.error(`[nowline] ${line}`),
            append() {},
            show() {},
            dispose() {},
            // The language client logs the server child's stderr here (a
            // LogOutputChannel) while the exports run.
            logLevel: 3,
            onDidChangeLogLevel: noopEvent,
            trace() {},
            debug() {},
            info() {},
            warn: (line) => console.error(`[nowline] ${line}`),
            error: (line) => console.error(`[nowline] ${line}`),
        }),
        showErrorMessage: async () => undefined,
        showInformationMessage: async () => undefined,
        onDidChangeActiveColorTheme: noopEvent,
        activeColorTheme: { kind: 2 },
        activeTextEditor: undefined,
        visibleTextEditors: [],
        showTextDocument: async () => ({}),
        setStatusBarMessage() {},
        createQuickPick: makeQuickPick,
        showSaveDialog: async () => ({ fsPath: exportPrompt.dest }),
    },
    commands: {
        registered: [],
        handlers: new Map(),
        registerCommand(id, handler) {
            base.commands.registered.push(id);
            base.commands.handlers.set(id, handler);
            return disposable;
        },
        executeCommand: async () => undefined,
    },
    workspace: {
        createFileSystemWatcher: () => ({
            onDidCreate: noopEvent,
            onDidChange: noopEvent,
            onDidDelete: noopEvent,
            dispose() {},
        }),
        // `inspect` reports no user-set value, so every setting is at its default.
        getConfiguration: () => ({ get: () => undefined, inspect: () => undefined }),
        // No workspace folder: the config lookup reads the user file only.
        getWorkspaceFolder: () => undefined,
        onDidChangeTextDocument: noopEvent,
        onDidSaveTextDocument: noopEvent,
        onDidChangeConfiguration: noopEvent,
        textDocuments: [],
        fs: { writeFile: async () => {}, readFile: async (uri) => readFileSync(uri.fsPath) },
    },
    EventEmitter: class EventEmitter {
        constructor() {
            this.event = noopEvent;
        }
        fire() {}
        dispose() {}
    },
    Uri: { file: (p) => ({ fsPath: p, toString: () => `file://${p}` }) },
    ViewColumn: { Active: -1, Beside: -2, One: 1 },
    ColorThemeKind: { Light: 1, Dark: 2, HighContrast: 3, HighContrastLight: 4 },
    RelativePattern: class RelativePattern {
        constructor(base, pattern) {
            this.base = base;
            this.pattern = pattern;
        }
    },
    Range: class Range {},
    Selection: class Selection {},
    Disposable: class Disposable {
        dispose() {}
    },
    TextEditorRevealType: { InCenterIfOutsideViewport: 2 },
    ThemeColor: class ThemeColor {},
};

function wrap(obj) {
    return new Proxy(obj, {
        get(target, prop, receiver) {
            if (prop in target) {
                const val = Reflect.get(target, prop, receiver);
                if (val && typeof val === 'object' && !Array.isArray(val)) return wrap(val);
                return val;
            }
            if (typeof prop === 'symbol') return undefined;
            return makeUniversal();
        },
    });
}

const vscodeStub = wrap(base);

const origLoad = Module._load;
Module._load = function (request, ...rest) {
    if (request === 'vscode') return vscodeStub;
    return origLoad.call(this, request, ...rest);
};

// ESM has no global `require`; build one (it routes through the patched _load).
const require = Module.createRequire(import.meta.url);

let ext;
try {
    ext = require(bundlePath);
} catch (err) {
    console.error('extension bundle failed to load (require threw):');
    console.error(err?.stack ?? err);
    process.exit(1);
}

if (typeof ext.activate !== 'function') {
    console.error('extension bundle does not export activate()');
    process.exit(1);
}

const context = {
    subscriptions: [],
    extensionPath: root,
    asAbsolutePath: (p) => join(root, p),
};

try {
    ext.activate(context);
} catch (err) {
    console.error('activate() threw:');
    console.error(err?.stack ?? err);
    process.exit(1);
}

const required = ['nowline.openPreview', 'nowline.openPreviewToSide', 'nowline.export'];
const missing = required.filter((id) => !base.commands.registered.includes(id));
if (missing.length > 0) {
    console.error(`activate() did not register expected commands: ${missing.join(', ')}`);
    console.error(`registered: ${base.commands.registered.join(', ') || '(none)'}`);
    process.exit(1);
}

console.log(`activate ok — bundle loaded, ${base.commands.registered.length} commands registered`);

// ---- Export through the bundled command -------------------------------------

const MINIMAL = [
    'nowline v1',
    '',
    'roadmap smoke "Smoke" start:2026-01-05 scale:1w',
    '',
    'swimlane lane "Lane"',
    '  item one "One" duration:2w',
].join('\n');

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const workDir = mkdtempSync(join(tmpdir(), 'nowline-smoke-extension-'));
const sourcePath = join(workDir, 'smoke.nowline');
writeFileSync(sourcePath, MINIMAL);

/** Run `nowline.export` as the editor does and return the bytes it wrote. */
async function exportThroughCommand(format) {
    const dest = join(workDir, `smoke.${format}`);
    exportPrompt.format = format;
    exportPrompt.dest = dest;
    await base.commands.handlers.get('nowline.export')(base.Uri.file(sourcePath));
    if (!existsSync(dest)) {
        throw new Error(`nowline.export wrote no ${format} file (see "Export failed" above)`);
    }
    return readFileSync(dest);
}

function startsWith(bytes, magic) {
    return magic.every((b, i) => bytes[i] === b);
}

try {
    // The SVG's width attribute is the 1x size the default-scale PNG must match.
    const svg = (await exportThroughCommand('svg')).toString('utf-8');
    const svgWidth = Number(/<svg[^>]*\swidth="([\d.]+)"/.exec(svg)?.[1]);
    if (!(svgWidth > 0)) throw new Error('exported SVG has no width attribute');

    const png = await exportThroughCommand('png');
    if (!startsWith(png, PNG_SIGNATURE)) throw new Error('PNG export is missing the PNG signature');
    // IHDR width is the big-endian uint32 at byte 16.
    const pngWidth = png.readUInt32BE(16);
    if (pngWidth !== svgWidth) {
        throw new Error(
            `PNG export is ${pngWidth}px wide, expected the SVG's ${svgWidth}px (default scale 1)`,
        );
    }

    const pdf = await exportThroughCommand('pdf');
    if (pdf.subarray(0, 4).toString('latin1') !== '%PDF') {
        throw new Error('PDF export is missing the %PDF header');
    }
    if (!pdf.subarray(-1024).toString('latin1').includes('%%EOF')) {
        throw new Error('PDF export is truncated (no %%EOF trailer)');
    }

    // A .pptx is a zip: its first entry starts with the "PK\x03\x04" local-file header.
    const pptx = await exportThroughCommand('pptx');
    if (!startsWith(pptx, [0x50, 0x4b, 0x03, 0x04])) {
        throw new Error('PPTX export is not a zip package');
    }

    console.log(
        `export ok — svg ${svgWidth}px, png ${pngWidth}px, pdf ${pdf.byteLength} bytes, pptx ${pptx.byteLength} bytes`,
    );
} catch (err) {
    console.error('bundled export command failed:');
    console.error(err?.stack ?? err);
    rmSync(workDir, { recursive: true, force: true });
    process.exit(1);
}

rmSync(workDir, { recursive: true, force: true });
// The LanguageClient spawns a server child and keeps handles open; activation
// is proven, so exit deterministically instead of hanging.
process.exit(0);
