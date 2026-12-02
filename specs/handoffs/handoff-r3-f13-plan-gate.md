# Handoff: r3.f13, gate agent plans on write permission

Branch `claude/loving-hopper-lb5we8`. Tracking issue lolay/nowline#315, register entry r3.f13. Owner picked option (a).

## Findings (the catch that deferred this)

- **Who posts the plan.** Real plan comments are posted as the PAT owner's user login, not a bot. Issues 21, 26 and 52 each have their `## Plan` by `GaryRudolph`, type `User`, association `MEMBER`. `agent-plan.lock.yml` posts through safe-outputs with `GH_AW_GITHUB_TOKEN`; `github-actions[bot]` is only the fallback when that secret is unset. So an allowlist of bot logins alone would reject every real plan. The permission check is what admits the real plan; the bot login stays as the fallback identity.
- **Can the agent read collaborator permission?** No. The agent job's github MCP tool allowlist (see `agent-deep.lock.yml` manifest) has no collaborator or permission tool, and the job token is `issues: read`, `contents: read`. A prompt instruction cannot do this check. It needs a pre-step script, like `verdict-author-gate.sh`.
- **Tokens and the OSS boundary.** The pre-step needs no new secret: gh-aw's own `pre_activation` already reads collaborator permission with `GITHUB_TOKEN` (`GH_AW_REQUIRED_ROLES: admin,maintainer,write`), so the same token works. No cross-repo write, so the OSS boundary is untouched.

## Done

- `.github/scripts/plan-author-gate.sh`: lists the issue's comments, keeps `## Plan` comments, walks newest to oldest, trusts `github-actions[bot]` (type Bot) or a user whose association is OWNER/MEMBER/COLLABORATOR and whose collaborator permission is `admin` or `write`. Prints `{"found":...}` JSON, optionally to `$PLAN_OUT`. Fails closed per author, and errors if the comment listing fails.
- `scripts/test/plan-author-gate.test.mjs`: nine cases (PAT-owner plan, bot plan, read-only member posting later, newest trusted wins, none trusted, lookup failure, bot-lookalike user, verdict first line, listing failure).

## Pending (blocked)

Wiring the script in changes workflow frontmatter, which means recompiling `agent-deep.lock.yml` and `agent-exec.lock.yml` with gh-aw compiler v0.90.0 (the lock headers pin it). Two problems:

1. The repo has **no Makefile target** for `gh aw compile` (the task named one). The locks say `gh aw compile`.
2. gh-aw is not installed here and the session can't get it: `gh extension install github/gh-aw` returns 403 (repo outside session scope) and `add_repo github/gh-aw` was denied by the auto-mode classifier.

Remaining work once a compiler is available:

1. Frontmatter of `.github/workflows/agent-deep.md` and `agent-exec.md`: add a pre-agent `steps:` entry that runs `.github/scripts/plan-author-gate.sh` with `REPO`, `ISSUE_NUMBER: ${{ github.event.issue.number }}`, `GH_TOKEN: ${{ github.token }}` and `PLAN_OUT` under the agent's readable temp path. Needs `contents: read` for checkout (already granted) and a checkout step if gh-aw doesn't add one.
2. Step 1 of `.github/agent-prompts/agent-deep.md` and `agent-exec.md` (line 26 area): replace the association rule with "use the plan comment named in the gate's answer file; if `found` is false, treat the plan as missing". Keep the completeness check and the plan-of-record pinning in Step 3.
3. Recompile both locks; confirm the answer file is readable by the agent inside the firewall (cannot be tested without running the workflow once).
4. `.github/AGENT_TRIAGE.md` line 140 and `agentic-prelude.md` section 2 describe the old rule; update both.
5. `make lint-workflows`, `make pre-commit`, label `no-changelog`, claim at `specs/reviews/r3/f13.md`, PR (`Fixes r3.f13`, `Part of #315`), tick r3.f13 in lolay/nowline#315, then personal-ship-pr.
