import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

// scripts/test-affected.sh picks the Vitest suites `make pre-push` runs. Each
// test makes a throwaway repo, changes some files, and runs the script with a
// `pnpm` on PATH that only prints its arguments.

const script = join(dirname(fileURLToPath(import.meta.url)), '..', 'test-affected.sh');

function git(cwd, ...args) {
    execFileSync('git', args, { cwd, stdio: 'ignore' });
}

// `baseFiles` are committed on main; `renames` are [from, to] pairs moved with
// `git mv` (staged, so git's rename detection sees them).
function run(changes, base = 'main', pnpmExit = 0, { baseFiles = [], renames = [] } = {}) {
    const repo = mkdtempSync(join(tmpdir(), 'test-affected-'));
    const bin = join(repo, '.bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'pnpm'), `#!/bin/sh\necho "pnpm $*"\nexit ${pnpmExit}\n`);
    chmodSync(join(bin, 'pnpm'), 0o755);
    git(repo, 'init', '-q', '-b', 'main');
    writeFileSync(join(repo, '.gitignore'), '.bin/\n');
    for (const path of baseFiles) {
        mkdirSync(dirname(join(repo, path)), { recursive: true });
        writeFileSync(join(repo, path), 'a long enough line that git matches the moved file\n');
    }
    git(repo, 'add', '.');
    git(repo, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'base');
    for (const [from, to] of renames) {
        mkdirSync(dirname(join(repo, to)), { recursive: true });
        git(repo, 'mv', from, to);
    }
    for (const path of changes) {
        mkdirSync(dirname(join(repo, path)), { recursive: true });
        writeFileSync(join(repo, path), 'x\n');
    }
    const r = spawnSync('bash', [script], {
        cwd: repo,
        env: { ...process.env, BASE: base, PATH: `${bin}:${process.env.PATH}` },
        encoding: 'utf-8',
    });
    return { out: r.stdout, status: r.status };
}

// The pnpm shim is a shell script, which Windows won't run from PATH.
describe('test-affected.sh', { skip: process.platform === 'win32' }, () => {
    test('a package change runs that package and its dependents', () => {
        const { out } = run(['packages/layout/src/a.ts', 'packages/core/test/b.ts']);
        assert.match(
            out,
            /pnpm -r --filter \.\.\.\{packages\/core\} --filter \.\.\.\{packages\/layout\} test/,
        );
    });

    test('docs, changelog fragments, specs and .github change no suite', () => {
        const { out } = run([
            'README.md',
            '.changelog/x.txt',
            'specs/a-review/pair.png',
            '.github/workflows/ci.yml',
        ]);
        assert.match(out, /no package changed/);
        assert.doesNotMatch(out, /pnpm/);
    });

    test('a change outside packages/ that can feed a test runs every suite', () => {
        for (const path of [
            'examples/a.nowline',
            'pnpm-lock.yaml',
            'specs/dsl.md',
            'scripts/x.mjs',
            'plugins/nowline/skills/roadmap/SKILL.md',
        ]) {
            assert.match(
                run(['packages/cli/a.ts', path]).out,
                /running every suite\npnpm -r test\n$/,
                path,
            );
        }
    });

    test('moving a package file out of packages/ still runs that package', () => {
        const { out } = run([], 'main', 0, {
            baseFiles: ['packages/layout/src/a.ts'],
            renames: [['packages/layout/src/a.ts', 'docs/a.md']],
        });
        assert.match(out, /pnpm -r --filter \.\.\.\{packages\/layout\} test/);
    });

    test('with no merge base, every suite runs', () => {
        assert.match(
            run(['packages/cli/a.ts'], 'no-such-ref').out,
            /no merge base.*\npnpm -r test\n$/,
        );
    });

    test('a failing suite fails the script, whichever branch ran it', () => {
        assert.notEqual(run(['examples/a.nowline'], 'main', 1).status, 0);
        assert.notEqual(run(['packages/cli/a.ts'], 'main', 1).status, 0);
        assert.notEqual(run(['packages/cli/a.ts'], 'no-such-ref', 1).status, 0);
    });
});
