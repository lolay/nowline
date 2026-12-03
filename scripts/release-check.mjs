#!/usr/bin/env node
// Read-only pre-flight for a release: the mechanical half of the "Pre-flight"
// section in specs/releasing.md. Run on `main` (or a `release/v*` line branch
// for a hotfix) before dispatching the Release workflow. `make release-check`
// calls it.
//
// It never commits, tags, pushes, bumps, dispatches a workflow or writes a
// tracked file (`git fetch` updates .git, nothing else). Each check prints
// PASS, FAIL or SKIP with a one-line reason, and the exit status is 1 when
// any check FAILs. After the checks it prints facts only (the changelog
// preview, entry counts, the current version) and the dispatch command as
// text. Which level to cut, and whether the changelog reads right, stay with
// the maintainer.
//
// Usage:
//   node scripts/release-check.mjs [--level patch|minor|major]
//
// Test seams (scripts/test/release-check.test.mjs): RELEASE_CHECK_GH and
// RELEASE_CHECK_MAKE name the gh and make executables, so a test needs no
// network and no real doctor.

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';

const REPO = 'lolay/nowline';
const GH = process.env.RELEASE_CHECK_GH || 'gh';
const MAKE = process.env.RELEASE_CHECK_MAKE || 'make';
const LEVELS = ['patch', 'minor', 'major'];
const LINE_BRANCH = /^release\/v\d+\.\d+$/;
// Conclusions that are not failures. Everything else on a completed run is.
const OK_CONCLUSIONS = new Set(['success', 'skipped', 'neutral']);
const KINDS = ['added', 'changed', 'deprecated', 'removed', 'fixed', 'security'];

// A sub-make inheriting the caller's MAKEFLAGS and MAKELEVEL prints directory
// banners into the preview and may warn about a jobserver it can't reach.
const subEnv = { ...process.env };
for (const key of ['MAKEFLAGS', 'MFLAGS', 'MAKELEVEL']) {
    delete subEnv[key];
}

function run(command, args, cwd) {
    const result = spawnSync(command, args, { cwd, env: subEnv, encoding: 'utf8' });
    return {
        status: result.error ? null : result.status,
        out: (result.stdout ?? '').trim(),
        err: (result.stderr ?? '').trim(),
        error: result.error,
    };
}

function lastLine(text) {
    return (
        text
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean)
            .at(-1) ?? ''
    );
}

// The most telling line of a failed command's output: triage's `[✗]` lines
// when there are any, else the last line that isn't make's own `*** Error`.
function failureDetail(result) {
    const lines = `${result.out}\n${result.err}`
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith('make:'));
    const marked = lines.filter((line) => line.startsWith('[✗]'));
    return marked.length > 0 ? marked.join('; ') : (lines.at(-1) ?? '');
}

const results = [];
function report(status, name, reason) {
    results.push(status);
    console.log(`${status.padEnd(4)}  ${name}: ${reason}`);
}

function parseArgs(argv) {
    let level = '';
    for (let i = 0; i < argv.length; i++) {
        if (argv[i] === '--level') {
            level = argv[++i] ?? '';
        } else {
            console.error(`release-check: unknown argument ${argv[i]}`);
            process.exit(2);
        }
    }
    if (level && !LEVELS.includes(level)) {
        console.error(`release-check: LEVEL must be one of ${LEVELS.join(', ')} (got '${level}')`);
        process.exit(2);
    }
    return { level };
}

const { level } = parseArgs(process.argv.slice(2));
const top = run('git', ['rev-parse', '--show-toplevel'], process.cwd());
if (top.status !== 0) {
    console.error('release-check: not inside a git checkout');
    process.exit(2);
}
const root = top.out;
const git = (...args) => run('git', args, root);

const releasableBranch = (branch) => branch === 'main' || LINE_BRANCH.test(branch);

