import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

// Runs scripts/release-check.mjs (`make release-check`) against a throwaway
// checkout with a bare origin, a fake `gh` and a fake `make`, so no network,
// no triage and no real changelog are needed. The script is the mechanical
// half of specs/releasing.md "Pre-flight": it must fail loudly on a dirty or
// stale tree, treat an API it can't reach as SKIP rather than FAIL, and never
// change the checkout it inspects.

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const script = join(repoRoot, 'scripts', 'release-check.mjs');

const env = { ...process.env };
for (const key of ['MAKEFLAGS', 'MFLAGS', 'MAKELEVEL']) {
    delete env[key];
}
Object.assign(env, {
    GIT_AUTHOR_NAME: 'release-check-test',
    GIT_AUTHOR_EMAIL: 'release-check-test@example.invalid',
    GIT_COMMITTER_NAME: 'release-check-test',
    GIT_COMMITTER_EMAIL: 'release-check-test@example.invalid',
    GIT_CONFIG_COUNT: '2',
    GIT_CONFIG_KEY_0: 'commit.gpgsign',
    GIT_CONFIG_VALUE_0: 'false',
    GIT_CONFIG_KEY_1: 'core.hooksPath',
    GIT_CONFIG_VALUE_1: '/dev/null',
});

function git(cwd, ...args) {
    return execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
}

const PREVIEW = `== CHANGELOG.md
## [Unreleased]

### Added

- New \`break\` line.

### Changed

- **Breaking:** a label's style colors only its chip.
- Warnings print on success.

### Fixed

- A crash.
`;

const SPEC = `# Releasing

## Required secrets

| Secret | Used by | Purpose |
|---|---|---|
| \`NPM_TOKEN\` | publish | npm |
| \`VSCE_PAT\` | publish | marketplace |

## After
| \`NOT_A_SECRET\` | x | y |
`;

// The fake make answers the three targets the script runs. FAKE_* variables
// from the test's env pick the outcome.
const FAKE_MAKE = `#!/bin/sh
case "$*" in
  *doctor*)
    [ "\${FAKE_DOCTOR:-ok}" = ok ] && exit 0
    printf '[x] bun -- bun not found\\n' >&2; printf '[\\342\\234\\227] bun not found\\n'; exit 1 ;;
  *changelog-check*) exit 0 ;;
  *changelog-preview*) cat "$FAKE_PREVIEW_FILE" ;;
  *) echo "fake make: unexpected: $*" >&2; exit 2 ;;
esac
`;

// The fake gh serves canned JSON by endpoint. FAKE_GH_MODE=down fails every
// call like a missing token; FAKE_GH_MODE=forbidden fails only the secrets
// listing with a 403, as a non-admin token does.
const FAKE_GH = `#!/bin/sh
mode="\${FAKE_GH_MODE:-ok}"
[ "$mode" = down ] && { echo "gh: not logged in (HTTP 401)" >&2; exit 1; }
secrets='["NPM_TOKEN","VSCE_PAT"]'
required='[{"context":"CI gate","app":null}]'
runs='[{"name":"CI gate","status":"completed","conclusion":"success","app":15368}]'
[ -n "$FAKE_SECRETS" ] && secrets="$FAKE_SECRETS"
[ -n "$FAKE_REQUIRED" ] && required="$FAKE_REQUIRED"
[ -n "$FAKE_RUNS" ] && runs="$FAKE_RUNS"
case "$*" in
  *actions/secrets*)
    [ "$mode" = forbidden ] && { echo "gh: Resource not accessible (HTTP 403)" >&2; exit 1; }
    printf '%s\\n' "$secrets" ;;
  *rules/branches*)
    [ "$mode" = norules ] && { echo "gh: Resource not accessible (HTTP 403)" >&2; exit 1; }
    printf '%s\\n' "$required" ;;
  *check-runs*page=1*) printf '%s\\n' "$runs" ;;
  *check-runs*) echo '[]' ;;
  *) echo "fake gh: unexpected: $*" >&2; exit 2 ;;
esac
`;

const cleanups = [];
after(() => {
    for (const dir of cleanups) {
        rmSync(dir, { recursive: true, force: true });
    }
});

