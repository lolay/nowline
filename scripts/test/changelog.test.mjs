import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
    cpSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

// scripts/changelog.py is the required `Changelog` check, the release cut that
// folds and deletes fragments, and the text of the GitHub Release page. Each
// test builds a throwaway repo laid out like this one (a root CHANGELOG.md and
// the VS Code extension's, each with a .changelog/ beside it) and runs the
// script as CI does. release-cut.test.mjs covers the cut inside the release
// workflow; this file covers what lands in the changelogs.

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const script = join(repoRoot, 'scripts', 'changelog.py');
const makefile = join(repoRoot, 'Makefile');

// A sub-make inherits the flags of the `make test` that runs this file and
// would print directory banners into the output the tests compare.
const env = { ...process.env };
for (const key of ['MAKEFLAGS', 'MFLAGS', 'MAKELEVEL']) {
    delete env[key];
}
Object.assign(env, {
    GIT_AUTHOR_NAME: 'changelog-test',
    GIT_AUTHOR_EMAIL: 'changelog-test@example.invalid',
    GIT_COMMITTER_NAME: 'changelog-test',
    GIT_COMMITTER_EMAIL: 'changelog-test@example.invalid',
    GIT_CONFIG_COUNT: '2',
    GIT_CONFIG_KEY_0: 'commit.gpgsign',
    GIT_CONFIG_VALUE_0: 'false',
    GIT_CONFIG_KEY_1: 'core.hooksPath',
    GIT_CONFIG_VALUE_1: '/dev/null',
});

const EXTENSION = 'packages/vscode-extension';
const dirs = [];

function git(cwd, ...args) {
    return execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
}

function changelogPy(cwd, ...args) {
    return spawnSync('python3', [script, ...args], { cwd, env, encoding: 'utf8' });
}

function write(dir, path, text) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
}

function read(dir, path) {
    return readFileSync(join(dir, path), 'utf8');
}

function fragment(kind, body) {
    return `\`\`\`release-note:${kind}\n${body}\n\`\`\`\n`;
}

const HEADER = '# Changelog\n\nAll notable changes.\n\n';
const RELEASED = '## [v1.0.0] - 2026-01-01\n\n### Fixed\n\n- An old fix.\n';

// A committed repo on `main` with one released version in each changelog.
function makeRepo() {
    const dir = mkdtempSync(join(tmpdir(), 'nowline-changelog-'));
    dirs.push(dir);
    git(dir, 'init', '-q', '-b', 'main');
    for (const base of ['.', EXTENSION]) {
        write(dir, join(base, 'CHANGELOG.md'), HEADER + RELEASED);
        write(dir, join(base, '.changelog', 'README.md'), 'Fragments live here.\n');
    }
    git(dir, 'add', '.');
    git(dir, 'commit', '-q', '-m', 'base');
    return dir;
}

// Run the real Makefile target against a throwaway repo: the recipe's
// `python3 scripts/changelog.py` resolves to a copy of the script in it.
function make(dir, ...args) {
    mkdirSync(join(dir, 'scripts'), { recursive: true });
    cpSync(script, join(dir, 'scripts', 'changelog.py'));
    return spawnSync('make', ['-f', makefile, ...args], { cwd: dir, env, encoding: 'utf8' });
}

function branch(dir, name) {
    git(dir, 'checkout', '-q', '-b', name);
}

function commitAll(dir, message) {
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', message);
}

after(() => {
    for (const dir of dirs) {
        rmSync(dir, { recursive: true, force: true });
    }
});

const skip = process.platform === 'win32' && 'changelog.py runs in CI on Linux only';

