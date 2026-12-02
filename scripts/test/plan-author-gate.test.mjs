import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

// Drives .github/scripts/plan-author-gate.sh with a stub `gh` on PATH. The
// implement prompts once trusted any `## Plan` comment whose association was
// OWNER, MEMBER or COLLABORATOR, so a read-only org member could post a plan
// after the bot's and have it handed to Copilot (r3.f13).

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const gate = join(repoRoot, '.github', 'scripts', 'plan-author-gate.sh');

const skip = process.platform === 'win32' && 'the gate runs on Linux runners only';

describe('plan author gate', { skip }, () => {
    const stubDir = mkdtempSync(join(tmpdir(), 'plan-gate-'));
    const ghLog = join(stubDir, 'gh.log');
    const commentsFile = join(stubDir, 'comments.json');
    const planOut = join(stubDir, 'plan.json');
    // `gh api --paginate .../comments` prints the fixture; a collaborator
    // lookup prints that user's permission from FAKE_PERMISSIONS ("a=write,b=read"),
    // or fails like a 404 for anyone not listed.
    writeFileSync(
        join(stubDir, 'gh'),
        `#!/usr/bin/env bash
echo "$*" >> "${ghLog}"
[[ -z "\${FAKE_COMMENTS_FAIL:-}" ]] || exit 1
if [[ "$*" == *"/comments"* ]]; then cat "${commentsFile}"; exit 0; fi
if [[ "$*" =~ collaborators/([^/]+)/permission ]]; then
  user="\${BASH_REMATCH[1]}"
  IFS=',' read -ra pairs <<< "\${FAKE_PERMISSIONS:-}"
  for pair in "\${pairs[@]}"; do
    if [[ "\${pair%%=*}" == "$user" ]]; then echo "\${pair#*=}"; exit 0; fi
  done
fi
exit 1
`,
    );
    chmodSync(join(stubDir, 'gh'), 0o755);
    after(() => rmSync(stubDir, { recursive: true, force: true }));

    let nextId = 100;
    function plan({
        author,
        type = 'User',
        association = 'MEMBER',
        at,
        body = '## Plan\n\n### Goal\n\nx',
    }) {
        nextId += 1;
        return {
            id: nextId,
            html_url: `https://github.com/lolay/nowline/issues/9#issuecomment-${nextId}`,
            user: { login: author, type },
            author_association: association,
            created_at: at,
            body,
        };
    }

    function run(comments, permissions = '', extraEnv = {}) {
        rmSync(ghLog, { force: true });
        rmSync(planOut, { force: true });
        writeFileSync(commentsFile, JSON.stringify(comments));
        const result = spawnSync(gate, {
            env: {
                PATH: `${stubDir}${delimiter}${process.env.PATH}`,
                REPO: 'lolay/nowline',
                ISSUE_NUMBER: '9',
                PLAN_OUT: planOut,
                FAKE_PERMISSIONS: permissions,
                ...extraEnv,
            },
            encoding: 'utf8',
        });
        let answer;
        try {
            answer = JSON.parse(result.stdout);
        } catch {}
        return { result, answer };
    }

    test('picks the plan posted as the PAT owner, which is how agent-plan posts it', () => {
        const comments = [
            plan({ author: 'owner-pat', association: 'MEMBER', at: '2026-01-01T00:00:00Z' }),
        ];
        const { answer } = run(comments, 'owner-pat=admin');
        assert.equal(answer.found, true);
        assert.equal(answer.author, 'owner-pat');
        assert.equal(answer.permission, 'admin');
        assert.equal(answer.id, comments[0].id);
        assert.equal(JSON.parse(readFileSync(planOut, 'utf8')).id, comments[0].id);
    });

    test('accepts github-actions[bot] without a permission lookup', () => {
        const { answer } = run([
            plan({
                author: 'github-actions[bot]',
                type: 'Bot',
                association: 'NONE',
                at: '2026-01-01T00:00:00Z',
            }),
        ]);
        assert.equal(answer.found, true);
        assert.equal(answer.author, 'github-actions[bot]');
        assert.doesNotMatch(readFileSync(ghLog, 'utf8'), /collaborators/);
    });

    test('a read-only member posting after the real plan does not displace it', () => {
        const real = plan({ author: 'owner-pat', at: '2026-01-01T00:00:00Z' });
        const later = plan({
            author: 'reader',
            association: 'MEMBER',
            at: '2026-01-02T00:00:00Z',
        });
        const { answer } = run([real, later], 'owner-pat=admin,reader=read');
        assert.equal(answer.id, real.id);
        assert.equal(answer.author, 'owner-pat');
    });

    test('takes the newest of several trusted plans', () => {
        const older = plan({ author: 'owner-pat', at: '2026-01-01T00:00:00Z' });
        const newer = plan({ author: 'other-maint', at: '2026-01-03T00:00:00Z' });
        const { answer } = run([newer, older], 'owner-pat=admin,other-maint=write');
        assert.equal(answer.id, newer.id);
    });

    test('finds nothing when the only plans are from read-only or unassociated authors', () => {
        const comments = [
            plan({ author: 'reader', association: 'MEMBER', at: '2026-01-01T00:00:00Z' }),
            plan({ author: 'triager', association: 'COLLABORATOR', at: '2026-01-02T00:00:00Z' }),
            plan({ author: 'stranger', association: 'NONE', at: '2026-01-03T00:00:00Z' }),
        ];
        const { answer, result } = run(comments, 'reader=read,triager=triage');
        assert.deepEqual(answer, { found: false });
        assert.equal(result.status, 0);
        // The stranger is dropped on association alone, without an API call.
        assert.doesNotMatch(readFileSync(ghLog, 'utf8'), /collaborators\/stranger/);
    });

    test('fails closed when the permission lookup fails', () => {
        const { answer } = run([plan({ author: 'owner-pat', at: '2026-01-01T00:00:00Z' })]);
        assert.deepEqual(answer, { found: false });
    });

    test('does not treat a user account named like the bot as the bot', () => {
        const { answer } = run([
            plan({
                author: 'github-actions[bot]',
                type: 'User',
                association: 'NONE',
                at: '2026-01-01T00:00:00Z',
            }),
        ]);
        assert.deepEqual(answer, { found: false });
    });

    test('recognizes a plan behind the agent-verdict first line and ignores other comments', () => {
        const withVerdict = plan({
            author: 'owner-pat',
            at: '2026-01-01T00:00:00Z',
            body: 'agent-verdict: agent-exec\n\n## Plan\n\n### Goal\n\nx',
        });
        const chatter = plan({
            author: 'owner-pat',
            at: '2026-01-02T00:00:00Z',
            body: 'Looks good. ## Plan is fine by me.',
        });
        const { answer } = run([chatter, withVerdict], 'owner-pat=write');
        assert.equal(answer.id, withVerdict.id);
    });

    test('does not take a trusted comment that merely starts with the words ## Plan', () => {
        const real = plan({ author: 'owner-pat', at: '2026-01-01T00:00:00Z' });
        const musing = plan({
            author: 'owner-pat',
            at: '2026-01-02T00:00:00Z',
            body: '## Plan to revisit after v1.2\n\nnot a plan',
        });
        const { answer } = run([real, musing], 'owner-pat=admin');
        assert.equal(answer.id, real.id);
    });

    test('warns on the run summary when the permission lookup fails', () => {
        const { result } = run([plan({ author: 'owner-pat', at: '2026-01-01T00:00:00Z' })]);
        assert.match(
            result.stderr,
            /::warning::Could not read collaborator permission for 'owner-pat'/,
        );
    });

    test('fails the run when the comment listing fails, instead of reporting no plan', () => {
        const { result } = run([], '', { FAKE_COMMENTS_FAIL: '1' });
        assert.notEqual(result.status, 0);
    });

    test('writes job outputs a prompt can reference, empty when no plan is trusted', () => {
        const outFile = join(stubDir, 'github-output');
        const real = plan({ author: 'owner-pat', at: '2026-01-01T00:00:00Z' });
        writeFileSync(outFile, '');
        run([real], 'owner-pat=write', { GITHUB_OUTPUT: outFile });
        const found = readFileSync(outFile, 'utf8');
        assert.match(found, /^found=true$/m);
        assert.match(found, new RegExp(`^id=${real.id}$`, 'm'));
        assert.match(found, /^author=owner-pat$/m);
        assert.match(found, /^url=https:\/\/github\.com\/lolay\/nowline\/issues\/9#issuecomment-/m);

        writeFileSync(outFile, '');
        run([], '', { GITHUB_OUTPUT: outFile });
        assert.equal(readFileSync(outFile, 'utf8'), 'found=false\nid=\nurl=\nauthor=\n');
    });
});

// The prompts read the gate's answer; a workflow that drops the job, or a
// prompt that goes back to trusting association, reopens r3.f13.
describe('plan gate wiring', () => {
    for (const phase of ['deep', 'exec']) {
        test(`agent-${phase} runs the gate before the agent and the prompt defers to it`, () => {
            const md = readFileSync(
                join(repoRoot, '.github', 'workflows', `agent-${phase}.md`),
                'utf8',
            );
            assert.match(
                md,
                new RegExp(
                    `plan_gate:\\n\\s+if: github\\.event\\.label\\.name == 'agent-${phase}'`,
                ),
            );
            assert.match(md, /run: \.github\/scripts\/plan-author-gate\.sh/);
            assert.match(md, /needs\.plan_gate\.outputs\.url/);

            const lock = readFileSync(
                join(repoRoot, '.github', 'workflows', `agent-${phase}.lock.yml`),
                'utf8',
            );
            assert.match(lock, /\n {2}plan_gate:\n/);
            assert.match(
                lock,
                /GH_AW_NEEDS_PLAN_GATE_OUTPUTS_ID: \$\{\{ needs\.plan_gate\.outputs\.id \}\}/,
            );

            const prompt = readFileSync(
                join(repoRoot, '.github', 'agent-prompts', `agent-${phase}.md`),
                'utf8',
            );
            assert.match(prompt, /Trusted plan lookup/);
            assert.doesNotMatch(prompt, /Accept a plan comment only when its `author_association`/);
        });
    }
});
