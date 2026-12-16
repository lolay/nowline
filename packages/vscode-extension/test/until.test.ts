// `nowline.preview.until` stops the preview and the drawn exports at a date
// (specs/render-cutoff.md D7). The preview draws the cut roadmap; a date
// before the roadmap's start is reported beside the whole roadmap; the
// in-process export cuts the drawn formats and leaves the others alone.

import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ExportSettings } from '../src/export/export-options.js';
import { resolveExportOptions } from '../src/export/export-options.js';
import { exportInProcess } from '../src/export/in-process.js';
import { renderDocument } from '../src/preview/render-pipeline.js';

const ROADMAP = `nowline v1

roadmap plan "Plan" start:2026-01-05 scale:1w

swimlane build "Build"
  item a "First" duration:4w
  item b "Second" duration:4w after:a
  item c "Third" duration:4w after:b
`;

const SETTINGS: ExportSettings = { cliPath: 'nowline', width: 0 };
const TODAY = new Date(Date.UTC(2026, 0, 12));
const CUT = new Date(Date.UTC(2026, 1, 6));
const BEFORE = new Date(Date.UTC(2025, 11, 1));

let dir: string;
let file: string;

beforeAll(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nowline-until-'));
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

function preview(until?: Date) {
    return renderDocument({ text: ROADMAP, fsPath: file, today: TODAY, until });
}

describe('the preview with until', () => {
    it('draws the roadmap cut at the date', async () => {
        const full = await preview();
        const cut = await preview(CUT);
        if (full.kind !== 'svg' || cut.kind !== 'svg') throw new Error('expected svg');
        expect(widthOf(cut.svg)).toBeLessThan(widthOf(full.svg));
        expect(cut.svg).toContain('First');
        expect(cut.svg).not.toContain('Third');
        expect(cut.warnings ?? []).toEqual([]);
    });

    it('draws the whole roadmap with a problem row for a date before its start', async () => {
        const full = await preview();
        const outcome = await preview(BEFORE);
        if (full.kind !== 'svg' || outcome.kind !== 'svg') throw new Error('expected svg');
        expect(outcome.svg).toBe(full.svg);
        expect(outcome.warnings).toHaveLength(1);
        expect(outcome.warnings?.[0]).toMatchObject({ severity: 'warning' });
        expect(outcome.warnings?.[0]?.message).toContain(
            "The cutoff 2025-12-01 is before the roadmap's start, 2026-01-05",
        );
        expect(outcome.warnings?.[0]?.message).toContain('shows the whole roadmap instead');
    });
});

describe('the in-process export with until', () => {
    async function exportAs(format: 'svg' | 'html' | 'xlsx', until?: Date) {
        const source = {
            text: ROADMAP,
            sourcePath: file,
            options: {
                theme: 'light' as const,
                today: TODAY,
                locale: undefined,
                width: undefined,
                nonWorking: undefined,
                until,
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

    it('cuts the drawn formats', async () => {
        const full = (await exportAs('svg')) as string;
        const cut = (await exportAs('svg', CUT)) as string;
        expect(widthOf(cut)).toBeLessThan(widthOf(full));
        expect(await exportAs('html', CUT)).not.toBe(await exportAs('html'));
    });

    it('leaves a format that carries the schedule alone, instead of refusing the cutoff', async () => {
        const full = (await exportAs('xlsx')) as Uint8Array;
        const withUntil = (await exportAs('xlsx', CUT)) as Uint8Array;
        expect(Buffer.from(withUntil).equals(Buffer.from(full))).toBe(true);
    });

    it('fails for a date before the roadmap start, naming both dates', async () => {
        await expect(exportAs('svg', BEFORE)).rejects.toThrow(
            /2025-12-01 is before the roadmap's start, 2026-01-05/,
        );
    });
});
