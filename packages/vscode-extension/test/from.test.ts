// `nowline.preview.from` starts the preview and the drawn exports at a date
// (specs/render-from.md D9, D10). The preview draws the window; a date after
// the roadmap's end or after `until` is a warning beside the whole roadmap when
// it comes from a setting, and an error when the reader picked it; the in-process export starts the drawn formats and leaves the
// others alone.

import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ExportSettings } from '../src/export/export-options.js';
import { resolveExportOptions } from '../src/export/export-options.js';
import { exportInProcess } from '../src/export/in-process.js';
import { type RenderInputs, renderDocument } from '../src/preview/render-pipeline.js';

const ROADMAP = `nowline v1

roadmap plan "Plan" start:2026-01-05 scale:1w

swimlane build "Build"
  item a "First" duration:4w
  item b "Second" duration:4w after:a
  item c "Third" duration:4w after:b
`;

const SETTINGS: ExportSettings = { cliPath: 'nowline', width: 0 };
const TODAY = new Date(Date.UTC(2026, 0, 12));
const FROM = new Date(Date.UTC(2026, 1, 9));
const UNTIL = new Date(Date.UTC(2026, 2, 6));
const AFTER_END = new Date(Date.UTC(2030, 0, 1));

let dir: string;
let file: string;

beforeAll(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nowline-from-'));
    file = path.join(dir, 'plan.nowline');
});

afterAll(async () => {
    await fs.rm(dir, { recursive: true, force: true });
});

function widthOf(svg: string): number {
    const match = /<svg[^>]*\swidth="([\d.]+)"/.exec(svg);
    if (!match) throw new Error('no svg width');
    return Number(match[1]);
}

function preview(window: Partial<RenderInputs> = {}) {
    return renderDocument({ text: ROADMAP, fsPath: file, today: TODAY, ...window });
}

