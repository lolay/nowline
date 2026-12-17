// The preview toolbar's From and Until rows (specs/render-from.md D10): the
// reader's choice is the panel's own override on top of `nowline.preview.from`
// and `until` and the config file's; a Clear is a `null`, which beats a setting;
// it never writes a setting; Export... uses the window on screen; and a window
// the layout refuses is an error row over the last good render, not a fallback.

import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ExportSettings } from '../src/export/export-options.js';
import { resolveExportOptions } from '../src/export/export-options.js';
import type { ExportSource } from '../src/export/export-source.js';
import { buildCliArgs, EXPORT_TARGETS } from '../src/export/export-targets.js';
import { exportInProcess } from '../src/export/in-process.js';
import {
    parseToolbarBound,
    type ResolveContext,
    resolvePreviewOptions,
    resolveWindowBaseline,
} from '../src/preview/option-resolver.js';
import type { PreviewSettings, ToolbarOverrides } from '../src/preview/preview-panel.js';
import { renderDocument } from '../src/preview/render-pipeline.js';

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

const ROADMAP = `nowline v1

roadmap plan "Plan" start:2026-01-05 scale:1w

swimlane build "Build"
  item a "First" duration:4w
  item b "Second" duration:4w after:a
  item c "Third" duration:4w after:b
`;

const EXPORT_SETTINGS: ExportSettings = { cliPath: 'nowline', width: 0 };
const TODAY = new Date(Date.UTC(2026, 0, 12));
const utc = (iso: string): Date => new Date(`${iso}T00:00:00Z`);

function ctx(
    settings: Partial<PreviewSettings> = {},
    toolbar: ToolbarOverrides | undefined = undefined,
    rc: Record<string, unknown> = {},
): ResolveContext {
    return {
        settings: { ...SETTINGS, ...settings },
        rc,
        vscodeLanguage: 'en',
        isDarkTheme: false,
        toolbarOverrides: toolbar,
    };
}

let dir: string;
let file: string;

beforeAll(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nowline-window-controls-'));
    file = path.join(dir, 'plan.nowline');
});

afterAll(async () => {
    await fs.rm(dir, { recursive: true, force: true });
});

describe('the toolbar window over the settings', () => {
    it('defers to the setting and the config file when the reader chose nothing', () => {
        expect(resolvePreviewOptions(ctx({ from: '2026-02-09' })).from).toEqual(utc('2026-02-09'));
        expect(resolvePreviewOptions(ctx({}, {}, { until: '2026-03-06' })).until).toEqual(
            utc('2026-03-06'),
        );
    });

    it("lets the reader's date win over the setting and the config file", () => {
        const options = resolvePreviewOptions(
            ctx(
                { from: '2026-02-09', until: '2026-03-06' },
                { from: utc('2026-02-16'), until: utc('2026-03-13') },
                { from: '2026-02-02', until: '2026-03-02' },
            ),
        );
        expect(options.from).toEqual(utc('2026-02-16'));
        expect(options.until).toEqual(utc('2026-03-13'));
        expect(options.fromCleared).toBeUndefined();
    });

    it('lets Clear (null) beat a setting and the config file, and records it', () => {
        const options = resolvePreviewOptions(
            ctx({ from: '2026-02-09' }, { from: null }, { until: '2026-03-06' }),
        );
        expect(options.from).toBeUndefined();
        expect(options.fromCleared).toBe(true);
        // Until had no override: the config file's still applies.
        expect(options.until).toEqual(utc('2026-03-06'));
        expect(options.untilCleared).toBeUndefined();
    });

    it('reports the settings and the config file as the baseline, whatever the reader chose', () => {
        const toolbar = { from: utc('2026-02-16'), until: null };
        expect(
            resolveWindowBaseline(ctx({ from: '2026-02-09' }, toolbar, { until: '2026-03-06' })),
        ).toEqual({ from: '2026-02-09', until: '2026-03-06' });
        expect(resolveWindowBaseline(ctx())).toEqual({ from: null, until: null });
    });

    it('reads a webview message into a Date, a Clear, or nothing', () => {
        expect(parseToolbarBound('2026-02-16')).toEqual(utc('2026-02-16'));
        expect(parseToolbarBound(null)).toBeNull();
        expect(parseToolbarBound(undefined)).toBeUndefined();
        // A date that names no real day is dropped like any malformed value.
        expect(parseToolbarBound('2026-02-30')).toBeUndefined();
        expect(parseToolbarBound('soon')).toBeUndefined();
    });
});