// A checkout on `main` with a bare origin, the files the script reads, and the
// two fakes. Everything is committed and pushed, so the baseline passes the
// git checks.
function makeCheckout(branch = 'main') {
    const dir = mkdtempSync(join(tmpdir(), 'nowline-release-check-'));
    cleanups.push(dir);
    const origin = join(dir, 'origin.git');
    const work = join(dir, 'work');
    const bin = join(dir, 'bin');
    mkdirSync(work);
    mkdirSync(bin);
    git(dir, 'init', '-q', '--bare', '-b', 'main', origin);
    git(work, 'init', '-q', '-b', 'main');
    git(work, 'remote', 'add', 'origin', origin);
    mkdirSync(join(work, 'specs'));
    mkdirSync(join(work, 'packages', 'core'), { recursive: true });
    writeFileSync(join(work, 'specs', 'releasing.md'), SPEC);
    writeFileSync(join(work, 'packages', 'core', 'package.json'), '{"version":"1.2.3"}\n');
    writeFileSync(join(dir, 'preview.txt'), PREVIEW);
    git(work, 'add', '.');
    git(work, 'commit', '-q', '-m', 'seed');
    git(work, 'push', '-q', 'origin', 'main');
    if (branch !== 'main') {
        git(work, 'switch', '-q', '-c', branch);
        git(work, 'push', '-q', 'origin', branch);
    }
    writeFileSync(join(bin, 'fake-make'), FAKE_MAKE);
    writeFileSync(join(bin, 'fake-gh'), FAKE_GH);
    chmodSync(join(bin, 'fake-make'), 0o755);
    chmodSync(join(bin, 'fake-gh'), 0o755);
    return { work, bin, preview: join(dir, 'preview.txt') };
}

function check(checkout, extraEnv = {}, args = []) {
    return spawnSync('node', [script, ...args], {
        cwd: checkout.work,
        env: {
            ...env,
            RELEASE_CHECK_GH: join(checkout.bin, 'fake-gh'),
            RELEASE_CHECK_MAKE: join(checkout.bin, 'fake-make'),
            FAKE_PREVIEW_FILE: checkout.preview,
            ...extraEnv,
        },
        encoding: 'utf8',
    });
}

function line(result, name) {
    return result.stdout.split('\n').find((row) => row.includes(`${name}:`)) ?? '';
}

function snapshot(work) {
    return {
        head: git(work, 'rev-parse', 'HEAD'),
        status: git(work, 'status', '--porcelain', '--ignored'),
        tags: git(work, 'tag', '--list'),
        branches: git(work, 'branch', '--list', '--all'),
    };
}

// Like release-cut.test.mjs: POSIX shell fakes, and the release flow never
// runs on Windows.
const skip = process.platform === 'win32' && 'release-check runs on Linux/macOS only';