// 1. Branch, tree, and HEAD against the remote.
function checkGit() {
    const branch = git('rev-parse', '--abbrev-ref', 'HEAD').out;
    if (releasableBranch(branch)) {
        report('PASS', 'branch', branch);
    } else if (branch === 'HEAD') {
        report('FAIL', 'branch', 'detached HEAD; check out main or a release/v* line branch');
    } else {
        report('FAIL', 'branch', `on ${branch}; release from main or a release/v* line branch`);
    }

    const dirty = git('status', '--porcelain').out;
    if (dirty === '') {
        report('PASS', 'clean tree', 'no uncommitted or untracked files');
    } else {
        const count = dirty.split('\n').length;
        report(
            'FAIL',
            'clean tree',
            `${count} uncommitted or untracked path(s); first: ${dirty.split('\n')[0].trim()}`,
        );
    }

    if (branch === 'HEAD') {
        report('FAIL', 'up to date', 'no branch to compare with the remote');
        return branch;
    }
    const fetch = git('fetch', '--quiet', 'origin', branch);
    if (fetch.status !== 0) {
        report(
            'FAIL',
            'up to date',
            `git fetch origin ${branch} failed: ${lastLine(fetch.err) || 'no output'}`,
        );
        return branch;
    }
    const remote = git('rev-parse', 'FETCH_HEAD').out;
    const head = git('rev-parse', 'HEAD').out;
    if (head === remote) {
        report('PASS', 'up to date', `HEAD ${head.slice(0, 9)} equals origin/${branch}`);
    } else {
        report(
            'FAIL',
            'up to date',
            `HEAD ${head.slice(0, 9)} differs from origin/${branch} ${remote.slice(0, 9)}`,
        );
    }
    return branch;
}

// 2 and 3: make targets whose own exit status is the answer.
function checkMake(name, args) {
    const result = run(MAKE, ['--no-print-directory', ...args], root);
    const label = `make ${args.join(' ')}`;
    if (result.status === 0) {
        report('PASS', name, `${label} passed`);
    } else if (result.status === null) {
        report('FAIL', name, `${label} could not run: ${result.error?.message ?? 'unknown error'}`);
    } else {
        const detail = failureDetail(result) || `exit ${result.status}`;
        report('FAIL', name, `${label} failed: ${detail}`);
    }
}

// gh api, JSON out through a jq filter. A null return means gh or the API
// could not answer, with the reason.
function ghJson(path, filter) {
    const result = run(GH, ['api', '-X', 'GET', path, '-q', filter], root);
    if (result.status === null) {
        return { unavailable: `gh not runnable (${result.error?.code ?? result.error?.message})` };
    }
    if (result.status !== 0) {
        return {
            unavailable: lastLine(result.err) || lastLine(result.out) || `gh exit ${result.status}`,
        };
    }
    try {
        return { data: JSON.parse(result.out) };
    } catch {
        return { unavailable: 'gh returned something that is not JSON' };
    }
}

// The contexts the branch's rulesets require. The set is what "green" means:
// a red run outside it (the review gallery publish, say) is not a release
// blocker. Returns `{ unavailable }` when the rules can't be read (the caller
// SKIPs), and an empty list when the branch requires nothing (every run counts).
function requiredContexts(branch) {
    const contextsOf = (name) =>
        ghJson(
            `repos/${REPO}/rules/branches/${encodeURIComponent(name)}`,
            '[.[] | select(.type == "required_status_checks") | .parameters.required_status_checks[] | {context, app: .integration_id}]',
        );
    const own = contextsOf(branch);
    if (own.unavailable || own.data.length > 0 || branch === 'main') {
        return own;
    }
    // A release/v* line branch often has no ruleset of its own: borrow main's.
    return contextsOf('main');
}

function checkRuns(sha) {
    const runs = [];
    for (let page = 1; ; page++) {
        const result = ghJson(
            `repos/${REPO}/commits/${sha}/check-runs?per_page=100&filter=latest&page=${page}`,
            '.check_runs | map({name, status, conclusion, app: .app.id})',
        );
        if (result.unavailable) {
            return result;
        }
        runs.push(...result.data);
        if (result.data.length < 100) {
            return { runs };
        }
    }
}

function runProblem(entry) {
    if (entry.status !== 'completed') {
        return `${entry.name} is still ${entry.status}`;
    }
    return OK_CONCLUSIONS.has(entry.conclusion) ? '' : `${entry.name} ${entry.conclusion}`;
}

