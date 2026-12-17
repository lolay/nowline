// Save, the copy-PNG fallback and Export… write what the preview drew: the
// text and options of its last render (`resolvePreviewOptions`), or the same
// resolution when no preview is open. These tests take that resolution, as
// the preview makes it, through the kernel the export paths call.

import { promises as fs } from 'node:fs';
import { createRequire } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
    type ExportSettings,
    type ResolvedExportOptions,
    resolveExportOptions,
} from '../src/export/export-options.js';
import type { ExportSource } from '../src/export/export-source.js';
import { _resetWasmInit, exportInProcess, initExportRuntime } from '../src/export/in-process.js';
import { lookUpConfig } from '../src/io/config-lookup.js';
import { type ResolveContext, resolvePreviewOptions } from '../src/preview/option-resolver.js';
import type { PreviewSettings } from '../src/preview/preview-panel.js';

const SETTINGS: PreviewSettings = {
    refreshOn: 'keystroke',
    debounceMs: 250,
    theme: 'auto',
    defaultFit: 'fitPage',
    showMinimap: true,
    locale: '',
    now: 'auto',
    timezone: '',
    nonWorking: 'file',
    strict: false,
    showLinks: true,
    width: 0,
    from: '',
    until: '',
    assetRoot: '',
};

// Nothing set: every export option is the kernel's default.
const EXPORT_SETTINGS: ExportSettings = { cliPath: 'nowline', width: 0 };

const ROADMAP = `nowline v1

roadmap plan "Plan" start:2026-02-02 scale:1w

swimlane build "Build"
  item design "Design" duration:1w
  item ship "Ship" duration:2w
`;

let dir: string;

beforeAll(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nowline-export-'));
    // The kernel loads `resvg.wasm` from the extension's dist/; point it at
    // the package's copy so PNG renders without a build.
    const require = createRequire(import.meta.url);
    const wasm = path.join(path.dirname(require.resolve('@resvg/resvg-wasm')), 'index_bg.wasm');
    await fs.copyFile(wasm, path.join(dir, 'resvg.wasm'));
    initExportRuntime(dir);
});

afterAll(async () => {
    _resetWasmInit();
    await fs.rm(dir, { recursive: true, force: true });
});

function resolve(ctx: Partial<ResolveContext> & { settings?: Partial<PreviewSettings> }) {
    return resolvePreviewOptions({
        rc: {},
        vscodeLanguage: 'en',
        isDarkTheme: false,
        ...ctx,
        settings: { ...SETTINGS, ...ctx.settings },
    });
}

async function exportAs(
    format: 'svg' | 'png' | 'pdf' | 'pptx',
    source: Partial<ExportSource> & Pick<ExportSource, 'options'>,
    settings: ExportSettings = EXPORT_SETTINGS,
    rc: Parameters<typeof resolveExportOptions>[0]['rc'] = {},
): Promise<string | Uint8Array> {
    const exportOptions: ResolvedExportOptions = resolveExportOptions({ settings, rc });
    const { rendered } = await exportInProcess(
        { text: ROADMAP, sourcePath: path.join(dir, 'plan.nowline'), ...source },
        format,
        settings,
        exportOptions,
    );
    return rendered;
}

describe('export matches the preview: theme', () => {
    it('exports dark for an rc theme of dark, a setting of auto and a light editor', async () => {
        const options = resolve({ rc: { theme: 'dark' }, isDarkTheme: false });
        expect(options.theme).toBe('dark');

        const saved = await exportAs('svg', { options });
        const dark = await exportAs('svg', { options: resolve({ settings: { theme: 'dark' } }) });
        const light = await exportAs('svg', { options: resolve({}) });
        expect(saved).toBe(dark);
        expect(saved).not.toBe(light);
    });
});

