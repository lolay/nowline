import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
    chmodSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

// scripts/bundle-size-affected.sh decides whether `make pre-push` runs the
// embed bundle-size gate. Each test makes a throwaway repo, changes some
// files, and runs the script with a `pnpm` on PATH that only prints its
// arguments.

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const script = join(repoRoot, 'scripts', 'bundle-size-affected.sh');
const EMBED_PACKAGES = 'core share-link layout renderer browser embed';

// The Makefile's EMBED_PACKAGES, which `make bundle-size` builds and the
// script watches.
function makefileEmbedPackages() {
    const makefile = readFileSync(join(repoRoot, 'Makefile'), 'utf-8');
    const m = /^EMBED_PACKAGES := (.+)$/m.exec(makefile);
    assert.ok(m, 'Makefile defines EMBED_PACKAGES');
    return m[1].trim().split(/\s+/);
}

// @nowline/embed and the workspace packages it depends on, transitively, by
// directory under packages/.
function embedClosure() {
    const packages = join(repoRoot, 'packages');
    const byName = new Map();
    for (const dir of readdirSync(packages)) {
        try {
            const pkg = JSON.parse(readFileSync(join(packages, dir, 'package.json'), 'utf-8'));
            byName.set(pkg.name, { dir, pkg });
        } catch {
            // not a package
        }
    }
    const seen = new Set();
    const visit = (name) => {
        const entry = byName.get(name);
        if (!entry || seen.has(entry.dir)) return;
        seen.add(entry.dir);
        for (const dep of Object.keys(entry.pkg.dependencies ?? {})) visit(dep);
    };
    visit('@nowline/embed');
    return seen;
}
const GATE = 'pnpm --filter @nowline/embed check-size\n';

function git(cwd, ...args) {
    execFileSync('git', args, { cwd, stdio: 'ignore' });
}

function run(changes, { base = 'main', pnpmExit = 0, embedPackages = EMBED_PACKAGES } = {}) {
    const repo = mkdtempSync(join(tmpdir(), 'bundle-size-affected-'));
    const bin = join(repo, '.bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'pnpm'), `#!/bin/sh\necho "pnpm $*"\nexit ${pnpmExit}\n`);
    chmodSync(join(bin, 'pnpm'), 0o755);
    git(repo, 'init', '-q', '-b', 'main');
    writeFileSync(join(repo, '.gitignore'), '.bin/\n');
    git(repo, 'add', '.');
    git(repo, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'base');
    for (const path of changes) {
        mkdirSync(dirname(join(repo, path)), { recursive: true });
        writeFileSync(join(repo, path), 'x\n');
    }
    const env = { ...process.env, BASE: base, PATH: `${bin}:${process.env.PATH}` };
    delete env.EMBED_PACKAGES;
    if (embedPackages !== null) env.EMBED_PACKAGES = embedPackages;
    const r = spawnSync('bash', [script], { cwd: repo, env, encoding: 'utf-8' });
    return { out: r.stdout, status: r.status };
}

// The pnpm shim is a shell script, which Windows won't run from PATH.
test('EMBED_PACKAGES lists @nowline/embed and its workspace dependencies', () => {
    assert.deepEqual(new Set(makefileEmbedPackages()), embedClosure());
});

describe('bundle-size-affected.sh', { skip: process.platform === 'win32' }, () => {
    test('a change to a package the embed bundles runs the gate', () => {
        for (const path of [
            'packages/layout/src/phases/cut.ts',
            'packages/share-link/src/a.ts',
            'packages/embed/scripts/bundle.mjs',
        ]) {
            const { out, status } = run(['packages/cli/src/a.ts', path]);
            assert.equal(status, 0, path);
            assert.ok(out.endsWith(GATE), `${path}: ${out}`);
        }
    });

    test('the lockfile runs the gate', () => {
        assert.match(run(['pnpm-lock.yaml']).out, /pnpm-lock\.yaml changed.*\npnpm --filter/);
    });

    test('other packages, docs and scripts skip it', () => {
        const { out, status } = run([
            'packages/cli/src/a.ts',
            'packages/layout-extra/src/a.ts',
            'packages/embedded/a.ts',
            'README.md',
            'specs/embed.md',
            'examples/a.nowline',
            'scripts/x.mjs',
        ]);
        assert.equal(status, 0);
        assert.match(out, /skipping the bundle-size gate/);
        assert.doesNotMatch(out, /pnpm/);
    });

    test('with no merge base, the gate runs', () => {
        assert.match(run(['README.md'], { base: 'no-such-ref' }).out, /no merge base.*\npnpm/);
    });

    test('a failing gate fails the script', () => {
        assert.notEqual(run(['packages/core/src/a.ts'], { pnpmExit: 1 }).status, 0);
        assert.notEqual(run(['README.md'], { base: 'no-such-ref', pnpmExit: 1 }).status, 0);
    });

    test('it refuses to run without EMBED_PACKAGES', () => {
        assert.notEqual(run(['packages/core/src/a.ts'], { embedPackages: null }).status, 0);
    });
});