describe('the preview with from', () => {
    it('draws the roadmap from the date', async () => {
        const full = await preview();
        const cut = await preview({ from: FROM });
        if (full.kind !== 'svg' || cut.kind !== 'svg') throw new Error('expected svg');
        expect(widthOf(cut.svg)).toBeLessThan(widthOf(full.svg));
        expect(cut.svg).toContain('data-cut="left"');
        expect(cut.svg).not.toContain('First');
        expect(cut.svg).toContain('Third');
        expect(cut.warnings ?? []).toEqual([]);
    });

    it('draws a window with until', async () => {
        const outcome = await preview({ from: FROM, until: UNTIL });
        if (outcome.kind !== 'svg') throw new Error('expected svg');
        expect(outcome.svg).toContain('data-cut="left"');
        expect(outcome.svg).toContain('data-cut="right"');
    });

    it('changes nothing for a date on or before the roadmap start', async () => {
        const full = await preview();
        const early = await preview({ from: new Date(Date.UTC(2025, 11, 1)) });
        if (full.kind !== 'svg' || early.kind !== 'svg') throw new Error('expected svg');
        expect(early.svg).toBe(full.svg);
        expect(early.warnings ?? []).toEqual([]);
    });

    it('warns and draws the whole roadmap for a setting after the roadmap end', async () => {
        const full = await preview();
        const outcome = await preview({ from: AFTER_END, fromSource: 'setting' });
        if (full.kind !== 'svg' || outcome.kind !== 'svg') throw new Error('expected svg');
        expect(outcome.svg).toBe(full.svg);
        expect(outcome.warnings).toHaveLength(1);
        expect(outcome.warnings?.[0]).toMatchObject({
            severity: 'warning',
            code: 'invalid-option',
        });
        const message = outcome.warnings?.[0]?.message ?? '';
        expect(message).toContain('2030-01-01');
        expect(message).toContain('(nowline.preview.from)');
        expect(message).toContain('The preview shows the whole roadmap instead.');
    });

    it('names the config file when the date came from it', async () => {
        const outcome = await preview({
            from: AFTER_END,
            fromSource: 'config',
            configPath: '/repo/.config/nowline.yaml',
        });
        if (outcome.kind !== 'svg') throw new Error('expected svg');
        const [row] = outcome.warnings ?? [];
        expect(row?.message).toContain('(config from in /repo/.config/nowline.yaml)');
        expect(row?.message).not.toContain('nowline.preview');
        expect(row?.file).toBe('/repo/.config/nowline.yaml');
    });

    it('warns and draws the whole roadmap for a setting after until', async () => {
        const full = await preview();
        const outcome = await preview({
            from: UNTIL,
            until: FROM,
            fromSource: 'setting',
            untilSource: 'setting',
        });
        if (full.kind !== 'svg' || outcome.kind !== 'svg') throw new Error('expected svg');
        expect(outcome.svg).toBe(full.svg);
        const message = outcome.warnings?.[0]?.message ?? '';
        expect(message).toContain('(nowline.preview.from and nowline.preview.until)');
        expect(message).toContain('The preview shows the whole roadmap instead.');
    });

    it('keeps a toolbar Until when only the From setting is refused', async () => {
        const outcome = await preview({
            from: UNTIL,
            until: FROM,
            toolbarUntil: true,
            fromSource: 'setting',
        });
        if (outcome.kind !== 'svg') throw new Error('expected svg');
        expect(outcome.svg).toContain('data-cut="right"');
        expect(outcome.svg).not.toContain('data-cut="left"');
        const message = outcome.warnings?.[0]?.message ?? '';
        expect(message).toContain("The preview starts at the roadmap's start instead.");
    });

    it('is an error row for a From the reader picked in the toolbar', async () => {
        const outcome = await preview({ from: AFTER_END, toolbarFrom: true });
        if (outcome.kind !== 'diagnostics') throw new Error('expected diagnostics');
        expect(outcome.rows).toHaveLength(1);
        expect(outcome.rows[0]).toMatchObject({
            severity: 'error',
            code: 'start-bound-after-end',
        });
        expect(outcome.rows[0]?.message).toContain('2030-01-01');
        expect(outcome.rows[0]?.message).not.toContain('nowline.preview');
    });

    it('is an error row for a toolbar From after an Until from a setting, naming the setting', async () => {
        const outcome = await preview({
            from: UNTIL,
            until: FROM,
            toolbarFrom: true,
            untilSource: 'setting',
        });
        if (outcome.kind !== 'diagnostics') throw new Error('expected diagnostics');
        expect(outcome.rows[0]).toMatchObject({
            severity: 'error',
            code: 'start-bound-after-cutoff',
        });
        expect(outcome.rows[0]?.message).toContain('(nowline.preview.until)');
        expect(outcome.rows[0]?.message).not.toContain('nowline.preview.from');
    });

    it('words an Until fallback for the rest of the roadmap when From is in effect', async () => {
        const outcome = await preview({
            from: new Date(Date.UTC(2025, 4, 1)),
            until: new Date(Date.UTC(2025, 5, 1)),
            untilSource: 'setting',
        });
        if (outcome.kind !== 'svg') throw new Error('expected svg');
        const message = outcome.warnings?.[0]?.message ?? '';
        expect(message).toContain("The preview ends at the roadmap's end instead.");
        expect(message).not.toContain('whole roadmap');
    });
});

describe('the in-process export with from', () => {
    async function exportAs(format: 'svg' | 'html' | 'xlsx', from?: Date) {
        const source = {
            text: ROADMAP,
            sourcePath: file,
            options: {
                theme: 'light' as const,
                today: TODAY,
                locale: undefined,
                width: undefined,
                nonWorking: undefined,
                from,
                until: undefined,
                showLinks: true,
                strict: false,
                assetRoot: undefined,
                problems: [],
            },
        };
        const { rendered } = await exportInProcess(
            source,
            format,
            SETTINGS,
            resolveExportOptions({ settings: SETTINGS, rc: {} }),
        );
        return rendered;
    }

    it('starts the drawn formats at the date', async () => {
        const full = (await exportAs('svg')) as string;
        const cut = (await exportAs('svg', FROM)) as string;
        expect(widthOf(cut)).toBeLessThan(widthOf(full));
        expect(await exportAs('html', FROM)).not.toBe(await exportAs('html'));
    });

    it('leaves a format that carries the schedule alone, instead of refusing the bound', async () => {
        const full = (await exportAs('xlsx')) as Uint8Array;
        const withFrom = (await exportAs('xlsx', FROM)) as Uint8Array;
        expect(Buffer.from(withFrom).equals(Buffer.from(full))).toBe(true);
    });

    it('fails for a date after the roadmap end, naming both dates', async () => {
        await expect(exportAs('svg', AFTER_END)).rejects.toThrow(
            /2030-01-01 is after the roadmap's end/,
        );
    });
});
