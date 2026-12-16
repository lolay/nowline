# Paged export refinements: include regions, footnote flow, a text-size floor

Status: finished, 2026-12-16 07:20 UTC. m1 (#425) and m2 (#423) merged by the Owner; the closing PR (row 3) brings this file, its history and the r4 register to `main`. Spent ~$41 before the closing PR (C8: finish, about $46). Owner: needed, to merge the closing PR when its driver reports.
Run branch: `run/paged-export-refinements`
Root: session_01U87if8SBRziWcpL7wqmeNg https://claude.ai/code/session_01U87if8SBRziWcpL7wqmeNg
Handle: kestrel
Budget: about $40 for the run (API-equivalent), raised from $15 by the Owner at the m2 check-in (C3). Spent ~$41 as of 07:10 UTC, over (C8): root $16.3 with the m1.s1 subagent, PR 1's driver $9.0, PR 2's driver $8.8, the r4 review $6.8; both drivers' subagents unknown (PR 1's s2+s3 subagent used about 330k tokens).

## Goal

Three follow-ups to m4.19's paged export ([`paged-export.md`](./paged-export.md) D6, D7), as milestone m4.20:

1. **Include regions across pages.** An isolated include taller than a page already breaks like a lane, but its marker row (its own anchors and milestones) stays on its first slice and its dashed border closes at the cut (Decision log, "Include regions, as built"). Build the two parts of D6 that waited: the marker row repeats at the top of each slice, and the border is open at the cut on both pages.
2. **Footnotes flow entry by entry.** They still come after the last lane, but fill the space left on the last lane page one entry at a time and continue on the next page, each part repeating the panel's "Footnotes" header. A region heading stays with its first entry.
3. **A readability-floor setting.** The floors (6 pt PDF, 8 pt pptx, for a 10 px label) become a per-format setting on every surface, with today's values as defaults. D6 deferred this "until a user needed one"; the Owner is that user.

**Pushback on change 2's expected payoff, measured.** The flow alone never removes a page. A footnotes-only page appears only when the footnotes can't all fit beside the last lanes, and the flow moves some of them onto the lane page while the rest still need a page. Over the 16 footnoted fixtures, as pptx 16:9 `blank`, pptx `title-and-content` and PDF letter `--pages auto`, the flow (prototyped against the built output) changes one render (`footnote-runs` as `title-and-content`: entry 1 moves onto slide 2) and no page count. `examples/platform-2026.nowline` as 16:9 `title-and-content` keeps its 4th slide: at the 8 pt floor, slide 3 has room for footnote 1 but not footnote 2, and today's scale search then grows the text to 8.25 pt to fill the 4 slides it needs anyway, which pushes footnote 1 off slide 3 too (by 2 px). Fitting both footnotes on slide 3 needs 7.66 pt. Five cases end on a footnotes-only page:

| Fixture, pptx | Text now | Text that drops the footnotes page |
|---|---|---|
| `platform-2026`, `title-and-content` | 8.25 pt, 4 slides | 7.66 pt (4 % under the floor) |
| `inline-date-corners`, `title-and-content` | 8.45 pt, 8 slides | 7.98 pt (0.3 % under) |
| `entity-owner-styles`, `title-and-content` | 9.22 pt, 4 slides | 7.36 pt (8 % under) |
| `footnote-runs`, `title-and-content` | 8.71 pt, 3 slides | 6.60 pt |
| `footnote-runs`, `blank` | 9.01 pt, 2 slides | 5.75 pt |

(`break-stress` also ends on one, but it is width-limited at 5.3 pt, so no rule here changes it.) So removing the near-empty page would need the text to go under the floor. Q1 settled it: the text size doesn't move for footnotes, so those pages stay, and the setting (change 3) is how a user trades text size for pages.

Every merge is the Owner's (`AGENTS.md`). Nothing here touches the DSL.

## End state