describe('export matches the preview: the default now-line date', () => {
    // 11:00 UTC on Feb 9: already Feb 10 at +14:00, still Feb 8 at -12:00.
    const instant = new Date('2026-02-09T11:00:00Z');

    afterEach(() => {
        vi.useRealTimers();
    });

    function resolveAt(timezone: string) {
        vi.useFakeTimers({ now: instant, toFake: ['Date'] });
        try {
            return resolve({ settings: { timezone } });
        } finally {
            vi.useRealTimers();
        }
    }

    it('moves the export to the day a +14:00 timezone gives the preview', async () => {
        const options = resolveAt('+14:00');
        expect(options.today).toEqual(new Date(Date.UTC(2026, 1, 10)));

        const saved = await exportAs('svg', { options });
        const pinned = await exportAs('svg', {
            options: resolve({ settings: { now: '2026-02-10' } }),
        });
        const behind = await exportAs('svg', { options: resolveAt('-12:00') });
        expect(saved).toBe(pinned);
        expect(saved).not.toBe(behind);
    });
});

/**
 * The config file for a roadmap in `workspaceFolder`, as the extension finds
 * it, with the user directory and home pointed at an empty directory.
 */
function lookUp(sourcePath: string, workspaceFolder: string) {
    const home = path.join(dir, 'home');
    return lookUpConfig({
        sourcePath,
        workspaceFolder,
        homedir: home,
        env: { XDG_CONFIG_HOME: path.join(home, '.config') },
    });
}

describe('export matches the preview: workspace config file', () => {
    it('applies a workspace .config/nowline.yaml theme to the preview and the export', async () => {
        const project = path.join(dir, 'themed');
        await fs.mkdir(path.join(project, '.config'), { recursive: true });
        await fs.mkdir(path.join(project, 'plans'), { recursive: true });
        await fs.writeFile(path.join(project, '.config', 'nowline.yaml'), 'theme: dark\n');
        const sourcePath = path.join(project, 'plans', 'plan.nowline');

        const found = await lookUp(sourcePath, project);
        expect(found.notices).toEqual([]);
        const options = resolve({ rc: found.config, rcPath: found.configPath });
        expect(options.theme).toBe('dark');

        const fromFile = await exportAs('svg', { sourcePath, options });
        const fromSetting = await exportAs('svg', {
            sourcePath,
            options: resolve({ settings: { theme: 'dark' } }),
        });
        const plain = await exportAs('svg', { sourcePath, options: resolve({}) });
        expect(fromFile).toBe(fromSetting);
        expect(fromFile).not.toBe(plain);
    });
});

describe('export matches the preview: asset root', () => {
    it('finds a logo under the config asset-root in a PNG (Save, copy fallback)', async () => {
        const project = path.join(dir, 'project');
        const brand = path.join(project, 'brand');
        await fs.mkdir(path.join(project, 'plans'), { recursive: true });
        await fs.mkdir(path.join(project, '.config'), { recursive: true });
        await fs.mkdir(brand, { recursive: true });
        // Relative to the project root (the folder holding `.config`), not
        // to `.config` or the roadmap's directory.
        await fs.writeFile(path.join(project, '.config', 'nowline.yaml'), 'asset-root: brand\n');
        await fs.writeFile(
            path.join(brand, 'logo.svg'),
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 10"><rect width="40" height="10" fill="#c00"/></svg>',
        );
        const sourcePath = path.join(project, 'plans', 'plan.nowline');
        const text = ROADMAP.replace('scale:1w', 'scale:1w logo:"logo.svg"');

        const found = await lookUp(sourcePath, project);
        const options = resolve({
            rc: found.config,
            rcPath: found.configPath,
            configRoot: found.root,
        });
        expect(options.assetRoot).toBe(brand);

        const fallback = await exportAs('png', { text, sourcePath, options });
        const fromSetting = await exportAs('png', {
            text,
            sourcePath,
            options: resolve({ settings: { assetRoot: brand } }),
        });
        const withoutLogo = await exportAs('png', { text, sourcePath, options: resolve({}) });
        expect(fallback).toEqual(fromSetting);
        expect(fallback).not.toEqual(withoutLogo);
    });
});