describe('Export... uses the window on screen', () => {
    function source(toolbar: ToolbarOverrides | undefined, settings?: Partial<PreviewSettings>) {
        const options = resolvePreviewOptions({ ...ctx(settings, toolbar), isDarkTheme: false });
        return { text: ROADMAP, sourcePath: file, options: { ...options, today: TODAY } };
    }

    async function exportSvg(src: ExportSource): Promise<string> {
        const result = await exportInProcess(
            src,
            'svg',
            EXPORT_SETTINGS,
            resolveExportOptions({ settings: EXPORT_SETTINGS, rc: {} }),
        );
        return result.rendered as string;
    }

    it("exports the reader's window, not the setting's", async () => {
        const svg = await exportSvg(source({ from: utc('2026-02-16') }, { from: '2026-01-26' }));
        expect(svg).toContain('data-cut="left"');
        // The setting alone draws a different window, so the reader's date is what ran.
        const settingOnly = await exportSvg(source(undefined, { from: '2026-01-26' }));
        expect(svg).not.toBe(settingOnly);
    });

    it('exports with no start bound once the reader cleared the setting', async () => {
        const cleared = await exportSvg(source({ from: null }, { from: '2026-02-16' }));
        const whole = await exportSvg(source(undefined));
        expect(cleared).not.toContain('data-cut="left"');
        expect(cleared).toBe(whole);
    });

    it('tells an external CLI to clear a bound the reader cleared', () => {
        const svg = EXPORT_TARGETS.find((t) => t.format === 'svg');
        if (!svg) throw new Error('no svg target');
        const options = resolvePreviewOptions(
            ctx({}, { from: null, until: utc('2026-03-06') }, { from: '2026-02-02' }),
        );
        const args = buildCliArgs(svg, 'plan.nowline', 'out.svg', EXPORT_SETTINGS, options);
        expect(args).toEqual(expect.arrayContaining(['--from', '-']));
        expect(args).toEqual(expect.arrayContaining(['--until', '2026-03-06']));
        // Not cleared, not set: nothing is passed, so the config file applies.
        const untouched = buildCliArgs(
            svg,
            'plan.nowline',
            'out.svg',
            EXPORT_SETTINGS,
            resolvePreviewOptions(ctx()),
        );
        expect(untouched).not.toContain('--from');
        expect(untouched).not.toContain('--until');
    });
});

describe('an invalid window from the toolbar', () => {
    const render = (window: {
        from?: Date;
        until?: Date;
        toolbarFrom?: boolean;
        toolbarUntil?: boolean;
        fromSource?: 'setting' | 'config';
    }) => renderDocument({ text: ROADMAP, fsPath: file, today: TODAY, ...window });

    it('is an error row for a cutoff before the start, where a setting falls back to the whole roadmap', async () => {
        const before = { until: utc('2025-06-01') };
        const fromSetting = await render(before);
        expect(fromSetting.kind).toBe('svg');
        if (fromSetting.kind === 'svg') {
            expect(fromSetting.warnings?.[0]?.code).toBe('invalid-option');
        }

        const fromToolbar = await render({ ...before, toolbarUntil: true });
        expect(fromToolbar.kind).toBe('diagnostics');
        if (fromToolbar.kind === 'diagnostics') {
            expect(fromToolbar.rows[0]?.severity).toBe('error');
            // The code the shell marks the Until row by.
            expect(fromToolbar.rows[0]?.code).toBe('cutoff-before-start');
        }
    });

    it('keeps the warning for a cutoff from a setting when the reader picked only From', async () => {
        const outcome = await render({
            from: utc('2025-05-01'),
            until: utc('2025-06-01'),
            toolbarFrom: true,
        });
        expect(outcome.kind).toBe('svg');
        if (outcome.kind === 'svg') {
            expect(outcome.warnings?.[0]?.code).toBe('invalid-option');
        }
    });

    it('is a warning for a start bound after the cutoff from a setting, an error from the toolbar', async () => {
        const window = { from: utc('2026-03-02'), until: utc('2026-02-02') };
        const fromSetting = await render({
            ...window,
            fromSource: 'setting',
        });
        expect(fromSetting.kind).toBe('svg');
        if (fromSetting.kind === 'svg') {
            expect(fromSetting.warnings?.[0]?.code).toBe('invalid-option');
            expect(fromSetting.warnings?.[0]?.message).toContain('nowline.preview.from');
        }
        const fromToolbar = await render({ ...window, toolbarFrom: true });
        if (fromToolbar.kind !== 'diagnostics') throw new Error('expected diagnostics');
        expect(fromToolbar.rows[0]?.code).toBe('start-bound-after-cutoff');
        expect(fromToolbar.rows[0]?.message).not.toContain('nowline.preview');
    });

    it('is an error row for a start bound after the roadmap end', async () => {
        const outcome = await render({ from: utc('2030-01-01'), toolbarFrom: true });
        if (outcome.kind !== 'diagnostics') throw new Error('expected diagnostics');
        expect(outcome.rows[0]?.code).toBe('start-bound-after-end');
    });

    it('is a warning for a start bound after the roadmap end from a setting', async () => {
        const outcome = await render({ from: utc('2030-01-01'), fromSource: 'setting' });
        expect(outcome.kind).toBe('svg');
        if (outcome.kind === 'svg') {
            expect(outcome.warnings?.[0]?.code).toBe('invalid-option');
        }
    });
});