Known: partial
Where this goes: paged export's remaining Defer items (time-axis splitting, per-page footnotes, more named margins) wait on their triggers; nothing here is built toward them.
Reuse goals: the floor travels as one number from every surface to `planPages`, so a later format that pages (a print HTML view) takes the same key.
Built for it now (under ~10% extra): `planPages` takes the floor as an input instead of reading `PAGE_FLOOR_PT` (which stays as the defaults table), so a new paged format adds a default row and nothing else.
Deferred, with trigger: a pptx one-slide switch (`--pages 1` for pptx) waits for an ask; a floor of 1 pt already gives one slide in practice.

## Shape of the change

Expected tier: [study] (PR 1 changes paged renders; PR 2 adds a CLI flag, two config keys, two MCP fields and two VS Code settings)

| Area | Tag | Change |
|---|---|---|
| `packages/layout/src/paginate.ts` | [study] | region continuation inset holds its marker row; footnotes placed entry by entry |
| `packages/export-core/src/page-plan.ts` | [study] | the floor is an input |
| `packages/renderer/src/svg/page.ts`, `svg/include-region.ts` | [check] | region marker row repeated per slice; border open at the cut |
| `packages/integration-tests/test/paged-export.test.ts` | [check] | corpus properties for both |
| `packages/config/src/export-options.ts`, `option-docs.ts` | [study] | `pdf.min-text-size`, `pptx.min-text-size` |
| `packages/cli/src/cli/{argv-options,options,help}.ts` | [study] | `--min-text-size`, its `--pages` rule |
| `packages/mcp/src/{server,capabilities}.ts` | [study] | `pdf.minTextSize`, `pptx.minTextSize` |
| `packages/vscode-extension/package.json` and export code | [check] | `nowline.export.{pdf,pptx}.minTextSize` |
| `packages/nowline-action/src/flags.ts` | [skim] | `min-text-size` joins the svg/png-only exceptions |
| man pages, specs, READMEs, changelog | [skim] | wording |

Before and after for PR 1 come from the visual gate (m1.s1); PR 2 draws nothing new at its defaults.

| Surface | Today | After PR 2 |
|---|---|---|
| CLI | floor fixed: 6 pt PDF, 8 pt pptx | `--min-text-size 7.5` (points, for the format `-f`/`-o` picks) |
| Config | none | `pdf: min-text-size: 6`, `pptx: min-text-size: 8` |
| MCP `export_roadmap` | none | `pdf: { minTextSize }`, `pptx: { minTextSize }` |
| VS Code | none | `nowline.export.pdf.minTextSize`, `nowline.export.pptx.minTextSize` |
| Action | n/a | exception: "the action renders svg and png only" |

## Shape

Creates:
- `packages/layout/test/paginate-footnotes.test.ts` (m1.s3): unit cases for the flow; layout has no paginate test file today
- `.changelog/feature-m4.20-paged-regions-footnotes.txt` (m1.s4)
- `.changelog/feature-m4.20-min-text-size.txt` (m2.s4)
- `packages/vscode-extension/.changelog/feature-m4.20-min-text-size.txt` (m2.s3)
- `specs/handoffs/paged-export-refinements-review/` (m1.s4): review images, deleted in PR 1's last commit

Modifies:
- m1: `packages/layout/src/paginate.ts`, `packages/renderer/src/svg/{page,include-region}.ts`, `tests/paged-include-child.nowline`, `packages/integration-tests/test/paged-export.test.ts`, `packages/cli/test/integration/cli.paged.test.ts`, `packages/integration-tests/determinism/{spec.ts,hashes.json}`, `specs/{paged-export,rendering}.md`
- m2: `packages/export-core/src/{page-plan,index}.ts` and a parse module (guess: `page-grammar` or `units.ts`), `packages/export/src/index.ts`, `packages/config/src/{export-options,option-docs,index}.ts`, `packages/cli/src/cli/{argv-options,options,help}.ts`, `packages/cli/src/commands/render.ts`, `packages/cli/man/nowline.1`, `packages/cli/man/fr/nowline.1`, `packages/cli/README.md`, `packages/nowline-action/src/flags.ts`, `packages/mcp/src/{server,capabilities}.ts`, `packages/mcp/src/generated/skills.ts`, `plugins/nowline/skills/roadmap/SKILL.md`, `packages/vscode-extension/{package.json,README.md}`, `packages/vscode-extension/src/export/{export-options,export-targets,in-process}.ts`, their tests (`page-plan.test.ts`, `cli.paged.test.ts`, `mcp.smoke.test.ts`, `export-config.test.ts`, `export-options.test.ts`), `specs/{paged-export,cli,mcp,agent-skill,ide,milestones}.md`

