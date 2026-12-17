// Sample-snapshot harness for byte-stable validation across the m2.5
// layout-engine refactor.
//
// `renderSampleSvg` runs the full production pipeline (parse → resolve
// → layoutRoadmap → renderSvg) on a `examples/*.nowline` or `tests/*.nowline`
// file with a
// fixed `today` so the output stays deterministic. The accompanying
// `snapshot.test.ts` writes the SVG to `test/__snapshots__/` on first
// run and asserts byte-equality on every subsequent run; refactors that
// preserve behavior pass without touching the snapshot files.
//
// To intentionally update the baselines (e.g. after a deliberate
// visual change), set `UPDATE_LAYOUT_SNAPSHOTS=1` and re-run the suite.

import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import {
    createNowlineServices,
    type NowlineFile,
    type NowlineServices,
    resolveIncludes,
} from '@nowline/core';
import {
    type LayoutOptions,
    layoutRoadmap,
    type PositionedRoadmap,
    type ThemeName,
} from '@nowline/layout';
import { renderSvg } from '@nowline/renderer';
import { URI } from 'langium';

let cached:
    | { shared: ReturnType<typeof createNowlineServices>['shared']; Nowline: NowlineServices }
    | undefined;

function getServices() {
    if (!cached) {
        cached = createNowlineServices();
    }
    return cached;
}

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..', '..');
const EXAMPLES_DIR = path.join(REPO_ROOT, 'examples');
const TESTS_DIR = path.join(REPO_ROOT, 'tests');

export const SNAPSHOT_DIR = path.join(import.meta.dirname, '__snapshots__');

/**
 * Fixed "today" for snapshot rendering. Aligned with the canonical
 * `now: 2026-02-09` used by `scripts/render-samples.mjs` and
 * `scripts/render-tests.mjs` so the snapshot output matches what
 * `pnpm render` produces in `examples/<slug>.svg`.
 */
export const FIXED_TODAY = new Date(Date.UTC(2026, 1, 9));

export interface SampleSpec {
    /** Snapshot file name (without extension). */
    name: string;
    /** Basename of the `.nowline` source under `dir`. */
    sourceFile: string;
    /** `examples` (default) or `tests` — root for `sourceFile`. */
    dir?: 'examples' | 'tests';
    /** Theme to render with. */
    theme: ThemeName;
    /**
     * Optional locale override. Mirrors the CLI `--locale` flag — slots in
     * above the file's `nowline v1 locale:` directive. Omit to let the
     * directive (or `en-US` default) win.
     */
    locale?: string;
    /**
     * Left bound of a windowed render, as a UTC day (`YYYY-MM-DD`). Mirrors the
     * CLI `--from` flag, and takes its date from `scripts/lib/render-manifest.mjs`
     * so the snapshot and the gallery draw the same cut.
     */
    from?: string;
    /** Right bound of a windowed render (the CLI `--until`); same source of dates as `from`. */
    until?: string;
}

/** A UTC midnight from `YYYY-MM-DD`, the way the CLI reads `--from` and `--until`. */
function utcDay(iso: string): Date {
    const [y, m, d] = iso.split('-').map((n) => Number.parseInt(n, 10));
    return new Date(Date.UTC(y, m - 1, d));
}

function sourceRoot(spec: SampleSpec): string {
    return spec.dir === 'tests' ? TESTS_DIR : EXAMPLES_DIR;
}