describe('release-check', { skip }, () => {
    test('a clean main at origin/main passes every check', () => {
        const checkout = makeCheckout();
        const result = check(checkout);
        assert.equal(result.status, 0, result.stdout + result.stderr);
        assert.match(line(result, 'branch'), /^PASS/);
        assert.match(line(result, 'clean tree'), /^PASS/);
        assert.match(line(result, 'up to date'), /^PASS/);
        assert.match(line(result, 'doctor'), /^PASS/);
        assert.match(line(result, 'changelog fragments'), /^PASS/);
        assert.match(line(result, 'changelog pending'), /^PASS.*4 pending entries/);
        assert.match(line(result, 'CI on HEAD'), /^PASS/);
        assert.match(line(result, 'secrets'), /^PASS.*all 2 present/);
    });

    test('a dirty tree fails the clean-tree check and the exit status', () => {
        const checkout = makeCheckout();
        writeFileSync(join(checkout.work, 'stray.txt'), 'left over\n');
        const result = check(checkout);
        assert.equal(result.status, 1, result.stdout);
        assert.match(line(result, 'clean tree'), /^FAIL.*stray\.txt/);
        assert.match(line(result, 'branch'), /^PASS/);
    });

    test('a branch that is neither main nor a release line fails, and a line branch passes', () => {
        const feature = check(makeCheckout('feature/x'));
        assert.equal(feature.status, 1);
        assert.match(line(feature, 'branch'), /^FAIL.*feature\/x/);

        const hotfix = check(makeCheckout('release/v0.1'));
        assert.equal(hotfix.status, 0, hotfix.stdout);
        assert.match(line(hotfix, 'branch'), /^PASS.*release\/v0\.1/);
    });

    test('a HEAD that is behind or ahead of the remote fails', () => {
        const checkout = makeCheckout();
        writeFileSync(join(checkout.work, 'more.txt'), 'x\n');
        git(checkout.work, 'add', 'more.txt');
        git(checkout.work, 'commit', '-q', '-m', 'unpushed');
        const result = check(checkout);
        assert.equal(result.status, 1);
        assert.match(line(result, 'up to date'), /^FAIL.*differs from origin\/main/);
    });

    test('a failing doctor fails, with the missing tool in the reason', () => {
        const result = check(makeCheckout(), { FAKE_DOCTOR: 'fail' });
        assert.equal(result.status, 1);
        assert.match(line(result, 'doctor'), /^FAIL.*bun not found/);
    });

    test('an empty changelog fails the pending check', () => {
        const checkout = makeCheckout();
        writeFileSync(checkout.preview, '== CHANGELOG.md\n## [Unreleased]\n');
        const result = check(checkout);
        assert.equal(result.status, 1);
        assert.match(line(result, 'changelog pending'), /^FAIL.*nothing pending/);
    });

    test('a failed or running required check fails CI, a failed non-required one does not', () => {
        const red = check(makeCheckout(), {
            FAKE_RUNS: '[{"name":"CI gate","status":"completed","conclusion":"failure"}]',
        });
        assert.equal(red.status, 1);
        assert.match(line(red, 'CI on HEAD'), /^FAIL.*CI gate failure/);

        const running = check(makeCheckout(), {
            FAKE_RUNS: '[{"name":"CI gate","status":"in_progress","conclusion":null}]',
        });
        assert.equal(running.status, 1);
        assert.match(line(running, 'CI on HEAD'), /^FAIL.*still in_progress/);

        const gallery = check(makeCheckout(), {
            FAKE_RUNS:
                '[{"name":"CI gate","status":"completed","conclusion":"success"},{"name":"Publish review gallery","status":"completed","conclusion":"failure"}]',
        });
        assert.equal(gallery.status, 0, gallery.stdout);
        assert.match(line(gallery, 'CI on HEAD'), /^PASS/);

        const neutral = check(makeCheckout(), {
            FAKE_REQUIRED: '[]',
            FAKE_RUNS:
                '[{"name":"a","status":"completed","conclusion":"skipped"},{"name":"b","status":"completed","conclusion":"neutral"},{"name":"c","status":"completed","conclusion":"success"}]',
        });
        assert.equal(neutral.status, 0, neutral.stdout);
    });

    test('a required check with no run on HEAD fails', () => {
        const result = check(makeCheckout(), { FAKE_RUNS: '[]' });
        assert.equal(result.status, 1);
        assert.match(line(result, 'CI on HEAD'), /^FAIL.*no run/);
    });

    test('an unreachable gh or API skips CI and secrets instead of failing', () => {
        const down = check(makeCheckout(), { FAKE_GH_MODE: 'down' });
        assert.equal(down.status, 0, down.stdout);
        assert.match(line(down, 'CI on HEAD'), /^SKIP.*not verifiable here/);
        assert.match(line(down, 'secrets'), /^SKIP.*not verifiable here/);

        const missing = check(makeCheckout(), { RELEASE_CHECK_GH: '/nonexistent/gh' });
        assert.equal(missing.status, 0, missing.stdout);
        assert.match(line(missing, 'CI on HEAD'), /^SKIP/);

        const forbidden = check(makeCheckout(), { FAKE_GH_MODE: 'forbidden' });
        assert.equal(forbidden.status, 0, forbidden.stdout);
        assert.match(line(forbidden, 'secrets'), /^SKIP.*403/);
        assert.match(line(forbidden, 'CI on HEAD'), /^PASS/);
    });

    test('secrets come from the spec table, and a missing one fails', () => {
        const result = check(makeCheckout(), { FAKE_SECRETS: '["NPM_TOKEN"]' });
        assert.equal(result.status, 1);
        assert.match(line(result, 'secrets'), /^FAIL.*VSCE_PAT/);
        assert.doesNotMatch(line(result, 'secrets'), /NOT_A_SECRET/);
    });

    test('it prints facts after the checks and the dispatch command as text', () => {
        const result = check(makeCheckout(), {}, ['--level', 'minor']);
        assert.equal(result.status, 0, result.stdout);
        assert.match(result.stdout, /current version: 1\.2\.3/);
        assert.match(result.stdout, /pending in CHANGELOG\.md: added 1, changed 2, fixed 1/);
        assert.match(result.stdout, /entries starting with \*\*Breaking:\*\*: 1/);
        assert.match(result.stdout, /- New `break` line\./);
        assert.match(
            result.stdout,
            /^gh workflow run release\.yml --repo lolay\/nowline --ref main -f level=minor$/m,
        );
        assert.match(result.stdout, /^gh run watch --repo lolay\/nowline$/m);

        const noLevel = check(makeCheckout());
        assert.doesNotMatch(noLevel.stdout, /^gh workflow run/m);
        assert.match(noLevel.stdout, /^gh run watch --repo lolay\/nowline$/m);
    });

    test('it does not print a dispatch command for a branch it would not release from', () => {
        const result = check(makeCheckout('feature/x'), {}, ['--level', 'patch']);
        assert.doesNotMatch(result.stdout, /^gh workflow run/m);
        assert.match(result.stdout, /not printed: feature\/x/);
    });

    test('a required check pinned to another app does not count, and release/v1 is not a line', () => {
        const wrongApp = check(makeCheckout(), {
            FAKE_REQUIRED: '[{"context":"CI gate","app":999}]',
        });
        assert.equal(wrongApp.status, 1);
        assert.match(line(wrongApp, 'CI on HEAD'), /^FAIL.*no run/);

        const pinned = check(makeCheckout(), {
            FAKE_REQUIRED: '[{"context":"CI gate","app":15368}]',
        });
        assert.equal(pinned.status, 0, pinned.stdout);

        const noMinor = check(makeCheckout('release/v1'));
        assert.match(line(noMinor, 'branch'), /^FAIL/);
    });

    test('a line branch tip with no CI run skips CI instead of failing', () => {
        const result = check(makeCheckout('release/v0.1'), { FAKE_RUNS: '[]' });
        assert.equal(result.status, 0, result.stdout);
        assert.match(line(result, 'CI on HEAD'), /^SKIP.*hotfix PR/);
    });

    test('unreadable branch rules skip CI instead of guessing the scope', () => {
        const result = check(makeCheckout(), { FAKE_GH_MODE: 'norules' });
        assert.equal(result.status, 0, result.stdout);
        assert.match(line(result, 'CI on HEAD'), /^SKIP.*branch rules unreadable/);
    });

    test('legacy Unreleased entries above any category count as pending', () => {
        const checkout = makeCheckout();
        writeFileSync(checkout.preview, '== CHANGELOG.md\n## [Unreleased]\n\n- Old entry.\n');
        const result = check(checkout);
        assert.match(line(result, 'changelog pending'), /^PASS.*1 pending entry/);
        assert.match(result.stdout, /pending in CHANGELOG\.md: uncategorized 1/);
    });

    test('star bullets count as entries and as breaking changes', () => {
        const checkout = makeCheckout();
        writeFileSync(
            checkout.preview,
            '== CHANGELOG.md\n## [Unreleased]\n\n### Changed\n\n* **Breaking:** star entry.\n',
        );
        const result = check(checkout);
        assert.match(line(result, 'changelog pending'), /^PASS.*1 pending entry/);
        assert.match(result.stdout, /entries starting with \*\*Breaking:\*\*: 1/);
    });

    test('a bad level is a usage error, not a check result', () => {
        const result = check(makeCheckout(), {}, ['--level', 'huge']);
        assert.equal(result.status, 2);
        assert.match(result.stderr, /LEVEL must be one of/);
    });

    test('it is read-only: HEAD, tags, branches and the working tree are the same after a run', () => {
        const checkout = makeCheckout();
        writeFileSync(join(checkout.work, 'stray.txt'), 'left over\n');
        const before = snapshot(checkout.work);
        const result = check(checkout, {}, ['--level', 'patch']);
        assert.equal(result.status, 1);
        assert.deepEqual(snapshot(checkout.work), before);
        assert.equal(git(checkout.work, 'diff', '--stat'), '');

        const clean = makeCheckout();
        const cleanBefore = snapshot(clean.work);
        assert.equal(check(clean).status, 0);
        assert.deepEqual(snapshot(clean.work), cleanBefore);
    });
});