describe('export matches the preview: text', () => {
    it('saves the editor text, not the file on disk', async () => {
        const sourcePath = path.join(dir, 'edited.nowline');
        await fs.writeFile(sourcePath, ROADMAP.replace('"Plan"', '"On disk"'));
        const text = ROADMAP.replace('"Plan"', '"Unsaved"');

        const saved = await exportAs('svg', { text, sourcePath, options: resolve({}) });
        expect(saved).toContain('Unsaved');
        expect(saved).not.toContain('On disk');
    });

    it('exports an untitled document, which has no file', async () => {
        const saved = await exportAs('svg', { sourcePath: 'Untitled-1', options: resolve({}) });
        expect(saved).toContain('Plan');
    });
});

// PNG width is the IHDR's big-endian uint32 at byte 16.
const pngWidth = (bytes: Uint8Array): number =>
    Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).readUInt32BE(16);

describe('export matches the CLI: PNG scale', () => {
    it('renders at the SVG size when png.scale is untouched, and scales when it is set', async () => {
        const options = resolve({});
        const svg = (await exportAs('svg', { options })) as string;
        const svgWidth = Number(/<svg[^>]*\swidth="([\d.]+)"/.exec(svg)?.[1]);
        expect(svgWidth).toBeGreaterThan(0);

        const unset = (await exportAs('png', { options })) as Uint8Array;
        expect(pngWidth(unset)).toBe(svgWidth);

        const doubled = (await exportAs(
            'png',
            { options },
            { ...EXPORT_SETTINGS, pngScale: 2 },
        )) as Uint8Array;
        expect(pngWidth(doubled)).toBe(svgWidth * 2);
    });
});

