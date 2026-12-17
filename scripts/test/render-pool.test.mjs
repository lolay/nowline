import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { renderJob, runRenders } from '../lib/render-pool.mjs';

// scripts/lib/render-pool.mjs runs `pnpm build`'s renders one per CPU. Each
// job here is a tiny node script in place of the CLI, so the tests check the
// pool's own contract: a log in manifest order whatever order the children
// finish in, every job run even when one fails, and a missing source skipped.

const root = mkdtempSync(join(tmpdir(), 'render-pool-'));
writeFileSync(join(root, 'present.nowline'), '');

function job(slug, script, source = 'present.nowline') {
    return { slug, source, label: `render ${slug}`, args: ['-e', script] };
}

// Collects what the pool prints, one entry per line.
function sink() {
    const lines = [];
    const add = (s) => lines.push(...String(s).trimEnd().split('\n'));
    return { lines, out: { print: add, warn: add } };
}

test('prints each render with its output in manifest order, not finish order', async () => {
    const { lines, out } = sink();
    await runRenders(
        root,
        [
            job('slow', 'setTimeout(() => console.log("slow done"), 300)'),
            job('fast', 'console.log("fast done")'),
        ],
        out,
    );
    assert.deepEqual(lines, ['render slow', 'slow done', 'render fast', 'fast done']);
});

test('runs every job before failing, and names each failure', async () => {
    const { lines, out } = sink();
    await assert.rejects(
        runRenders(
            root,
            [
                job('bad-a', 'process.exit(3)'),
                job('good', 'console.log("ok")'),
                job('bad-b', 'process.exit(4)'),
            ],
            out,
        ),
        /render failed: bad-a \(exit 3\), bad-b \(exit 4\)/,
    );
    assert.ok(lines.includes('ok'));
});

test('skips a job whose source is missing', async () => {
    const { lines, out } = sink();
    await runRenders(root, [job('gone', 'process.exit(1)', 'missing.nowline')], out);
    assert.deepEqual(lines, ['skip gone: missing source missing.nowline']);
});

test('an entry with `until` passes --until to the render, and one without does not', () => {
    const entry = {
        cliPath: 'cli.js',
        slug: 's',
        source: 's.nowline',
        out: 's.svg',
        theme: 'light',
    };
    assert.deepEqual(renderJob({ ...entry, now: '2026-02-09', until: '2026-02-13' }).args, [
        'cli.js',
        's.nowline',
        '-o',
        's.svg',
        '--theme',
        'light',
        '--now',
        '2026-02-09',
        '--until',
        '2026-02-13',
    ]);
    assert.ok(!renderJob(entry).args.includes('--until'));
});

test('an entry with `from` passes --from to the render, beside --until, and one without does not', () => {
    const entry = {
        cliPath: 'cli.js',
        slug: 's',
        source: 's.nowline',
        out: 's.svg',
        theme: 'light',
    };
    assert.deepEqual(
        renderJob({ ...entry, now: '2026-02-09', from: '2026-02-16', until: '2026-03-13' }).args,
        [
            'cli.js',
            's.nowline',
            '-o',
            's.svg',
            '--theme',
            'light',
            '--now',
            '2026-02-09',
            '--from',
            '2026-02-16',
            '--until',
            '2026-03-13',
        ],
    );
    assert.ok(!renderJob(entry).args.includes('--from'));
});
