// Engine A's warm start from the day schedule (specs/scheduler-unification.md
// §5, F4): every item start is floored by engine C's start, and the wave
// barrier driver starts from C's `S_k`, both projected to px. C is a lower
// bound of A (`schedule-lower-bound.test.ts`), so the passes reach the same
// least fixpoint: the positioned model is identical to a cold start's, and
// the driver needs no more passes, and fewer on every wave sample whose
// cold solve takes more than one.

import { readdirSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { NowlineFile, ResolveResult } from '@nowline/core';
import { afterEach, describe, expect, it } from 'vitest';
import { layoutRoadmap } from '../src/layout.js';
import { setScheduleWarmStart } from '../src/start-rules.js';
import type { PositionedRoadmap } from '../src/types.js';
import { generateRoadmap, mulberry32 } from './generated-roadmaps.js';
import { parseAndResolve, WEEKEND_BOUNDARY, WEEKEND_BOUNDARY_ZERO_DURATION } from './helpers.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../../..');

/** The `--now` the G1 gate renders every sample with. */
const TODAY = new Date(Date.UTC(2026, 1, 9));

/** Every `examples/**.nowline` and `tests/*.nowline` that declares a wave, sorted. */
function waveSamples(): string[] {
    const out: string[] = [];
    const walk = (rel: string, recurse: boolean): void => {
        for (const entry of readdirSync(path.join(REPO, rel), { withFileTypes: true })) {
            const child = `${rel}/${entry.name}`;
            if (entry.isDirectory() && recurse) walk(child, true);
            else if (entry.isFile() && entry.name.endsWith('.nowline')) out.push(child);
        }
    };
    walk('examples', true);
    walk('tests', false);
    return out
        .sort()
        .filter((rel) => /^\s*wave\s/m.test(readFileSync(path.join(REPO, rel), 'utf8')));
}

/** The model without the solve record, which is the only field allowed to differ. */
function placement(model: PositionedRoadmap): string {
    const { waveSolve: _solve, ...rest } = model;
    return JSON.stringify(rest);
}

/** Lay out cold (no floor, no seed) and warm (the default). */
function layBoth(
    file: NowlineFile,
    resolved: ResolveResult,
    today?: Date,
): { cold: PositionedRoadmap; warm: PositionedRoadmap } {
    const options = today ? { today } : {};
    setScheduleWarmStart(false);
    let cold: PositionedRoadmap;
    try {
        cold = layoutRoadmap(file, resolved, options);
    } finally {
        setScheduleWarmStart(true);
    }
    return { cold, warm: layoutRoadmap(file, resolved, options) };
}

afterEach(() => setScheduleWarmStart(true));

/**
 * Two waves of one item each in sequence (found landing lolay/nowline#305):
 * engine C's `E_2`, projected, is an ulp under engine A's summed end, and
 * nothing reads `E_2`, so the warm pass is already the fixpoint's.
 */
const TWO_ONE_ITEM_WAVES = `nowline v1

roadmap icons "Icon slots" start:2026-01-05 scale:1w length:12w

wave first "First"
wave second "Second"

swimlane platform "Platform"
  item auth "Auth" duration:3w wave:first
  item keys "Keys" duration:1w wave:second
`;

/** The same, with a reference that reads `E_2` during the passes. */
const TWO_ONE_ITEM_WAVES_READ = `${TWO_ONE_ITEM_WAVES}
swimlane ops "Ops"
  item rollout "Rollout" duration:1w after:second
`;

/** Every file under `packages/layout/src`, relative to it. */
function layoutSources(): string[] {
    const root = path.join(REPO, 'packages/layout/src');
    const out: string[] = [];
    const walk = (rel: string): void => {
        for (const entry of readdirSync(path.join(root, rel), { withFileTypes: true })) {
            const child = rel ? `${rel}/${entry.name}` : entry.name;
            if (entry.isDirectory()) walk(child);
            else if (entry.name.endsWith('.ts')) out.push(child);
        }
    };
    walk('');
    return out;
}

