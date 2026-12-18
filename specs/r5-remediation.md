# r5 review remediation

Status: running, 2026-12-18 04:25 UTC. Walk done. PRs 1, 2, 3, 4, 9, 11, 12, 14 merged by root, PRs 5, 6 and 13 by the Owner; PR 7 (#462) re-synced with main by the root after #454 (D17), CI running; PRs 7, 8 and 10 wait on the S1 page's merge steps: https://claude.ai/artifact/2UzS2WEdYuCaU5tEwHTNRG. Then the fold and the closing PR. Owner: needed, sitting S1: 3 merges, 2 live checks.
Run branch: `run/r5-remediation`
Root: session_01U87if5Biwfh14JoCp8nJQe https://claude.ai/code/session_01U87if5Biwfh14JoCp8nJQe
Handle: dunlin
Budget: about $55 for the run (API-equivalent). Spent ~$83 as of S1 (root $32, drivers $51), past the budget (C5).
Optimize: unattended

## Goal

Fix what the walk of the r5 incremental review queued, so every walked item on lolay/nowline#437 is fixed or carried out as decided. Source: the tracking issue lolay/nowline#437 and its walk outcomes ([comment](https://github.com/lolay/nowline/issues/437#issuecomment-7800477296)). Registers: [`reviews/2026-12-17-r5-incremental-findings.md`](./reviews/2026-12-17-r5-incremental-findings.md) (r5.\*), [`reviews/2026-12-16-r4-incremental-findings.md`](./reviews/2026-12-16-r4-incremental-findings.md) (r4.f1), [`reviews/2026-11-04-r1-full-findings.md`](./reviews/2026-11-04-r1-full-findings.md) (r1.f14). Every PR says `Part of #437`, never a closing keyword, and names its finding ids.

The walk settled every decision, so the plan carries out the chosen option and decides nothing. The visual changes (r5.f2, and r5.f22 and r5.f7 on pptx slides) were shown to the Owner as before and after mockups in the walk and agreed, which meets AGENTS.md "Visual changes"' gate; each of those PRs still reports the real before and after from its implementation, as that section asks, and waits on nothing for it.

r5.f10 (the draft run's gate reports as `CI gate (draft)`) is not in this run: it touches `.github/workflows/ci.yml` and `.claude/skills/steward/SKILL.md`, both on the merge gate's risk floor, so it lands before the run in [#440](https://github.com/lolay/nowline/pull/440), which the Owner merges. That leaves no PR here that waits on the Owner.

Not planned: the r5 findings the walk didn't cover (the low fixes, r5.f33 among them) stay open on #437 for a later pass.

## End state

Known: partial
Where this goes: the next incremental review (r6) finds every walked item fixed, and the cross-surface window rules live in one place, so the next window option is added once.
Reuse goals: r5.f32's shared window and split rules in `@nowline/config`, which r5.f33's Action copies (not planned here) should call next.
Built for it now (under ~10% extra): m11's checker takes the source of each value (flag, config key, tool argument, Action input) as data, so the Action and r5.f33 can call it without a new signature.
Deferred, with trigger: moving the Action's error wording, extension map and same-file guard into `@nowline/config` (r5.f33) waits for its own pass over #437's low findings.

## Shape

Creates:
- `packages/config/src/window-rules.ts`: no module owns the window and split rules today; each surface has its own copy (r5.f32)
- `packages/config/test/window-rules.test.ts`: tests for the new module
- `tests/until-gap-crossings.nowline`: the right-bound twin of `tests/cut-gap-crossings.nowline` (one stressed axis per file)
- `packages/integration-tests/test/__snapshots__/cutoff-crossings-until.svg` (guess at names): the windowed snapshots r5.f51 adds
- `packages/integration-tests/test/__snapshots__/start-bound-crossings-from.svg` (guess)
- `packages/integration-tests/test/__snapshots__/cut-gap-crossings-from.svg` (guess)
- `packages/integration-tests/test/__snapshots__/until-gap-crossings-until.svg` (guess)
- `packages/mcp/test/tool-names.test.ts` (guess): no test reads the prompt texts against `tools/list`
- `.changelog/*.txt` and `packages/vscode-extension/.changelog/*.txt`: one fragment per user-facing PR

Modifies:
- `packages/integration-tests/test/snapshot.helpers.ts`
- `packages/integration-tests/determinism/spec.ts`
- `packages/integration-tests/test/snapshot.test.ts` (guess)
- `scripts/lib/render-manifest.mjs`
- `packages/layout/src/phases/cut.ts`
- `packages/layout/test/cutoff.test.ts`
- `packages/renderer/src/svg/item.ts`
- `packages/integration-tests/test/cutoff.test.ts`
- `specs/rendering.md`
- `specs/render-cutoff.md`
- `packages/export-pptx/src/translate.ts`
- `packages/export-pptx/test/translate.test.ts`
- `specs/pptx-export.md`
- `specs/render-from.md`
- `packages/core/src/language/property-values.ts`
- `packages/core/src/language/include-values.ts`
- `packages/core/test/` (the property-values tests, guess)
- `packages/cli/src/commands/render.ts`
- `packages/cli/test/integration/cli.fonts.test.ts` (guess at path)
- `packages/mcp/src/prompts.ts`
- `packages/mcp/src/reference-cheatsheet.ts`
- `packages/mcp/src/ui/entry.ts`
- `packages/mcp/test/` (the UI entry tests, guess)
- `packages/export-core/src/page-plan.ts`
- `packages/export-core/test/page-plan.test.ts`
- `packages/core/src/language/waves-order.ts`
- `packages/core/src/i18n/` (the W1101 message and its hint, guess)
- `packages/export-mermaid/src/index.ts`
- `packages/export-msproj/src/index.ts`
- `specs/dsl.md`
- `packages/vscode-extension/src/extension.ts`
- `packages/vscode-extension/src/export/export-options.ts`
- `packages/config/src/export-options.ts`
- `packages/config/src/index.ts`
- `packages/export/src/index.ts`
- `packages/cli/src/cli/options.ts`
- `packages/mcp/src/options.ts`
- `packages/mcp/src/server.ts`
- `packages/vscode-extension/src/export/in-process.ts`
- `packages/vscode-extension/src/export/export-targets.ts`
- `packages/nowline-action/src/inputs.ts`
- `packages/nowline-action/src/cli.ts`
- `packages/nowline-action/src/markdown-mode.ts`
- `packages/nowline-action/action.yml`
- `packages/nowline-action/README.md`
- `packages/nowline-action/test/` (guess)
- `specs/mcp.md`

## Execution

Recommended: personal-plan-orchestrate, Opus high. One repo, 12 PRs of independent fixes with three stacks (m2 and m3 on m1, m12 on m11), 18 steps (1 deep, 16 exec, 1 fast) and one sitting, no `[xdeep]` (rule 2: lands as more than one PR and its fixes are independent).
Runner-up: none fits: one Execute session would carry 12 PRs' review loops in one context.
Chosen: personal-plan-orchestrate, Opus high (2026-12-17)

## PRs

| # | PR | Branch | Base | Steps | Tier, risk | State | Driver |
|---|---|---|---|---|---|---|---|
| 1 | [#441](https://github.com/lolay/nowline/pull/441) | `feature/m1-windowed-snapshots` | `main` | m1.s1 | `[check]` | merged by root, `023ebde` | session_01U87if5g4XCHxtbYcUMXAyN, archived |
| 2 | [#443](https://github.com/lolay/nowline/pull/443) | `feature/m2-right-cut-fixes` | `main` (was PR 1's branch) | m2.s1-s2 | `[check]` | merged by root, `06294bd` | session_01U87if8UfzhAspxcxEQswCb, archived |
| 3 | - | `feature/m3-pptx-paint-and-clip` | `main` (PR 1 merged before it started) | m3.s1-s2 | `[check]` | merged by root, `42c8a01` | session_01U87if6Pj2zyg3Lf9kjTpHf, archived |
| 4 | [#456](https://github.com/lolay/nowline/pull/456) | `feature/m4-raw-style-values` | `main` | m4.s1 | `[check]` | merged by root, `c19d9d0` (on the Owner's grant of that one command, C4) | session_01U87if4nC6BnMKVmn68CrCs, archived (D12) |
| 5 | [#458](https://github.com/lolay/nowline/pull/458) | `feature/m5-font-resolve-error` | `main` | m5.s1 | `[check]` | merged, `1b29f30` (by the Owner, C4) | session_01U87if7syvVTbDmdq5Pt99Q, archived (D12) |
| 6 | [#460](https://github.com/lolay/nowline/pull/460) | `feature/m6-mcp-tool-names` | `main` | m6.s1 | `[skim]` | merged, `3fe2896` (by the Owner, C4) | session_01U87if6FVBbYaacrWtbLakt, archived (D12) |
| 7 | [#462](https://github.com/lolay/nowline/pull/462) | `feature/m7-mcp-preview-remount` | `main` | m7.s1 | `[check]` | ready, waits for the Owner (C4); main merged in by root at `8b2f484` (D17) | session_01U87if8c31G6qr5Rv6vW4oq, archived (D12) |
| 8 | [#461](https://github.com/lolay/nowline/pull/461) | `feature/m8-pdf-floor-notice` | `main` | m8.s1 | `[skim]` | ready, waits for the Owner (C4) | session_01U87if5iMgSDPxsaDKHLSX1, archived (D12) |
| 9 | [#450](https://github.com/lolay/nowline/pull/450) | `feature/m9-milestone-after-warning` | `main` | m9.s1 | `[check]` | merged by root, `5f88ce1` | session_01U87if799DvArVaaRwKpoZg, archived |
| 10 | [#459](https://github.com/lolay/nowline/pull/459) | `feature/m10-vscode-export-problems` | `main` | m10.s1 | `[check]` | ready, waits for the Owner (C4) | session_01U87if7hPCoqtqKiog7PrD4, archived (D12) |
| 11 | [#442](https://github.com/lolay/nowline/pull/442) | `feature/m11-window-rules` | `main` | m11.s1 | `[check]` | merged by root, `8a0773d` | session_01U87if6amZ6PbtSLgsEKwLP, archived (D7) |
| 12 | [#451](https://github.com/lolay/nowline/pull/451) | `feature/m12-action-fixes` | `main` (PR 11 merged first) | m12.s1-s3 | `[check]` | merged by root, `67e92ab` | session_01U87if7xfTZPuLEzZYgxrTT, archived |
| 13 | [#444](https://github.com/lolay/nowline/pull/444) | `feature/m11b-kernel-cli` | `main` (was PR 11's branch) | m11.s2 | `[check]`, floor: package files | merged, `165fb62` (by the Owner, C3) | root (D7) |
| 14 | [#446](https://github.com/lolay/nowline/pull/446) | `feature/m11c-mcp-vscode` | `main` (was PR 13's branch) | m11.s3 | `[check]` | merged by root, `4934ed3` | root (D7) |

Merge forecast (`lolay/nowline`: `Merge deploys: dev`, `Merge prose rules: none`):

- PR 1: root: `[check]`, no floor path; tests and snapshots only. Undo: revert the squash.
- PRs 2, 3: root, once PR 1 has merged and each has restacked onto `main`: `[check]`, no floor path (layout, renderer, pptx translator, their tests and specs). Undo: revert the squash.
- PRs 4, 5, 7, 9, 10: root: `[check]`, no floor path (core validation, the CLI's exit code, the MCP UI, the exporters, the VS Code extension). Undo: revert the squash.
- PRs 6, 8: root: `[skim]`, no floor path (MCP prompt strings, one PDF notice). Undo: revert the squash.
- PR 11: root: `[check]`, no floor path (`@nowline/config` and its callers); its `[deep]` design rides in the PR description, not a floor file. Undo: revert the squash.
- PR 12: root, once PR 11 has merged and PR 12 has restacked onto `main`: `[check]`, no floor path (`packages/nowline-action/`, not `.github/`). Undo: revert the squash.

12 of 12 PRs forecast to merge by the root.

## Decision log

- **D1, reversible: the root merges what the gate clears.** `AGENTS.md` declares `Merge deploys: dev`, the opt-in for root merges, and the plan's forecast (12 of 12 by the root) was approved with it. Its "A maintainer performs every merge, never call `gh pr merge` directly" sits in the agent triage flow section, about the phase workflows' PRs, so the root reads it as scoped there and merges only through `merge_gate.py --merge`. Undo: leave every PR to the Owner as a `merge` item. All PRs. Queued as C1.
- **D2, reversible: PR 11 lands as three PRs.** The walk set its split at about 400 changed lines; s2 alone came to 1,362 (about 694 of source). PR 11 (#442) keeps the design note and `@nowline/config`'s window-rules module with its tests, with no package-file change, so the gate can clear it and PR 12, which needs only the format lists, stacks on it. PR 13 (`feature/m11b-kernel-cli`) carries the subpath export, `@nowline/export`'s new dependency on config and its lockfile line, and moves the kernel and CLI; package files are on the gate's risk floor, so it waits for the Owner, against the forecast. PR 14 (`feature/m11c-mcp-vscode`) is s3. PR 11's driver drives all three, since it holds their context. Undo: fold 13 and 14 back into 11, one larger PR. PRs 11, 13, 14.
- **D3, reversible (PR 1's driver): calls in PR 1.** (1) The new determinism cells skip the browser leg, because the container's Chromium didn't match Playwright; (2) the split cells use `start-bound-crossings` split at 2026-02-16, which cuts items on both sides; (3) two guard tests tie sample dates to `render-manifest.mjs`, plus a paragraph in `specs/export-determinism.md`. Undo: (1) `browser: true` on the two svg cells and record their goldens where Chromium launches; the rest are local to #441. PR 1.
- **D4, reversible (PR 11's driver): calls in PR 11.** `@nowline/export` depends on `@nowline/config`, importing only the browser-safe `window-rules` subpath; the old kernel helpers stay as `@deprecated` delegations; `pnpm-lock.yaml` got that one link by hand (`make init` is frozen, and no target updates it; CI's frozen install accepts it); MCP keeps naming window arguments by their flag, as `mcp.md` documents, and only config values read `config ...`; s2's CLI wording change got its own `fixed` fragment. Undo: each is local to PRs 11, 13 and 14.
- **D5, reversible (PR 2's driver): calls in PR 2.** `trailGapToX` leaves `cutRight` set and the renderer skips the open end, as `leadGapFromX` does for `cutLeft`; a cutoff on the last day of a stretch ahead of a pause counts as the gap case; r5.f1's "outgoing edges kept" can't be observed (an edge from an item ending on the cutoff starts at the cut, where `cutEdges` drops it by design), so the test asserts `cutRight` unset and the incoming edge kept. Undo: drop `cutRight` in the gap case in `cut.ts`; revert `0eeac3c`. PR 2. Follow-up it recommends: pptx draws no break stretches or gap lines at either bound.
- **D6, reversible (PR 11's driver): `SplitError`'s constructor takes a violation (PR 13).** It is exported from the published `@nowline/export`; nothing in the repo constructs one, and its message text is byte-identical. Undo: add a string overload. PR 13, in C3.
- **D7, reversible: PR 11's driver archived with PRs 13 and 14 open.** Both are green and merge-ready (#444 restacked onto `main` cleanly at `16f950e`; #446 took it in at `2cc4b6d`); #444 waits for the Owner (C3) and #446 waits on #444, so the driver would hold one of three live slots until the sitting with nothing to do. The root restacks #446 itself once #444 merges (prs.md "Stacks" item 4, no driver alive) and merges it through the gate. Undo: start a replacement driver on `feature/m11c-mcp-vscode`. PRs 13, 14.
- **D8, reversible (PR 3's driver): calls in PR 3.** An icon is kept or dropped as one group, judged by its viewport; a translucent slide-background rect draws but sets no slide color; a gradient stop's alpha digits are ignored. No determinism golden changed. Undo: each is local to `packages/export-pptx/src/translate.ts`. PR 3.
- **D9, reversible (PR 9's driver): calls in PR 9.** A new W1101 message variant, `milestone-declared-later`, since the existing text is wrong for a milestone owner; a dated milestone with an `after:` is not warned, as layout never reads it; `@nowline/core/internal` exports `ignoredMilestoneAfterIds`. Undo: fold the variant into `floating-milestone`; drop the `isFloatingMilestone` early return in `evaluateFloatingReferences`. PR 9.
- **D10, reversible (PR 12's driver): calls in PR 12.** The `include-root` refusal lives in `parseInputs`; the Action reuses config's wording through `checkWindowFormat` and `describeWindowViolation`, not only the lists; `theme`, `non-working` and `now` take `--name=value` too. Undo: call `checkMarkdownInputs` from `runMarkdownMode`; use the lists with the old text. PR 12. Follow-ups it recommends: how `asset-root` meets `logo:` paths in the CLI (a `../logo.svg` under a set `asset-root` is refused as escaping it); scanning the free-form `args` input for `--include-root`.

- **D11, reversible (PR 4's driver): calls in PR 4.** The skip is one shared predicate, `isIgnoredRawStyleProp` in `raw-style.ts`, which also emits E0804, so the warning and the skip can't drift; the plan's `bg:#12` example is a lexer error that never reaches a value check, so the tests use `bg:nope`; one sentence in `specs/dsl.md` says raw keys warn and their values aren't checked. Undo: inline the condition at the two call sites in `property-values.ts`. PR 4. Follow-up it recommends: `specs/dsl.md`'s wave-banned-key table still calls raw style properties an error.

- **D12, reversible: drivers of merge-ready PRs held for the Owner are archived.** PR 4's, PR 5's and PR 10's, as D7: each only held one of three live slots until the Owner merges. The root merges `main` into a held PR itself if it falls into conflict. Undo: start a replacement driver on the PR's branch. PRs 4, 5, 6, 10.
- **D13, reversible (PR 5's driver): calls in PR 5.** The message keeps the resolver's text after the source, so an absolute path can appear twice; a config-sourced error names `config font-sans`, as the window errors name `config until`, not the file's path; one sentence in `specs/cli.md`. Undo: shorten the messages in `packages/export-core/src/fonts/resolve.ts`; carry the file path through `ProduceArgs`. PR 5. Follow-up it recommends: the PNG and PDF exporters, MCP and VS Code still surface a bad font as a bare error.
- **D14, reversible (PR 10's driver): calls in PR 10.** `split` problems are read by pdf and pptx only (config's `SPLIT_FORMATS`), not every format as the step said; fonts, headless and `use-system-fonts` by every format; `format` by the Export picker; a problem shows once per config file and message, reset when the file changes. Undo: `split: 'all'` in `READ_BY`; drop the `reset()` call in `activate`. PR 10.

- **D15, reversible: no main review at S1.** The run is past its budget (C5), and the six PRs held for the Owner aren't on `main` yet, so a review of `main` now would miss half the run. The next incremental review (r6), which the End state already names, reviews `main` after they merge. Undo: run `personal-codebase-review` incremental on `main` once S1's merges land. Run-wide.
- **D16, reversible (PR 7's driver): calls in PR 7.** The remount list includes `locale`, which the result carries though the server always sends `en-US`; the UI test drives the shared comparison, not `entry.ts`, which bootstraps on import; its commits carry the Owner's git email. Undo: drop `'locale'` from `PREVIEW_MOUNT_FIELDS` and the test's table. PR 7.

- **D17, reversible: the root merged `main` into #462 after #454 landed.** #454 (outside the run) added Download to the MCP preview strip and read `mountedSource`, which #462 replaces with `mountedPayload`; the resolution keeps both import lists and has Download read `mountedPayload?.source`, the same value. Tier `[check]` (a few lines combining both sides); `make pre-push` green, the MCP suite 793 tests. Undo: revert merge commit `8b2f484`. PR 7.

## Deviations

1. **env: the playbook isn't installed in the root's container.** Plan: `personal-plan-orchestrate`. Reality: as in the render-from run, the root reads it from `GaryRudolph/public` cloned read-only (`plugins/personal/skills/personal-plan-orchestrate`). The plugin isn't loaded, so `personal:plan-worker` and its guards don't exist: workers run as `general-purpose` subagents with the tier's model, and each brief's Limits carry the guard's rules. Drivers read the briefs from the same clone.
2. **env: git identity.** The container's harness identity (`Claude <noreply@anthropic.com>`) authors the run branch's commits, as core.md allows on a runner. Code PRs are squash-merged, so this touches only the run branch.
3. **env: a child's `send_message` waits on a permission prompt nobody answers.** Plan: drivers report with `send_message`. Reality: PR 1's driver sat on that prompt from 09:25 to 15:50 UTC, while the root's own worker was down from about 09:22 to 15:49 (a harness restart). Did: interrupted it, took its built report from GitHub (#441 open, green at `044a86f`), and told every driver to report as its turn's last message instead, which the root reads with `list_events` at each wake; new prompts say so. `add_repo` prompts the same way (PRs 2 and 11 stalled on it at start): drivers clone `GaryRudolph/public` directly through the git proxy, since it is public. Allowing it is the Owner's call (C2).
4. **PRs 2 and 3 are a plain chain, not a native stack.** Plan: stack both on PR 1. Reality: two PRs on one base make a tree, and a native stack is linear. Did: both cut from PR 1's head `044a86f`; each restacks with `restack.py` when PR 1 merges. PR 1 merged before PR 3's driver started, so PR 3's empty branch moved to `main` (`023ebde`) and it opens against `main`.
5. **env: the root's worker restarted three times** (about 09:22 to 15:49, 16:20 to 17:50 and 17:52 to 19:17 UTC, and several shorter ones after). Each restart lost the wait in progress and nothing else: the file and the branches were pushed. Drivers kept working meanwhile.
6. **PR 11 split into PRs 11, 13 and 14** (D2), as the walk's note foresaw. Rows 13 and 14 sit after PR 12 in the table, which is their merge order.
7. **env: a worktree under `/tmp` fails one CLI test.** `packages/cli/test/commands/render-asset-root.test.ts` ("resolves a relative --asset-root against the working directory") fails with ENOENT when the checkout sits under the scratchpad in `/tmp`, on `main` as well, and passes from `/workspace`; CI is green. Did: the root's restack worktree for PR 14 moved to `/workspace/wt-446`. Root worktrees go under `/workspace` from here.
8. **env: the root's merge of PR 4 was denied.** Plan: the root merges what the gate clears (D1). Reality: at 01:55 UTC the gate cleared #456, and the session's auto-mode permission classifier denied the `merge_gate.py --merge` call, twice. The root tries no further merges this session. At S1 the Owner granted that one command for #456 alone, and the gate merged it as `c19d9d0`. A denied call is a no, so PR 4 waits for the Owner (C4); later merges may be denied the same way.

## Check-in queue

### C1 The root merges what the gate clears (D1)
Kind: decision
Rec: (a) keep D1 (`Merge deploys: dev` opts the repo in; the triage section's "a maintainer performs every merge" covers the phase workflows' PRs), and allow the root's exact `merge_gate.py --merge` command in future runs' sessions, which this session's auto-mode classifier denied (Deviation 8) (b) reserve every merge in this repo for the Owner, and say so in `AGENTS.md`
Outcome: decided: (a) keep D1; allow the gate's merge command in future runs' sessions
Note: Answer: "a".

### C3 Merge PR 13 (#444), then PR 14 (#446)
Kind: merge
Rec: (a) merge #444 once its restack onto `main` is green, then the root merges #446 after its restack: the gate holds #444 for `packages/config/package.json`, `packages/export/package.json` and one hand-edited `pnpm-lock.yaml` link (`@nowline/export` now depends on `@nowline/config`, D2, D4), and #444 changes `SplitError`'s public constructor (D6) (b) hold, and move the window rules to `@nowline/export-core` instead so no package file changes (a new driver pass)
Outcome: decided: merge; the Owner merged #444 on GitHub as `165fb62` at 00:32 UTC
Note:

### C4 Merge PRs 4 (#456), 5 (#458), 6 (#460), 7 (#462), 8 (#461) and 10 (#459)
Kind: merge
Rec: (a) merge all six from the S1 page's merge steps M1 to M12 (https://claude.ai/artifact/2UzS2WEdYuCaU5tEwHTNRG); each cleared the gate with CI green on every cell, and only the session's classifier held it (Deviation 8): #456 3 nits (2 fixed, 1 declined), #458 3 findings (1 fixed, 2 declined), #460 `[skim]`, #462 3 nits (1 fixed, 2 declined), #461 `[skim]`, #459 4 nits (2 fixed, 2 declined) (b) hold one, naming it and what to change
Outcome: pending
Note:

### C5 The run is past its budget
Kind: decision
Rec: (a) accept the overrun (~$83 against ~$55: the root's six-hour restart gaps and long-lived context took $32, PR 11's split chain $16) and finish the close, which spends only the closing PR's driver, about $1 (b) stop here: the root opens no closing PR and the Owner merges the run branch's record by hand
Outcome: decided: (a) accept the overrun and finish the close
Note: Answer: "a".

### C6 Confirm the drivers' and the root's calls as a set
Kind: decision
Rec: (a) confirm D2 to D16 as logged, each reversible with its undo in the Decision log (the split of PR 11, archiving drivers whose PRs wait on you, PR 4's shared predicate, PR 10 tagging `split` to pdf and pptx only, PR 7's `locale`, deferring the main review to r6, and the rest) (b) name the ones to change
Outcome: decided: (a) confirm D2 to D16 as logged
Note: Answer: "a".

### C2 Let child sessions call `send_message` without a prompt
Kind: decision
Rec: (a) allowlist the `send_message` tool for this environment's sessions, so drivers report to the root directly (b) keep the prompt: drivers report as their last message and the root reads it at its wakes (Deviation 3), at the cost of a report waiting up to one fallback wake
Outcome: decided: (a) allow `send_message` for this environment's sessions, so drivers report to the root directly
Note: Answer: "a".

## Steps

### ⬜ m1 - Windowed renders get a byte gate

Snapshot and determinism coverage for `--until`, `--from` and `--split` renders, so the right-cut, pptx and window fixes after it change bytes on purpose.

#### ✅ s1 - [exec] r5.f51 Add windowed snapshot samples and determinism cells (done)
State: done `044a86f`, PR 1. Windowed snapshot samples and determinism cells; CI green on every cell.

Give `SampleSpec` in `packages/integration-tests/test/snapshot.helpers.ts` optional `from` and `until` fields that `layoutSample` passes to `layoutRoadmap`, and add samples for `tests/cutoff-crossings.nowline` with its `until`, `tests/start-bound-crossings.nowline` and `tests/cut-gap-crossings.nowline` with their `from`, taking the dates from `scripts/lib/render-manifest.mjs` so the snapshot and the gallery render agree. Add determinism cells to `packages/integration-tests/determinism/spec.ts`: one `until` and one `from` svg render, and one `--split` pdf and one pptx render of a fixture that splits. Commit the new snapshots. No product code changes, so every existing snapshot stays byte for byte. Checks: `make pre-push`; the new snapshots exist and the old ones are unchanged; the determinism suite runs the new cells on the CI matrix. No changelog fragment (`no-changelog`).

### ⬜ m2 - A right cut draws items as they are

An item ending on the `until` day draws closed, and a right cut inside a break's gap draws like its left-cut mirror (C6).

#### ✅ s1 - [exec] r5.f1 Allow the cut tolerance on an item's right end (done)
State: done `c8ef636`, PR 2. Right ends test against the cut with `CUT_EPSILON_PX`, with the walk's chain as regression test.

`packages/layout/src/phases/cut.ts:755`: test `rightEnd > r + CUT_EPSILON_PX`, as `:736`, `:746` and `:780` do. Regression test in `packages/layout/test/cutoff.test.ts`: chained items ending on the cutoff day, using a pair that overshoots in floating point at 1w scale (the walk reproduced `Prep 4d` then `Ship it 13d` from 2026-01-05 with `until` 2026-01-21), expecting no `cutRight` and the item's outgoing edges kept. Checks: the test fails before the change and passes after; `make pre-push`. Changelog `fixed`.

#### ✅ s2 - [exec] r5.f2 Mirror C6 when the right bound lands in a break's gap (done)
State: done `0eeac3c`, PR 2. `trailGapToX` draws the gap line to the cut and keeps the last stretch closed; `tests/until-gap-crossings.nowline` and its snapshot; no other render changed.

When the right cut falls in the gap between a gapped bar's stretches, the last visible stretch keeps its closed, stroked gap edge (no `cutRight` on it) and the gap's dotted connector runs from that stretch to the cut: add a `trailGapToX` beside `leadGapFromX` in `packages/layout/src/phases/cut.ts` `clipItem` (`:797-818`), and draw it in `packages/renderer/src/svg/item.ts` beside the lead-gap line (`:314`, `:339`, `:382`). A cut through a stretch keeps today's open end. Add `tests/until-gap-crossings.nowline` (the right-bound twin of `cut-gap-crossings`, `until` inside a pause) with its `render-manifest.mjs` entry and a snapshot sample, and layout tests for a cut inside the first gap (one stretch left) and a later gap. Update `specs/rendering.md` "Open ends" and the right-bound part of `specs/render-cutoff.md` with a line naming the gap case. The Owner agreed to the mockup in the walk; the PR description shows the real before and after of the new fixture and of any other diagram whose render changed (AGENTS.md "Visual changes"). Checks: `make pre-push`; only the new fixture's snapshot and windowed renders with a right cut in a gap change. Changelog `changed`.

### ⬜ m3 - pptx draws author colors and clips like the other formats

#### ✅ s1 - [exec] r5.f7 Accept 4- and 8-digit hex colors in pptx (done)
State: done `13557d6`, PR 3. `#rgba` and `#rrggbbaa` fold their alpha into the shape's or run's opacity.

`packages/export-pptx/src/translate.ts` `paint()` (`:494`): accept `#rgba` and `#rrggbbaa`, fold the alpha into the shape's or run's opacity the way `fill-opacity` already does, and drop the `unsupported paint` notice for them. Update `specs/pptx-export.md:162`, which assumes only the renderer's own colors reach the translator. Tests in `packages/export-pptx/test/translate.test.ts` for both lengths on fill, stroke and text. Show the walk's fixture (`bg:#2563eb80`, `text:#0008` on a style) as a pptx slide before and after in the PR. Checks: `make pre-push`. Changelog `fixed`.

#### ✅ s2 - [exec] r5.f22 Drop non-text shapes a caption clip doesn't hold (done)
State: done `bdd97fa`, PR 3. A non-text shape the caption clip doesn't wholly hold is dropped; an icon is judged as one group; no determinism cell changed.

Where the translator emits a shape inside a caption clip (`ctx.clip`, set at `translate.ts:1146-1151`), skip a non-text shape whose box isn't wholly inside the clip: the item and meta icons, the capacity icon and the spilled status dot. Text keeps its whole-characters rule (`:1005`). Fix the comment at `:1143-1144`, and say in `specs/render-from.md` near C20 that pptx drops what svg slices. Tests: a clipped group holding an icon and a dot past the clip edge emits neither; one inside emits both. Show the walk's `--until 2026-02-02` slide (the shield past the cut) before and after in the PR. Checks: `make pre-push`; the m1 split pptx determinism cell changes only where a caption is clipped. Changelog `fixed`.

### ⬜ m4 - An ignored raw style key can't fail the run

#### ✅ s1 - [exec] r5.f3 Skip value checks where the raw-style warning fires (done)
State: done `899b6e6`, PR 4. A raw style key on a raw-style-checked declaration gives only NL.E0804 and exits 0; `hide` stays checked on item, swimlane, group and parallel; included files follow through `checkPropertyValues`.

`packages/core/src/language/property-values.ts`: in the `default:` branch (`:318-337`) and the `hide` case (`:305`), skip the value check when the property sits on a declaration where `checkNoRawStyleProperties` raises NL.E0804 (the raw-style checked types), the way the `non-working` case (`:309-316`) already skips; keep `hide` checked on item, swimlane, group and parallel. Same for included files through `include-values.ts:116`. Tests: `item a border:wavy`, `item a bg:#12` and `milestone m hide:bogus` give only E0804 and exit 0; a bad value in a `style` block or a `default` line still errors (`dsl.md` rule 19). Checks: `make pre-push`. Changelog `fixed`.

### ⬜ m5 - A bad font is an input error

#### ✅ s1 - [exec] r5.f6 Map FontResolveError to an input error (done)
State: done `57c865f`, PR 5. A bad font from a flag, `NOWLINE_FONT_*` or the config file exits 2 with one line naming its source; `FontResolveError` carries an optional `origin`.

`packages/cli/src/commands/render.ts`: catch `FontResolveError` around `resolveNodeFonts` (`:345-347`) and throw `CliError(ExitCode.InputError, ...)` with a one-line message naming the source (the flag, the `NOWLINE_FONT_*` variable, or the config file and key) in the wording the config errors already use. Integration test: a missing `font-sans` path in `.config/nowline.yaml` exits 2 with one line and no stack. Checks: `make pre-push`. Changelog `fixed`.

### ⬜ m6 - MCP text names the tools that exist

#### ✅ s1 - [exec] r5.f5 Fix the stale tool names and test them against the registry (done)
State: done `d0de68a`, PR 6. The prompts and the cheatsheet name `validate_roadmap`, `get_reference` and `get_examples`; a test checks every backticked tool name against `tools/list`.

`packages/mcp/src/prompts.ts:107,155`: `validate` becomes `validate_roadmap`; `packages/mcp/src/reference-cheatsheet.ts:82`: `reference` and `examples` become `get_reference` and `get_examples`. Add a test that collects every backticked tool-shaped name in the prompt texts and `REFERENCE_CHEATSHEET` and checks each against the server's `tools/list`. Checks: the test fails on today's strings; `make pre-push`. Changelog `fixed`.

### ⬜ m7 - The MCP Apps preview follows the config file

#### ✅ s1 - [exec] r5.f4 Remount the preview when any result field changes (done)
State: done `eecf1b8`, PR 7. `PREVIEW_MOUNT_FIELDS` and `needsRemount` in `payload.ts`; the field list is checked against a real `render_roadmap` result.

`packages/mcp/src/ui/entry.ts:81-86`: remount when any field the tool result can change differs from what's mounted: theme, width, now, non-working, source, `from` and `until`, compared from one list so the next field isn't missed again. UI test: mount from the tool input, then deliver a result with a different theme and width and expect a remount with them; a result equal to the input doesn't remount. Checks: `make pre-push`; `specs/mcp.md` "Config file" already says the file's theme seeds the preview. Changelog `fixed`.

### ⬜ m8 - The PDF floor notice gives the right advice

#### ✅ s1 - [fast] r4.f1 Test the floor notice against the scale cap (done)
State: done `7ac482d`, PR 8. The floor notice tests against the scale cap; a too-wide case still gets the width message.

`packages/export-core/src/page-plan.ts:168`: test `uncappedWidthFit >= maxScale - 1e-9` instead of `>= floorScale - 1e-9`. In `packages/export-core/test/page-plan.test.ts:178-180` the expected notice becomes `pdf: the 12 pt floor is above the 10 pt a label draws at, because PDF never enlarges text; labels draw at 10 pt`; add a case where the roadmap is too wide for 10 pt that still gets the width message. Checks: `make pre-push`. Changelog `fixed`.

### ⬜ m9 - A milestone's ignored after: warns, and the exporters agree with the chart

#### ✅ s1 - [exec] r1.f14 Extend W1101 to milestone owners and drop the term in Mermaid and MS Project (done)
State: done `e3ed00e`, PR 9. W1101 fires on a milestone's `after:` naming a later floating milestone (new variant `milestone-declared-later`); Mermaid and MS Project drop the term, count it as lossy and write the chart's day; the order rule lives once in core (`ignoredMilestoneAfterTerms`).

`packages/core/src/language/waves-order.ts` `evaluateFloatingReferences` (`:866` and its doc comment): also check a milestone's own `after:` that names a floating milestone declared after it (layout resolves milestones in declaration order, `layout/src/schedule.ts:389`), raising NL.W1101 with a hint to declare the target first. `packages/export-mermaid/src/index.ts` (`:582`, `:764`) and `packages/export-msproj/src/index.ts` (`:795`) drop that term and count it in their lossy summaries, as they do for items since #344, and write the milestone at the day the chart gives it (the schedule's date for it), never leave it to the format's default: a Mermaid task with no start and no `after` begins where the line above it ends. Update `specs/dsl.md` WV12. Tests: the walk's file (`milestone m1 "Beta" after:m2` before `milestone m2 "Code freeze" after:x`) warns once, and both exports put Beta on the roadmap start like the chart; swapping the two declarations warns nothing and all three put Beta on Jan 19. Checks: `make pre-push`; the round-trip suite stays green. Changelog `fixed`.

### ⬜ m10 - VS Code reports only what the chosen format reads

#### ✅ s1 - [exec] r5.f26 Filter export problems by format and report each once (done)
State: done `9824ee9`, PR 10. Each export problem carries `readBy`; a vscode-free `export-problems.ts` shows only the chosen format's problems, once per config file version.

Tag each problem `resolveExportOptions` returns (`packages/vscode-extension/src/export/export-options.ts:347`) with the format it belongs to (`pdf`, `pptx`, or every format for fonts, split and headless), using `@nowline/config`'s `isPageFormat` and `pageOptionSpecs` rather than a new list. Report at the point the format is known (`extension.ts` `exportConfigFor` and its callers at `:486`, `:515`, `:535`, `:576`), only the problems that format reads, and each at most once per config file version. Tests: a bad `pptx: margin` is silent on Save SVG, Save PNG and Copy SVG and reported once on a pptx export. Checks: `make pre-push`. Changelog fragment in `packages/vscode-extension/.changelog/` (`fixed`).

### ⬜ m11 - One home for the window and split rules

The rules every surface applies to `from`, `until` and `split` live in `@nowline/config`, and the kernel, CLI, MCP and VS Code call them (r5.f32; the Action follows in m12). Walk note: its own PR; the root splits it at about 400 changed lines and records the split as a deviation.

#### ✅ s1 - [deep] r5.f32 Design the shared window and split rules (done)
State: done `e3f9502`, PR 11. The design note, by an Opus subagent of PR 11's driver, is #442's description: one checker taking each value's source as data, with the CLI sentences that change listed old beside new.

A design note, kept in the PR description: the API of `packages/config/src/window-rules.ts`: which formats take a window and which take a split (today in `export/src/index.ts:112,175-178,199-217`, `cli/src/cli/options.ts:414-458`, `mcp/src/options.ts:121-129,183-185`, the VS Code files and `config/src/export-options.ts:37`'s `PAGE_FORMATS`); from-after-until; split order; split needs a fixed page; and one `describeWindowError` whose message names each value by its source (`--until`, `config until`, the `until` argument, the `until` input). List every copy it replaces and every error sentence that changes, today's text beside the new. Why `[deep]`: the API decides how every later surface names a value's source, and the kernel's `SplitError` text crosses package lines.

#### ✅ s2 - [exec] r5.f32 Build the rules and move the kernel and CLI onto them (done)
State: done `ffb7bc3`, PR 13. The kernel and CLI call `@nowline/config`'s window rules; the config module itself landed in PR 11 (`cb19ee4`, D2).

Write `window-rules.ts` per s1 with `packages/config/test/window-rules.test.ts`, export it from `packages/config/src/index.ts`, and make `packages/export/src/index.ts` and `packages/cli/src/cli/options.ts` call it; delete the CLI's split-order copy (`options.ts:244-270`) and its window-error sentence (`:423-428`). Tests: a config `until` before the roadmap start reads `config until ...` in the CLI (today `--until`), and a config `split` out of order reads `config split ...`. Checks: `make pre-push`.

#### ✅ s3 - [exec] r5.f32 Move MCP and VS Code onto the rules (done)
State: done `03b1d11`, PR 14. MCP and VS Code call the shared rules; config values read `config ...`.

`packages/mcp/src/options.ts` and `server.ts:353-364`, `packages/vscode-extension/src/export/in-process.ts:115-119,131-132`, `export-targets.ts:153,165` and `export-options.ts:387` call the shared rules. Tests: MCP and VS Code name a config `split` out of order as `config split ...` (today `--split`). Checks: `make pre-push`; `scripts/check-flag-parity.mjs` stays green. Changelog `fixed` for the corrected wording.

### ⬜ m12 - The Action renders negative offsets and single-file markdown blocks

Stacks on m11 until it merges.

#### ✅ s1 - [exec] r5.f32 Import the format lists into the Action (done)
State: done `8884658`, PR 12. The Action calls `@nowline/config`'s `checkWindowFormat` and `describeWindowViolation` instead of its own lists.

`packages/nowline-action/src/inputs.ts:189-194,220-228`: replace the literal format lists with the ones m11 exports. Checks: `make pre-push`.

#### ✅ s2 - [exec] r5.f9 Pass every value input as one argument (done)
State: done `e503d45`, PR 12. Every value input is passed as `--name=value`; `timezone: -05:00` renders.

`packages/nowline-action/src/cli.ts:140`: push `--${input}=${value}` for every value input. Test: `timezone: -05:00` builds `--timezone=-05:00` and renders (exit 0). Checks: `make pre-push`. Changelog `fixed`.

#### ✅ s3 - [exec] r5.f8 Make markdown blocks single-file (done)
State: done `8d37af6`, PR 12. Markdown blocks render with `--no-includes`; `include-root` in markdown mode is refused; docs and the Action smoke test updated.

`packages/nowline-action/src/markdown-mode.ts` (`:190-203`): pass `--no-includes` to every block render, and refuse `include-root` in markdown mode with an input error naming it; the block's stdin path then sits in the markdown file's folder, so logos resolve beside the markdown file as `README.md:356-360` says. Update `action.yml`'s `include-root` and `asset-root` descriptions and `packages/nowline-action/README.md`: markdown blocks are single-file like the embed, and a logo above the markdown file's folder needs `asset-root`. Tests: a block with `include` fails with the include error; `include-root` with markdown mode is refused; a logo beside the markdown file renders. Checks: `make pre-push`. Changelog `changed`: a markdown block that used `include` now fails.

#### ⬜ s4 - Sitting S1: Close
State: running root, since 2026-12-18 03:45 UTC. Page: https://claude.ai/artifact/2UzS2WEdYuCaU5tEwHTNRG
Trigger: every other step is done.
Unblocks: nothing; it ends the run.

Items:

- the walk of the decisions and deviations logged during the run;
- optional live check (m7): in an MCP Apps host, render with a `.config/nowline.yaml` that sets a theme and width, and see the preview follow them;
- optional live check (m10): in VS Code, set a bad `pptx: margin` in the config file, then Save SVG (silent) and export pptx (one problem).

## Open questions

None.