export const SAMPLES: SampleSpec[] = [
    { name: 'minimal', sourceFile: 'minimal.nowline', theme: 'light' },
    { name: 'platform-2026', sourceFile: 'platform-2026.nowline', theme: 'light' },
    { name: 'platform-2026-dark', sourceFile: 'platform-2026.nowline', theme: 'dark' },
    { name: 'dependencies', sourceFile: 'dependencies.nowline', theme: 'light' },
    { name: 'isolate-include', sourceFile: 'isolate-include.nowline', theme: 'light' },
    {
        name: 'nested-both-headers',
        sourceFile: 'nested-both-headers.nowline',
        dir: 'tests',
        theme: 'light',
    },
    // m6: pins every shape of `capacity:` + `capacity-icon:` for items (matrix in tests/).
    { name: 'capacity-items', sourceFile: 'capacity-items.nowline', dir: 'tests', theme: 'light' },
    // `hide:` on items: each way to set it, and the parts it hides.
    { name: 'item-hide', sourceFile: 'item-hide.nowline', dir: 'tests', theme: 'light' },
    { name: 'container-hide', sourceFile: 'container-hide.nowline', dir: 'tests', theme: 'light' },
    // m7: lane-level `capacity:N` badges across the same icon matrix.
    { name: 'capacity-lanes', sourceFile: 'capacity-lanes.nowline', dir: 'tests', theme: 'light' },
    // lolay/nowline#59: titles word-wrap to two lines inside the bar before spilling right.
    {
        name: 'text-wraps-inside-bars',
        sourceFile: 'text-wraps-inside-bars.nowline',
        dir: 'tests',
        theme: 'light',
    },
    // lolay/nowline#60: an explicit `\n` in an item title is a hard line break.
    {
        name: 'title-line-breaks',
        sourceFile: 'title-line-breaks.nowline',
        dir: 'tests',
        theme: 'light',
    },
    { name: 'capacity', sourceFile: 'capacity.nowline', theme: 'light' },
    { name: 'sizing', sourceFile: 'sizing.nowline', theme: 'light' },
    // m2m localization: French sample exercises the now-pill, axis labels,
    // and quarter prefix under a non-default locale. Source file already
    // declares `locale:fr-CA` on the directive — no override needed.
    { name: 'minimal-fr', sourceFile: 'minimal.fr.nowline', theme: 'light' },
    { name: 'platform-2026-grayscale', sourceFile: 'platform-2026.nowline', theme: 'grayscale' },
    // Waves: the lean example in all three themes, plus a coarse-scale fixture
    // (gap, empty and styled waves, stacked marker rows) and an isolated region.
    { name: 'waves', sourceFile: 'waves.nowline', theme: 'light' },
    { name: 'waves-dark', sourceFile: 'waves.nowline', theme: 'dark' },
    { name: 'waves-grayscale', sourceFile: 'waves.nowline', theme: 'grayscale' },
    // Breaks (specs/break.md m3.s4): the example in the light theme and the stress fixture.
    // The only deliberate additions for the feature; no existing snapshot moves.
    { name: 'breaks', sourceFile: 'breaks.nowline', theme: 'light' },
    { name: 'break-stress', sourceFile: 'break-stress.nowline', dir: 'tests', theme: 'light' },
    { name: 'waves-coarse', sourceFile: 'waves-coarse.nowline', dir: 'tests', theme: 'light' },
    { name: 'waves-isolate', sourceFile: 'waves-isolate.nowline', dir: 'tests', theme: 'light' },
    // m2p phase 4: a business calendar drawn with `non-working:show` (shaded
    // weekend bands). The only deliberate addition to the snapshot set.
    { name: 'weekends-show', sourceFile: 'weekends-show.nowline', dir: 'tests', theme: 'light' },
    // m2p phase 5b: labelled seams and bands; the only deliberate additions.
    {
        name: 'non-working-hide',
        sourceFile: 'non-working-hide.nowline',
        dir: 'tests',
        theme: 'light',
    },
    {
        name: 'non-working-show',
        sourceFile: 'non-working-show.nowline',
        dir: 'tests',
        theme: 'light',
    },
    // Marker labels that fit on neither side grow the canvas instead of
    // falling back onto the beside header card; a deliberate addition.
    {
        name: 'marker-left-overflow',
        sourceFile: 'marker-left-overflow.nowline',
        dir: 'tests',
        theme: 'light',
    },
    // A bounded recurrence narrows a run of weeks; their labels alternate.
    {
        name: 'non-working-recurrence',
        sourceFile: 'non-working-recurrence.nowline',
        dir: 'tests',
        theme: 'light',
    },
    // Windowed renders (specs/render-cutoff.md, specs/render-from.md): the cut a bound
    // draws is pinned here, so a change to it moves bytes on purpose (r5.f51). The
    // dates are the ones `scripts/lib/render-manifest.mjs` gives the gallery.
    {
        name: 'cutoff-crossings-until',
        sourceFile: 'cutoff-crossings.nowline',
        dir: 'tests',
        theme: 'light',
        until: '2026-03-06',
    },
    {
        name: 'start-bound-crossings-from',
        sourceFile: 'start-bound-crossings.nowline',
        dir: 'tests',
        theme: 'light',
        from: '2026-02-16',
    },
    {
        name: 'cut-gap-crossings-from',
        sourceFile: 'cut-gap-crossings.nowline',
        dir: 'tests',
        theme: 'light',
        from: '2026-01-26',
    },
    {
        name: 'until-gap-crossings-until',
        sourceFile: 'until-gap-crossings.nowline',
        dir: 'tests',
        theme: 'light',
        until: '2026-01-26',
    },
];

export async function renderSampleSvg(spec: SampleSpec): Promise<string> {
    return renderSvg(await layoutSample(spec));
}

/** Parse → resolve → layout, stopping before render (for model invariants). */
export async function layoutSample(
    spec: SampleSpec,
    options: Partial<LayoutOptions> = {},
): Promise<PositionedRoadmap> {
    const { shared, Nowline } = getServices();
    const absSource = path.join(sourceRoot(spec), spec.sourceFile);
    const text = await fs.readFile(absSource, 'utf-8');
    const uri = URI.parse(`memory:///snapshot-${spec.name}.nowline`);
    const docFactory = shared.workspace.LangiumDocumentFactory;
    const doc = docFactory.fromString<NowlineFile>(text, uri);
    await shared.workspace.DocumentBuilder.build([doc], { validation: true });
    const file = doc.parseResult.value;
    const resolved = await resolveIncludes(file, absSource, { services: Nowline });

    return layoutRoadmap(file, resolved, {
        theme: spec.theme,
        today: FIXED_TODAY,
        locale: spec.locale,
        ...(spec.from ? { from: utcDay(spec.from) } : {}),
        ...(spec.until ? { until: utcDay(spec.until) } : {}),
        ...options,
    });
}

export async function readSnapshot(name: string): Promise<string | null> {
    try {
        return await fs.readFile(path.join(SNAPSHOT_DIR, `${name}.svg`), 'utf-8');
    } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw err;
    }
}

export async function writeSnapshot(name: string, svg: string): Promise<void> {
    await fs.mkdir(SNAPSHOT_DIR, { recursive: true });
    await fs.writeFile(path.join(SNAPSHOT_DIR, `${name}.svg`), svg, 'utf-8');
}

export function isUpdateMode(): boolean {
    return process.env.UPDATE_LAYOUT_SNAPSHOTS === '1';
}

/**
 * A missing baseline is written (and the test passes) only on a local run. In
 * CI a sample without its `.svg`, or a deleted baseline, must fail: a gate that
 * writes its own baseline compares nothing (r1.f30).
 */
export function mayWriteMissingBaseline(env: Record<string, string | undefined>): boolean {
    return !env.CI;
}