describe('export reads the export-only config file keys', () => {
    it('applies an rc pdf: page-size that no setting overrides, as `--page-size` does', async () => {
        const options = resolve({});
        const letter = (await exportAs('pdf', { options })) as Uint8Array;
        const fromRc = (await exportAs('pdf', { options }, EXPORT_SETTINGS, {
            pdf: { 'page-size': 'a4' },
        })) as Uint8Array;
        const fromSetting = (await exportAs(
            'pdf',
            { options },
            { ...EXPORT_SETTINGS, pdfPageSize: 'a4' },
        )) as Uint8Array;
        expect(Buffer.from(fromRc)).toEqual(Buffer.from(fromSetting));
        expect(Buffer.from(fromRc)).not.toEqual(Buffer.from(letter));
    });

    it('lets a setting win over the rc', async () => {
        const options = resolve({});
        const settingWins = (await exportAs(
            'pdf',
            { options },
            { ...EXPORT_SETTINGS, pdfPageSize: 'letter' },
            { pdf: { 'page-size': 'a4' } },
        )) as Uint8Array;
        const letter = (await exportAs('pdf', { options })) as Uint8Array;
        expect(Buffer.from(settingWins)).toEqual(Buffer.from(letter));
    });

    it('sizes a pptx slide from the rc pptx: block, never the pdf: block', async () => {
        const options = resolve({});
        const widescreen = (await exportAs('pptx', { options })) as Uint8Array;
        const fromPptx = (await exportAs('pptx', { options }, EXPORT_SETTINGS, {
            pptx: { 'page-size': '10x7.5in' },
        })) as Uint8Array;
        const fromSetting = (await exportAs(
            'pptx',
            { options },
            { ...EXPORT_SETTINGS, pptxPageSize: '10x7.5in' },
        )) as Uint8Array;
        const fromPdf = (await exportAs('pptx', { options }, EXPORT_SETTINGS, {
            pdf: { 'page-size': '10x7.5in', orientation: 'portrait', margin: '1in' },
        })) as Uint8Array;
        expect(Buffer.from(fromPptx)).toEqual(Buffer.from(fromSetting));
        expect(Buffer.from(fromPptx)).not.toEqual(Buffer.from(widescreen));
        expect(Buffer.from(fromPdf)).toEqual(Buffer.from(widescreen));
    });

    it('splits a tall roadmap onto several PDF pages for pdf: pages: auto or the setting', async () => {
        // Tall enough to split as a letter PDF at the 6 pt floor.
        const text = await fs.readFile(
            new URL('../../../tests/size-and-capacity.nowline', import.meta.url),
            'utf-8',
        );
        const options = resolve({ settings: { now: '2026-02-09' } });
        const pages = (pdf: string | Uint8Array) =>
            Buffer.from(pdf)
                .toString('latin1')
                .match(/\/Type\s*\/Page(?![A-Za-z])/g)?.length;
        const one = await exportAs('pdf', { options, text });
        const fromRc = await exportAs('pdf', { options, text }, EXPORT_SETTINGS, {
            pdf: { pages: 'auto' },
        });
        const fromSetting = await exportAs(
            'pdf',
            { options, text },
            {
                ...EXPORT_SETTINGS,
                pdfPages: 'auto',
            },
        );
        expect(pages(one)).toBe(1);
        expect(pages(fromRc)).toBe(2);
        expect(Buffer.from(fromSetting)).toEqual(Buffer.from(fromRc));
    });

    describe('the text-size floor', () => {
        const slides = (pptx: string | Uint8Array) =>
            new Set(
                [
                    ...Buffer.from(pptx)
                        .toString('latin1')
                        .matchAll(/ppt\/slides\/slide(\d+)\.xml/g),
                ].map((m) => m[1]),
            ).size;
        const pages = (pdf: string | Uint8Array) =>
            Buffer.from(pdf)
                .toString('latin1')
                .match(/\/Type\s*\/Page(?![A-Za-z])/g)?.length ?? 0;
        const tall = () =>
            fs.readFile(new URL('../../../tests/paged-tall.nowline', import.meta.url), 'utf-8');

        it('reads nowline.export.pptx.minTextSize and the rc pptx: min-text-size', async () => {
            const text = await tall();
            const options = resolve({ settings: { now: '2026-01-05' } });
            const base = await exportAs('pptx', { options, text });
            const fromSetting = await exportAs(
                'pptx',
                { options, text },
                {
                    ...EXPORT_SETTINGS,
                    pptxMinTextSize: 10,
                },
            );
            const fromRc = await exportAs('pptx', { options, text }, EXPORT_SETTINGS, {
                pptx: { 'min-text-size': 10 },
            });
            expect(slides(fromSetting)).toBeGreaterThan(slides(base));
            expect(Buffer.from(fromRc)).toEqual(Buffer.from(fromSetting));
            // The setting wins over the rc.
            const both = await exportAs(
                'pptx',
                { options, text },
                { ...EXPORT_SETTINGS, pptxMinTextSize: 10 },
                { pptx: { 'min-text-size': 2 } },
            );
            expect(Buffer.from(both)).toEqual(Buffer.from(fromSetting));
            // The pdf setting never moves a pptx export.
            const pdfOnly = await exportAs(
                'pptx',
                { options, text },
                {
                    ...EXPORT_SETTINGS,
                    pdfMinTextSize: 10,
                },
            );
            expect(Buffer.from(pdfOnly)).toEqual(Buffer.from(base));
        });

        it('reads nowline.export.pdf.minTextSize with pages auto, and leaves one page alone', async () => {
            const text = await tall();
            const options = resolve({ settings: { now: '2026-01-05' } });
            const auto = { ...EXPORT_SETTINGS, pdfPages: 'auto' };
            const base = await exportAs('pdf', { options, text }, auto);
            const raised = await exportAs(
                'pdf',
                { options, text },
                { ...auto, pdfMinTextSize: 12 },
            );
            expect(pages(raised)).toBeGreaterThan(pages(base));
            // A floor with one page is a stored preference: unused, not an error.
            const one = await exportAs('pdf', { options, text });
            const oneWithFloor = await exportAs(
                'pdf',
                { options, text },
                {
                    ...EXPORT_SETTINGS,
                    pdfMinTextSize: 12,
                },
            );
            expect(Buffer.from(oneWithFloor)).toEqual(Buffer.from(one));
        });
    });

    it('sizes a PDF page from the pdf: block, never the pptx: block', async () => {
        const options = resolve({});
        const letter = (await exportAs('pdf', { options })) as Uint8Array;
        const fromPptx = (await exportAs('pdf', { options }, EXPORT_SETTINGS, {
            pptx: { 'page-size': 'a4', margin: '1in' },
        })) as Uint8Array;
        expect(Buffer.from(fromPptx)).toEqual(Buffer.from(letter));
    });
});