// 4. CI on HEAD.
function checkCi(branch) {
    const head = git('rev-parse', 'HEAD').out;
    const result = checkRuns(head);
    if (result.unavailable) {
        report('SKIP', 'CI on HEAD', `not verifiable here: ${result.unavailable}`);
        return;
    }
    const rules = requiredContexts(branch);
    if (rules.unavailable) {
        // Without the ruleset there is no telling which runs are required.
        report(
            'SKIP',
            'CI on HEAD',
            `not verifiable here: branch rules unreadable: ${rules.unavailable}`,
        );
        return;
    }
    const required = rules.data;
    const scoped = required.length > 0;
    const problems = [];
    let counted = 0;
    if (scoped) {
        // A ruleset entry pins an app when it has an integration id; none means any app.
        const matches = (entry, rule) =>
            entry.name === rule.context && (!rule.app || entry.app === rule.app);
        const missing = required.filter(
            (rule) => !result.runs.some((entry) => matches(entry, rule)),
        );
        // ci.yml runs on pushes to main only, so a release/v* line tip normally has
        // no run of its own: the hotfix PR's checks ran on the PR, not this commit.
        if (branch !== 'main' && missing.length === required.length) {
            report(
                'SKIP',
                'CI on HEAD',
                `no required run on ${head.slice(0, 9)}; CI runs on main pushes and PRs, not on ${branch}. Check the hotfix PR's CI`,
            );
            return;
        }
        for (const rule of required) {
            if (missing.includes(rule)) {
                problems.push(`required check ${rule.context} has no run on ${head.slice(0, 9)}`);
            }
            for (const entry of result.runs.filter((entry) => matches(entry, rule))) {
                counted++;
                problems.push(runProblem(entry));
            }
        }
    } else {
        for (const entry of result.runs) {
            counted++;
            problems.push(runProblem(entry));
        }
    }
    const failed = problems.filter(Boolean);
    const scope = scoped
        ? `required (${required.map((rule) => rule.context).join(', ')})`
        : 'all runs (no required checks found for the branch)';
    if (failed.length > 0) {
        report('FAIL', 'CI on HEAD', `${failed.join('; ')}; scope: ${scope}`);
    } else if (counted === 0) {
        report('FAIL', 'CI on HEAD', `no check runs on ${head.slice(0, 9)}`);
    } else {
        const kind = scoped ? 'required run(s)' : 'run(s)';
        report('PASS', 'CI on HEAD', `${counted} ${kind} green on ${head.slice(0, 9)}`);
    }
}