## Execution

Recommended: personal-plan-orchestrate, Opus high. One repo, 2 PRs (one per milestone: PR 1 is a visual change with its own gate, PR 2 a public-surface change), 8 steps (7 exec, 1 fast), no [deep] or [xdeep]. The two PRs share only `specs/paged-export.md`, so they build at once; m1 stops at s1 for the visual gate while m2 goes on (rule 2).
Runner-up: two Execute sessions on Sonnet high, one per PR, started by hand in order (PR 2 after PR 1 merges). About half the cost (no root), but serial, and the visual-gate stop then idles its session.
Chosen: personal-plan-orchestrate, Opus high (2026-12-16)

## PRs

| # | PR | Branch | Base | Steps | Tier, risk | State | Driver |
|---|---|---|---|---|---|---|---|
| 1 | [#425](https://github.com/lolay/nowline/pull/425) | `feature/m4.20-paged-regions-footnotes` | `main` | m1.s1-s5 | `[study]`: changes paged renders and possibly pptx goldens | merged, `a315199` by the Owner 2026-12-16 07:08 UTC | session_01U87if7c2jiB2mTEEzk4Wb9 |
| 2 | [#423](https://github.com/lolay/nowline/pull/423) | `feature/m4.20-min-text-size` | `main` | m2.s1-s4 | `[study]`: new public flag, config keys, MCP fields | merged, `c675b0c` by the Owner 2026-12-16 05:04 UTC | session_01U87if5cCbDLPXHwdeBnoWs |
| 3 | - | `run/paged-export-refinements` | `main` | closing | `[skim]`: this spec, its history, the r4 register (D8) | - | - |

PR 1 and PR 2 touch different code and share only `specs/paged-export.md`. They can be built at once; whichever merges second merges `main` in and resolves that file, then reruns its checks. PR 2's `make lint` fails until the action's `FLAG_EXCEPTIONS` names `min-text-size` (D4's lint doing its job).

## Decision log

- **D8, reversible: the r4 register ships in the run's closing PR.** It is two Markdown files under `specs/reviews/`, on `review/m4.20-min-text-size` at `45270f0`; a PR of its own costs a driver, and PR 1 is a `[study]` visual change. Undo: open a PR from that branch. Closing PR.

## Deviations

1. **env: the playbook wasn't in the root's container.** Plan: `personal-plan-orchestrate`, Opus high. Reality: the skill isn't installed in this cloud session; the Owner had the root clone `GaryRudolph/public` read-only, and the root runs from `plugins/personal/skills/personal-plan-orchestrate` there. The plugin isn't loaded, so `personal:plan-worker` and its worker guard don't exist: workers run as `general-purpose` subagents with the tier's model set on the call, and the brief's Limits carry the guard's rules.
2. **env: Node 22, not 26.** The container has Node 22.23; `.nvmrc` pins 26.14. `make init` installs cleanly on 22. CI's canonical cell (Node 26) stays the gate.
6. **The main review's register stays on its branch.** Plan (checkin.md): the register ships through a driver like any PR. Did: the review session commits it on `review/m4.20-min-text-size` and opens no PR (D8). It reviewed d3821b9..9d9fa9b as briefed, not from r3's anchor 6a3c9d2 as the skill would, so it added no log row (C5). Findings: r4.f1 medium, a fix in this run's code, is m1.s5; r4.f2 (stale `make ci` wording from #422, not this run's code) and r4.f3 (the PDF `pages: auto` gate restated on five surfaces, D5's calls stand) are declined for this run and stay open in the register.


## Check-in queue

Empty.

## Steps

### ✅ m1 - Include regions and footnotes across pages (done)

Folded into [`paged-export-refinements-history.md`](paged-export-refinements-history.md).

- ✅ s1 - [exec] Design check and the visual gate: `0e973ff`, PR 1 ([#425](https://github.com/lolay/nowline/pull/425))
- ✅ s2 - [exec] Include regions across pages: `5450563`, PR 1 ([#425](https://github.com/lolay/nowline/pull/425))
- ✅ s3 - [exec] Footnotes flow entry by entry: `1782796`, PR 1 ([#425](https://github.com/lolay/nowline/pull/425))
- ✅ s4 - [exec] Goldens, docs and the after images: `6029835`, PR 1 ([#425](https://github.com/lolay/nowline/pull/425))
- ✅ s5 - [exec] Cap the PDF floor for the split decision (r4.f1): `1fd5198`, PR 1 ([#425](https://github.com/lolay/nowline/pull/425))

### ✅ m2 - A text-size floor setting (done)

Folded into [`paged-export-refinements-history.md`](paged-export-refinements-history.md).

- ✅ s1 - [exec] The floor as an input: `52ebb39`, PR 2 ([#423](https://github.com/lolay/nowline/pull/423))
- ✅ s2 - [exec] Config and CLI: `235a26a`, PR 2 ([#423](https://github.com/lolay/nowline/pull/423))
- ✅ s3 - [exec] MCP and VS Code: `1c86a4e`, PR 2 ([#423](https://github.com/lolay/nowline/pull/423))
- ✅ s4 - [fast] Docs sweep and changelog: `b8155ce`, PR 2 ([#423](https://github.com/lolay/nowline/pull/423))

## Open questions

- **Q1. A footnotes-only last page.** Answered: (b), 2026-12-16. The Owner's intent: footnotes never change the text size; they break between entries where the last lane page has room, and when not even the first fits, all of them move on. The flow (change 2) never saves a page by itself (Goal). (a) Flow, plus: when the last page would hold only footnotes, every page may draw up to 5 % under the floor to fold them onto the last lane page (Recommended): `platform-2026` as 16:9 `title-and-content` becomes 3 slides at 7.66 pt, `inline-date-corners` 7 slides at 7.98 pt; the other three keep their footnotes page. It mirrors `MIN_SPLIT_GAIN`, a page traded against a few percent of text size, and it bends the floor you set, so the floor's docs say "footnotes alone may pull text up to 5 % under it". (b) Flow only: the floor is strict; `platform-2026` keeps its 4th slide, which holds both footnotes, and a user who wants 3 slides sets the floor to 7.5 (change 3). (c) Flow, and on a footnotes-only last page hold the scale at the floor instead of growing it, so slide 3 keeps footnote 1 and slide 4 holds only footnote 2: smaller text for no fewer pages.
- **Q2. The setting's name and grammar.** Answered: (a), 2026-12-16. (a) `--min-text-size <pt>`, config `min-text-size` under `pdf:` and `pptx:`, MCP and VS Code `minTextSize`; the size the smallest regular text (a 10 px label) prints at, in points, as a bare number or `<n>pt`, 1 to 24 (Recommended): it says what the reader sees, the value reads the same in every format whatever its px-to-pt ratio, and it doesn't claim to be a font setting. (b) `--floor <pt>`: shorter, but means nothing without the docs. (c) A scale (`--min-scale 0.6`): exact, but the user must know PDF draws 1 px as 1 pt and pptx as 0.75 pt to pick one.
- **Q3. The floor with PDF `--pages 1`.** Answered: (a), 2026-12-16. (a) `--min-text-size` on the command line, or `pdf.minTextSize` in an MCP call, with PDF whose `--pages` resolves to `1` is exit 2 (`nowline: --min-text-size applies to pdf with --pages auto, and to pptx.`); a config key or VS Code setting is a stored preference and is simply unused then (Recommended): matches D1's answered Q3 (an explicit flag that can't apply is an error) and `--pages` with pptx. (b) Setting a floor implies `--pages auto`: one fewer flag, but two keys then decide whether PDF splits. (c) Accepted and ignored everywhere: silent.