describe('warm start from the day schedule (scheduler-unification F4)', () => {
    const samples = waveSamples();

    it('finds the wave samples', () => {
        expect(samples).toContain('examples/waves.nowline');
        expect(samples).toContain('tests/waves-isolate.nowline');
    });

    it.each(samples)('%s: same layout in fewer barrier passes', async (rel) => {
        const abs = path.join(REPO, rel);
        const source = await readFile(abs, 'utf8');
        const { file, resolved } = await parseAndResolve(source, abs, (p) => readFile(p, 'utf8'));
        const { cold, warm } = layBoth(file, resolved, TODAY);
        expect(placement(warm)).toBe(placement(cold));
        expect(cold.waveSolve?.capped).toBe(false);
        expect(warm.waveSolve?.capped).toBe(false);
        // A cold solve that converges in one pass (no item in any wave, as in
        // tests/waves-all-empty) leaves the warm start nothing to save.
        const coldPasses = cold.waveSolve?.passes ?? 0;
        if (coldPasses > 1) expect(warm.waveSolve?.passes ?? 0).toBeLessThan(coldPasses);
        else expect(warm.waveSolve?.passes ?? 0).toBe(coldPasses);
    });

    it('seeds a wave that follows a Friday close under show from below, so passes drop', async () => {
        const { file, resolved } = await parseAndResolve(WEEKEND_BOUNDARY);
        const { cold, warm } = layBoth(file, resolved, TODAY);
        expect(placement(warm)).toBe(placement(cold));
        expect(cold.waveSolve?.passes).toBeGreaterThan(1);
        expect(warm.waveSolve?.passes).toBeLessThan(cold.waveSolve?.passes ?? 0);
    });

    it('keeps the passes saved for a non-empty zero-duration wave after a Friday close', async () => {
        const { file, resolved } = await parseAndResolve(WEEKEND_BOUNDARY_ZERO_DURATION);
        const { cold, warm } = layBoth(file, resolved, TODAY);
        expect(placement(warm)).toBe(placement(cold));
        expect(warm.waveSolve?.passes).toBeLessThan(cold.waveSolve?.passes ?? 0);
    });

    it('two one-item waves in sequence: one warm pass, though C is an ulp low', async () => {
        const { file, resolved } = await parseAndResolve(TWO_ONE_ITEM_WAVES);
        const { cold, warm } = layBoth(file, resolved);
        expect(placement(warm)).toBe(placement(cold));
        expect(cold.waveSolve).toEqual({ passes: 2, capped: false });
        expect(warm.waveSolve).toEqual({ passes: 1, capped: false });
    });

    it('the same with an after:<wave> reading E_2: the warm pass confirms it', async () => {
        const { file, resolved } = await parseAndResolve(TWO_ONE_ITEM_WAVES_READ);
        const { cold, warm } = layBoth(file, resolved);
        expect(placement(warm)).toBe(placement(cold));
        expect(cold.waveSolve).toEqual({ passes: 2, capped: false });
        expect(warm.waveSolve).toEqual({ passes: 2, capped: false });
    });

    it('every end-edge lookup notes the E_k it reads (waveEndX)', () => {
        // The driver skips the confirming pass for an E_k no pass read, so a
        // read that bypasses waveEndX would let a pass read a stale E_k.
        // Outside wave-layout.ts the right-edge map may only be declared,
        // written, copied into a fresh map, marked, rewound, replayed or hidden (a
        // row track placed a second time, row-equalize.ts) or handed to
        // seedWaveEdges.
        const allowed =
            /entityRightEdges(\.(set|mark|rewind|replay|withHidden)\(|: (JournaledMap<|MapWrite<|number;|\[\]|new JournaledMap\(|ctx\.entityRightEdges\.mark\(\))| = new JournaledMap\()|new Map\(\w*\.entityRightEdges\)|(taken\??|snapshot)\.entityRightEdges|seedWaveEdges\(.*entityRightEdges\)/;
        const bypass = layoutSources().flatMap((rel) => {
            if (rel === 'wave-layout.ts') return [];
            const text = readFileSync(path.join(REPO, 'packages/layout/src', rel), 'utf8');
            return text
                .split('\n')
                .map((line, i) => ({ line, at: `${rel}:${i + 1}` }))
                .filter(({ line }) => !/^\s*(\/\/|\*)/.test(line))
                .filter(({ line }) => line.includes('entityRightEdges') && !allowed.test(line))
                .map(({ at }) => at);
        });
        expect(bypass).toEqual([]);
    });

    it('same layout in no more barrier passes on the 60 generated roadmaps', async () => {
        const rand = mulberry32(0x5eed);
        let saved = 0;
        for (let i = 0; i < 60; i++) {
            const gen = generateRoadmap(rand, i);
            const { file, resolved } = await parseAndResolve(gen.source);
            const { cold, warm } = layBoth(file, resolved);
            expect(placement(warm), gen.source).toBe(placement(cold));
            expect(warm.waveSolve?.capped, gen.source).toBe(false);
            expect(warm.waveSolve?.passes ?? 0, gen.source).toBeLessThanOrEqual(
                cold.waveSolve?.passes ?? 0,
            );
            saved += (cold.waveSolve?.passes ?? 0) - (warm.waveSolve?.passes ?? 0);
        }
        expect(saved).toBeGreaterThan(0);
    });
});