// The secret names live in one place: the Required secrets table in
// specs/releasing.md.
function requiredSecrets() {
    const spec = readFileSync(join(root, 'specs', 'releasing.md'), 'utf8');
    const section = spec.split(/^## Required secrets\s*$/m)[1]?.split(/^## /m)[0] ?? '';
    return [...section.matchAll(/^\|\s*`([A-Z][A-Z0-9_]*)`\s*\|/gm)].map((match) => match[1]);
}

// 5. Secrets. Listing them needs admin; a 403 or 404 is "can't tell", never a failure.
function checkSecrets() {
    const names = requiredSecrets();
    if (names.length === 0) {
        report(
            'FAIL',
            'secrets',
            'no secrets found in the Required secrets table of specs/releasing.md',
        );
        return;
    }
    const present = new Set();
    for (let page = 1; ; page++) {
        const result = ghJson(
            `repos/${REPO}/actions/secrets?per_page=100&page=${page}`,
            '.secrets | map(.name)',
        );
        if (result.unavailable) {
            report('SKIP', 'secrets', `not verifiable here: ${result.unavailable}`);
            return;
        }
        for (const name of result.data) {
            present.add(name);
        }
        if (result.data.length < 100) {
            break;
        }
    }
    const missing = names.filter((name) => !present.has(name));
    if (missing.length > 0) {
        report(
            'FAIL',
            'secrets',
            `missing from ${REPO}'s repository secrets: ${missing.join(', ')} (organization and environment secrets are not listed)`,
        );
    } else {
        report('PASS', 'secrets', `all ${names.length} present on ${REPO}`);
    }
}

// Parses `make changelog-preview` output: "== <file>" headers, "### Kind"
// headings, and one "- " (or "* ") bullet per entry (continuation lines are indented).
function summarizePreview(preview) {
    const files = [];
    let current = null;
    let kind = null;
    for (const line of preview.split('\n')) {
        const header = line.match(/^== (.+)$/);
        if (header) {
            current = { file: header[1], counts: {}, breaking: 0 };
            files.push(current);
            kind = null;
            continue;
        }
        const heading = line.match(/^### (.+)$/);
        if (heading) {
            kind = heading[1].toLowerCase();
            continue;
        }
        if (current && /^[-*] /.test(line)) {
            // Legacy "## [Unreleased]" entries from before fragments sit above any "###".
            const key = kind ?? 'uncategorized';
            current.counts[key] = (current.counts[key] ?? 0) + 1;
            if (/^[-*] \*\*Breaking:\*\*/.test(line)) {
                current.breaking++;
            }
        }
    }
    return files;
}

function version() {
    try {
        return JSON.parse(readFileSync(join(root, 'packages', 'core', 'package.json'), 'utf8'))
            .version;
    } catch (error) {
        return `unreadable (${error.message})`;
    }
}

function main() {
    console.log(`release-check: ${REPO}`);
    const branch = checkGit();
    checkMake('doctor', ['doctor', 'MODE=release']);
    checkMake('changelog fragments', ['changelog-check', 'REQUIRE=1']);

    const preview = run(MAKE, ['--no-print-directory', 'changelog-preview'], root);
    const files = summarizePreview(preview.out);
    const pending = files.reduce(
        (sum, file) => sum + Object.values(file.counts).reduce((a, b) => a + b, 0),
        0,
    );
    if (preview.status !== 0) {
        report(
            'FAIL',
            'changelog pending',
            `make changelog-preview failed: ${lastLine(preview.err) || `exit ${preview.status}`}`,
        );
    } else if (pending === 0) {
        report(
            'FAIL',
            'changelog pending',
            'nothing pending; release-changelog would fail with "nothing to release"',
        );
    } else {
        report(
            'PASS',
            'changelog pending',
            `${pending} pending entr${pending === 1 ? 'y' : 'ies'}`,
        );
    }

    checkCi(branch);
    checkSecrets();

    console.log('\n== Facts');
    console.log(`current version: ${version()}`);
    for (const file of files) {
        const parts = [
            ...KINDS,
            ...Object.keys(file.counts).filter((kind) => !KINDS.includes(kind)),
        ]
            .filter((kind) => file.counts[kind])
            .map((kind) => `${kind} ${file.counts[kind]}`);
        console.log(`pending in ${file.file}: ${parts.join(', ') || 'none'}`);
    }
    const breaking = files.reduce((sum, file) => sum + file.breaking, 0);
    console.log(`entries starting with **Breaking:**: ${breaking}`);

    console.log('\n== Pending changelog (make changelog-preview)');
    console.log(preview.out || '(empty)');

    console.log('\n== Dispatch (printed, not run)');
    if (level && !releasableBranch(branch)) {
        console.log(`# not printed: ${branch} is not main or a release/v* line branch`);
    } else if (level) {
        console.log(`gh workflow run release.yml --repo ${REPO} --ref ${branch} -f level=${level}`);
    } else {
        console.log('# pass LEVEL=patch|minor|major to print the dispatch command');
    }
    console.log(`gh run watch --repo ${REPO}`);

    const failed = results.filter((status) => status === 'FAIL').length;
    const count = (status) => results.filter((entry) => entry === status).length;
    console.log(`\nrelease-check: ${count('PASS')} pass, ${failed} fail, ${count('SKIP')} skip`);
    process.exitCode = failed > 0 ? 1 : 0;
}

if (!existsSync(join(root, 'specs', 'releasing.md'))) {
    console.error('release-check: specs/releasing.md not found; run from the nowline checkout');
    process.exit(2);
}
main();