describe('changelog release', { skip }, () => {
    test('a cut writes each fragment under the version heading in both changelogs', () => {
        const dir = makeRepo();
        write(dir, '.changelog/new-flag.txt', fragment('added', 'Root added entry.'));
        write(
            dir,
            '.changelog/fix-crash.txt',
            fragment('fixed', 'Root fixed entry.\nSecond line of it.') +
                '\n' +
                fragment('security', 'Root security entry.'),
        );
        write(dir, `${EXTENSION}/.changelog/ext.txt`, fragment('changed', 'Extension entry.'));
        commitAll(dir, 'fragments');

        const result = changelogPy(dir, 'release', '1.1.0', '--date', '2026-02-03');
        assert.equal(result.status, 0, result.stderr);

        const root = read(dir, 'CHANGELOG.md');
        const heading = '## [v1.1.0] - 2026-02-03';
        assert.ok(root.includes(heading), root);
        const section = root.slice(root.indexOf(heading), root.indexOf('## [v1.0.0]'));
        assert.match(section, /### Added\n\n- Root added entry\./);
        assert.match(section, /### Fixed\n\n- Root fixed entry\.\n {2}Second line of it\./);
        assert.match(section, /### Security\n\n- Root security entry\./);
        // Kinds come out in Keep a Changelog order, not the order they were written.
        assert.ok(section.indexOf('### Added') < section.indexOf('### Fixed'));
        assert.ok(section.indexOf('### Fixed') < section.indexOf('### Security'));
        // The new section sits above the released one, below the preamble.
        assert.ok(root.indexOf('All notable changes.') < root.indexOf(heading));
        assert.ok(root.indexOf(heading) < root.indexOf('## [v1.0.0]'));
        assert.ok(root.includes('- An old fix.'));
        assert.ok(!section.includes('Extension entry.'));

        const extension = read(dir, `${EXTENSION}/CHANGELOG.md`);
        const extSection = extension.slice(
            extension.indexOf(heading),
            extension.indexOf('## [v1.0.0]'),
        );
        assert.ok(extension.includes(heading), extension);
        assert.match(extSection, /### Changed\n\n- Extension entry\./);
        assert.ok(!extSection.includes('Root'));

        for (const path of ['new-flag.txt', 'fix-crash.txt']) {
            assert.ok(!existsSync(join(dir, '.changelog', path)));
        }
        assert.ok(!existsSync(join(dir, EXTENSION, '.changelog', 'ext.txt')));
        // The README that keeps the directory in git is not a fragment.
        assert.ok(existsSync(join(dir, '.changelog', 'README.md')));
    });

    test('a bad fragment stops the cut before anything is written or deleted', () => {
        const dir = makeRepo();
        write(dir, '.changelog/good.txt', fragment('added', 'Fine.'));
        write(dir, '.changelog/bad.txt', fragment('tweaked', 'Not a kind.'));
        commitAll(dir, 'fragments');

        const result = changelogPy(dir, 'release', '1.1.0');
        assert.equal(result.status, 1);
        assert.match(result.stderr, /bad\.txt: unknown kind 'tweaked'/);
        assert.equal(read(dir, 'CHANGELOG.md'), HEADER + RELEASED);
        assert.ok(existsSync(join(dir, '.changelog', 'good.txt')));
        assert.ok(existsSync(join(dir, '.changelog', 'bad.txt')));
    });

    test('a cut with nothing to release fails instead of writing an empty heading', () => {
        const dir = makeRepo();

        const result = changelogPy(dir, 'release', '1.1.0');
        assert.equal(result.status, 1);
        assert.match(result.stderr, /nothing to release as 1\.1\.0/);
        assert.equal(read(dir, 'CHANGELOG.md'), HEADER + RELEASED);
        assert.equal(read(dir, `${EXTENSION}/CHANGELOG.md`), HEADER + RELEASED);
        assert.equal(git(dir, 'status', '--porcelain'), '');
    });

    test('a changelog with no entries keeps an empty heading while another has some', () => {
        const dir = makeRepo();
        write(dir, '.changelog/only-root.txt', fragment('fixed', 'Root only.'));
        commitAll(dir, 'fragment');

        const result = changelogPy(dir, 'release', '1.1.0', '--date', '2026-02-03');
        assert.equal(result.status, 0, result.stderr);
        assert.match(result.stderr, /packages\/vscode-extension\/CHANGELOG\.md: no fragments/);
        const extension = read(dir, `${EXTENSION}/CHANGELOG.md`);
        assert.match(extension, /## \[v1\.1\.0\] - 2026-02-03\n\n## \[v1\.0\.0\]/);
        assert.match(read(dir, 'CHANGELOG.md'), /- Root only\./);
    });

    test('legacy Unreleased entries fold in ahead of fragments and the heading goes', () => {
        const dir = makeRepo();
        write(
            dir,
            'CHANGELOG.md',
            `${HEADER}## [Unreleased]\n\n### Added\n\n- Legacy entry.\n\n${RELEASED}`,
        );
        write(dir, '.changelog/new.txt', fragment('added', 'Fragment entry.'));
        commitAll(dir, 'legacy and fragment');

        const result = changelogPy(dir, 'release', '1.1.0', '--date', '2026-02-03');
        assert.equal(result.status, 0, result.stderr);
        const root = read(dir, 'CHANGELOG.md');
        assert.ok(!root.includes('Unreleased'));
        assert.match(root, /### Added\n\n- Legacy entry\.\n- Fragment entry\./);
    });

    test('a cut refuses a version the changelog already has', () => {
        const dir = makeRepo();
        write(dir, '.changelog/new.txt', fragment('added', 'Entry.'));
        commitAll(dir, 'fragment');

        const result = changelogPy(dir, 'release', '1.0.0');
        assert.equal(result.status, 1);
        assert.match(result.stderr, /already has ## \[v1\.0\.0\]/);
        assert.ok(existsSync(join(dir, '.changelog', 'new.txt')));
    });

    test('--dry-run reports the cut and changes nothing', () => {
        const dir = makeRepo();
        write(dir, '.changelog/new.txt', fragment('added', 'Entry.'));
        commitAll(dir, 'fragment');

        const result = changelogPy(dir, 'release', '1.1.0', '--dry-run');
        assert.equal(result.status, 0, result.stderr);
        assert.match(result.stdout, /would update CHANGELOG\.md/);
        assert.match(result.stdout, /would remove \.changelog\/new\.txt/);
        assert.equal(read(dir, 'CHANGELOG.md'), HEADER + RELEASED);
        assert.ok(existsSync(join(dir, '.changelog', 'new.txt')));
    });
});

describe('make release-notes', { skip }, () => {
    test('prints the new section of the cut, and nothing of the other releases', () => {
        const dir = makeRepo();
        write(
            dir,
            '.changelog/new.txt',
            fragment('added', 'Linked in [the spec](./specs/dsl.md).'),
        );
        commitAll(dir, 'fragment');
        assert.equal(changelogPy(dir, 'release', '1.1.0', '--date', '2026-02-03').status, 0);

        const result = make(dir, 'release-notes', 'VERSION=1.1.0');
        assert.equal(result.status, 0, result.stderr);
        assert.equal(result.stdout.trim(), '### Added\n\n- Linked in [the spec](./specs/dsl.md).');
    });

    test('LINK_BASE turns relative links into absolute ones', () => {
        const dir = makeRepo();
        write(
            dir,
            '.changelog/new.txt',
            fragment('added', 'Linked in [the spec](./specs/dsl.md).'),
        );
        commitAll(dir, 'fragment');
        assert.equal(changelogPy(dir, 'release', '1.1.0').status, 0);

        const result = make(
            dir,
            'release-notes',
            'VERSION=1.1.0',
            'LINK_BASE=https://example.test/blob/v1.1.0/',
        );
        assert.equal(result.status, 0, result.stderr);
        assert.match(
            result.stdout,
            /\[the spec\]\(https:\/\/example\.test\/blob\/v1\.1\.0\/specs\/dsl\.md\)/,
        );
    });

    test('fails for a version the changelog has no section for', () => {
        const dir = makeRepo();

        const result = make(dir, 'release-notes', 'VERSION=9.9.9');
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, /CHANGELOG\.md has no section for 9\.9\.9/);
    });
});

describe('changelog check', { skip }, () => {
    test('passes on a repo whose fragments are well formed', () => {
        const dir = makeRepo();
        write(dir, '.changelog/ok.txt', fragment('fixed', 'Fine.'));

        const result = changelogPy(dir, 'check');
        assert.equal(result.status, 0, result.stderr);
    });

    test('rejects a bad fragment and names the file and the problem', () => {
        const cases = [
            [fragment('tweaked', 'Body.'), /unknown kind 'tweaked'/],
            [fragment('fixed', ''), /empty release-note:fixed block/],
            ['Just prose.\n', /text outside a ```release-note:<kind> block/],
            ['', /no ```release-note:<kind> blocks/],
            ['```release-notes:fixed\nBody.\n```\n', /text outside a ```release-note/],
        ];
        for (const [text, pattern] of cases) {
            const dir = makeRepo();
            write(dir, '.changelog/bad.txt', text);
            const result = changelogPy(dir, 'check');
            assert.equal(result.status, 1, `${JSON.stringify(text)} passed`);
            assert.match(result.stderr, /\.changelog\/bad\.txt: /);
            assert.match(result.stderr, pattern);
        }
    });

    test('rejects a .changelog/ directory with no CHANGELOG.md beside it', () => {
        const dir = makeRepo();
        write(dir, 'packages/orphan/.changelog/ok.txt', fragment('fixed', 'Fine.'));

        const result = changelogPy(dir, 'check');
        assert.equal(result.status, 1);
        assert.match(result.stderr, /packages\/orphan\/\.changelog has no CHANGELOG\.md beside it/);
    });

    test('--base fails a branch that adds an entry to CHANGELOG.md above the latest release', () => {
        const dir = makeRepo();
        branch(dir, 'feature');
        write(
            dir,
            'CHANGELOG.md',
            `${HEADER}## [Unreleased]\n\n### Added\n\n- Hand-written entry.\n\n${RELEASED}`,
        );
        write(dir, '.changelog/feature.txt', fragment('added', 'Fragment.'));
        commitAll(dir, 'feature');

        const result = changelogPy(dir, 'check', '--base', 'main');
        assert.equal(result.status, 1);
        assert.match(
            result.stderr,
            /CHANGELOG\.md gains '## \[Unreleased\]' above the latest release/,
        );
        assert.match(result.stderr, /gains '- Hand-written entry\.'/);
        assert.match(result.stderr, /add a \.changelog\/<name>\.txt fragment instead/);
    });

    test('--base lets an in-place edit of a legacy Unreleased entry through', () => {
        const dir = makeRepo();
        write(
            dir,
            'CHANGELOG.md',
            `${HEADER}## [Unreleased]\n\n### Added\n\n- Legacy entry.\n\n${RELEASED}`,
        );
        commitAll(dir, 'legacy unreleased');
        branch(dir, 'feature');
        write(
            dir,
            'CHANGELOG.md',
            `${HEADER}## [Unreleased]\n\n### Added\n\n- Legacy entry, reworded.\n\n${RELEASED}`,
        );
        write(dir, '.changelog/feature.txt', fragment('added', 'Fragment.'));
        commitAll(dir, 'edit in place');

        const result = changelogPy(dir, 'check', '--base', 'main');
        assert.equal(result.status, 0, result.stderr);
    });

    test('--base fails an edit that adds a second entry beside the one it replaced', () => {
        const dir = makeRepo();
        write(
            dir,
            'CHANGELOG.md',
            `${HEADER}## [Unreleased]\n\n### Added\n\n- Legacy entry.\n\n${RELEASED}`,
        );
        commitAll(dir, 'legacy unreleased');
        branch(dir, 'feature');
        write(
            dir,
            'CHANGELOG.md',
            `${HEADER}## [Unreleased]\n\n### Added\n\n- Legacy entry, reworded.\n- A brand new one.\n\n${RELEASED}`,
        );
        commitAll(dir, 'edit and add');

        const result = changelogPy(dir, 'check', '--base', 'main');
        assert.equal(result.status, 1);
        assert.match(result.stderr, /gains '- A brand new one\.'/);
        assert.ok(!result.stderr.includes("gains '- Legacy entry, reworded.'"));
    });

    test('--base lets a fix to a released entry through', () => {
        const dir = makeRepo();
        branch(dir, 'feature');
        write(
            dir,
            'CHANGELOG.md',
            (HEADER + RELEASED).replace('An old fix.', 'An old fix, corrected.'),
        );
        write(dir, '.changelog/feature.txt', fragment('fixed', 'Fragment.'));
        commitAll(dir, 'fix a released entry');

        const result = changelogPy(dir, 'check', '--base', 'main');
        assert.equal(result.status, 0, result.stderr);
    });

    test('--base fails when the base cannot be diffed', () => {
        const dir = makeRepo();

        const result = changelogPy(dir, 'check', '--base', 'origin/nope');
        assert.equal(result.status, 1);
        assert.match(result.stderr, /can't diff against origin\/nope/);
    });

    test('--require fails a branch that adds no fragment, and passes one that does', () => {
        const dir = makeRepo();
        branch(dir, 'feature');
        write(dir, 'README.md', 'unrelated change\n');
        commitAll(dir, 'no fragment');

        const without = changelogPy(dir, 'check', '--base', 'main', '--require');
        assert.equal(without.status, 1);
        assert.match(without.stderr, /no changelog fragment/);
        assert.match(without.stderr, /no-changelog/);

        // Without --require the same branch passes.
        assert.equal(changelogPy(dir, 'check', '--base', 'main').status, 0);

        write(dir, '.changelog/feature.txt', fragment('added', 'Fragment.'));
        commitAll(dir, 'add fragment');
        const withFragment = changelogPy(dir, 'check', '--base', 'main', '--require');
        assert.equal(withFragment.status, 0, withFragment.stderr);
        assert.match(withFragment.stdout, /fragment: \.changelog\/feature\.txt/);
    });

    test('--require counts an edited fragment but not a deleted one or the README', () => {
        const dir = makeRepo();
        write(dir, '.changelog/pending.txt', fragment('added', 'Pending.'));
        write(dir, '.changelog/doomed.txt', fragment('added', 'Doomed.'));
        commitAll(dir, 'pending fragments');
        branch(dir, 'feature');
        rmSync(join(dir, '.changelog', 'doomed.txt'));
        write(dir, '.changelog/README.md', 'Edited readme.\n');
        commitAll(dir, 'delete one, edit the readme');

        const deleted = changelogPy(dir, 'check', '--base', 'main', '--require');
        assert.equal(deleted.status, 1);
        assert.match(deleted.stderr, /no changelog fragment/);

        write(dir, '.changelog/pending.txt', fragment('added', 'Pending, reworded.'));
        commitAll(dir, 'edit a pending fragment');
        const edited = changelogPy(dir, 'check', '--base', 'main', '--require');
        assert.equal(edited.status, 0, edited.stderr);
        assert.match(edited.stdout, /fragment: \.changelog\/pending\.txt/);
    });

    test('make changelog-check passes BASE and REQUIRE through', () => {
        const dir = makeRepo();
        branch(dir, 'feature');
        write(dir, 'README.md', 'unrelated change\n');
        commitAll(dir, 'no fragment');

        const result = make(dir, 'changelog-check', 'BASE=main', 'REQUIRE=1');
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, /no changelog fragment/);
    });
});
