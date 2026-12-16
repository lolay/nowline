// Runs the CLI once per render, several at a time. Shared by
// scripts/render.mjs, scripts/render-samples.mjs and scripts/render-tests.mjs.
//
// Every render is its own `node packages/cli/dist/index.js` process, so a
// render that crashes or leaks state can't touch the next one. Each process
// is single-threaded and the renders are independent (one output file per
// slug), so they run one per CPU. A child's output is buffered and printed
// with its `render` line in manifest order, so the log reads the same as a
// serial run whatever order the children finish in.

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { relative, resolve } from 'node:path';
import { assertDistFresh } from './check-dist-fresh.mjs';

export function cliPathFor(repoRoot) {
    return resolve(repoRoot, 'packages/cli/dist/index.js');
}

// Exits with code 2 when the CLI isn't built, as the render scripts always have.
export function assertCliBuilt({ repoRoot, cliPath }) {
    if (!existsSync(cliPath)) {
        console.error(
            `error: CLI not built. Run \`pnpm -r --workspace-concurrency=1 run build\` first.`,
        );
        console.error(`       expected ${relative(repoRoot, cliPath)}`);
        process.exit(2);
    }
    assertDistFresh({ repoRoot, cliPath });
}

// One render: `source` and `out` are repo-relative.
// An entry may carry `from` and `until` (YYYY-MM-DD dates), so a fixture that
// is about the cut shows up cut in the build and in the review gallery.
export function renderJob({ cliPath, slug, source, out, theme, now, from, until }) {
    const args = [cliPath, source, '-o', out, '--theme', theme];
    if (now) args.push('--now', now);
    if (from) args.push('--from', from);
    if (until) args.push('--until', until);
    return { slug, source, label: `render ${slug} (${theme}) -> ${out}`, args };
}

// Keeps the entries named on the command line (all of them when none are),
// exiting with code 2 when a name matches nothing.
export function selectEntries(manifest, wanted) {
    if (wanted.length === 0) return manifest;
    const entries = manifest.filter((e) => wanted.includes(e.slug));
    if (entries.length === 0) {
        console.error(`error: no matching entries for ${wanted.join(', ')}`);
        console.error(`       available slugs: ${manifest.map((e) => e.slug).join(', ')}`);
        process.exit(2);
    }
    return entries;
}

function runOne(repoRoot, job) {
    return new Promise((resolveRun) => {
        const chunks = [];
        const child = spawn(process.execPath, job.args, {
            cwd: repoRoot,
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        child.stdout.on('data', (d) => chunks.push(d));
        child.stderr.on('data', (d) => chunks.push(d));
        child.on('error', (err) => resolveRun({ code: 1, output: `${err.message}\n` }));
        child.on('close', (code) =>
            resolveRun({ code: code ?? 1, output: Buffer.concat(chunks).toString('utf-8') }),
        );
    });
}

// Runs every job and throws when any failed, after all of them have run, so
// one bad fixture doesn't hide another. A job whose source is missing is
// skipped with a warning, as before. `out` receives the log; tests pass their
// own.
const stdio = {
    print: (s) => process.stdout.write(s),
    warn: (s) => console.warn(s),
};

export async function runRenders(repoRoot, jobs, out = stdio) {
    const results = new Array(jobs.length);
    const waiters = new Array(jobs.length);
    const done = jobs.map((_, i) => new Promise((r) => (waiters[i] = r)));
    let next = 0;
    async function worker() {
        while (next < jobs.length) {
            const i = next++;
            const job = jobs[i];
            results[i] = existsSync(resolve(repoRoot, job.source))
                ? await runOne(repoRoot, job)
                : { skipped: true };
            waiters[i]();
        }
    }
    const width = Math.max(1, Math.min(availableParallelism(), jobs.length));
    const workers = Array.from({ length: width }, worker);

    const failed = [];
    for (let i = 0; i < jobs.length; i++) {
        await done[i];
        const job = jobs[i];
        const result = results[i];
        if (result.skipped) {
            out.warn(`skip ${job.slug}: missing source ${job.source}`);
            continue;
        }
        out.print(`${job.label}\n`);
        if (result.output) out.print(result.output);
        if (result.code !== 0) failed.push(`${job.slug} (exit ${result.code})`);
    }
    await Promise.all(workers);
    if (failed.length > 0) {
        throw new Error(`render failed: ${failed.join(', ')}`);
    }
}

// examples/: each entry names its source.
export function exampleJobs(cliPath, entries) {
    return entries.map((e) => renderJob({ cliPath, ...e, out: `examples/${e.slug}.svg` }));
}

// tests/: a theme variant names its base fixture in `source`; every other
// entry renders the fixture of its own slug.
export function testJobs(cliPath, entries) {
    return entries.map((e) =>
        renderJob({
            cliPath,
            ...e,
            source: e.source ?? `tests/${e.slug}.nowline`,
            out: `tests/${e.slug}.svg`,
        }),
    );
}
