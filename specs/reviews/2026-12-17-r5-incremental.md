Incremental review of `main` from 6a3c9d2 to 744a168 (121 commits, 74,468 changed lines, nine path slices), following r3, the last logged anchor. r4 reviewed three of these commits (d3821b9..9d9fa9b) without a log row; this review logs it beside r5. Register: `2026-12-17-r5-incremental-findings.md`.

## Review guide

Review tier: [skim], records only; the decisions below are the reading.
Verdict: 11 medium, 40 low; 6 decisions for you. The verifier confirmed all 53 candidates and merged 2.
Review time: ~8 min

## Decisions for you

1. **r5.f10 A draft's green `CI gate` can count after Ready for review.** Now: the draft run is Linux-only but publishes `CI gate`; until the ready run's gate queues, that green check satisfies the ruleset. Proposed: the draft run publishes `CI gate (draft)`. Options: rename it (recommended), fail the draft gate with a message, or accept the window.
2. **r5.f8 Action markdown mode with `include-root` moves the include and logo base to the root.** Options: a CLI `--stdin-path` the Action sets to the markdown file's directory (recommended), refuse `include-root` in markdown mode, or document it.
3. **r5.f2 An `--until` inside a break's gap leaves the bar open at the pause start.** Proposed: mirror the left cut's C6 rule, closed stretch plus a dotted connector to the cut (recommended), or keep today's open end. A visual change: before/after first.
4. **r5.f22 Windowed pptx clips caption text only; icons and the spilled dot pass the cut.** Options: drop non-text shapes not wholly inside the clip (recommended), or document text-only clipping.
5. **r5.f26 VS Code warns about `pdf:`/`pptx:`/`split` problems on every Copy SVG.** Options: report only what the chosen format reads, deduped, like the CLI (recommended), or keep warning.
6. **r5.f51 Cut renders have no byte gate.** Options: add `until`, `from` and `split` snapshot and determinism cells (recommended), or rely on the invariant tests and say so in `render-from.md`.

## Fix now

- r5.f1 medium: an item ending on the `until` day can draw open (missing epsilon, `cut.ts:755`)
- r5.f3 medium: an ignored raw style key with a bad value still fails the run
- r5.f4 medium: MCP Apps preview drops the config file's theme and width
- r5.f5 medium: MCP prompts name tools removed in #388
- r5.f6 medium: a bad font in a shared config exits 1 with a stack trace
- r5.f7 medium: pptx drops 4- and 8-digit hex colors, losing labels
- r5.f9 medium: a negative Action `timezone` fails every render
- r5.f32 medium: `from`/`until`/`split` rules copied across surfaces, wording already drifted

## Since last review

The range added `@nowline/export-pptx` and `@nowline/config`'s file lookup, and the Action now bundles config (and export-core through it), an edge `architecture.md` doesn't draw (r5.f40). #387 split `schedule.ts` into `schedule/walker.ts` and `schedule/waves.ts`; `cut.ts` (1,860 lines), `translateSvg` and `createMcpServer` grew instead (r5.f36 to f38).

```mermaid
flowchart LR
  subgraph at_6a3c9d2
    a1[nowline-action] --> l1[layout]
  end
  subgraph at_744a168
    a2[nowline-action] --> l2[layout]
    a2 --> c2[config]
    c2 --> e2[export-core]
  end
```

## Rules changed

- Written: `AGENTS.md` "Don't do this": a rule several surfaces apply (CLI, `--print-config`, MCP, VS Code, the Action) lives once in `@nowline/config` or `@nowline/export-core`, and a surface calls it. Proposed in r4 and now seen in r1.f26, r3.f23, r3.f25, r4.f3, r5.f32 to f35.
- Proposed: a lint that checks each diagnostic's severity in `dsl.md`'s tables against the code (r3.f17 to f22, r5.f42, r5.f44).

<details>
<summary>Fix review</summary>

41 of 48 earlier open findings are fixed at 744a168, each recorded in its register with the PR that fixed it, and the 45 fix claims are removed. Still open:

| Finding | Was | Now | What's left |
| --- | --- | --- | --- |
| r1.f14 | open | open | #344 claimed fixed; a floating milestone's `after:` a later floating milestone is still linked by Mermaid and MS Project, ignored by layout, and never warned |
| r1.f32 | open | open | `ci.yml` floats Node 26 and 22; `engines.node` `>=22` is below a dependency's `^22.18.0` |
| r1.f33 | open | open | #323 claimed fixed; `@nowline/cli` still declares an unused `@modelcontextprotocol/server` |
| r3.f24 | open | open | the identifier regex has five copies |
| r4.f1 | open | open | #425 fixed the split; the notice still advises a wider page (`page-plan.ts:168`) |
| r4.f2 | open | open | unchanged |
| r4.f3 | open | open | unchanged |

Issues: #259 (r1) and #315 (r3) are already closed; r4 had no issue, so its open findings are listed on this review's issue.

</details>

<details>
<summary>Details by dimension</summary>

- correctness (nine slices, xhigh): the mediums above; low: f11 sliced caption widens the canvas, f12 weekend-only window draws an empty chart, f13 duplicate clip-path ids under isolate, f14 merged fragment's break judged without the inherited start, f15 preview accepts `2025-02-30`, f16 MCP root check case-sensitive on Windows (fails closed), f17 `--print-config` write failure exits 1, f18 `--split` repeats render warnings per piece, f19 `--print-config effective` misses render checks, f20 pptx throws outside 1980 to 2099, f21 hidden logo layers drawn in pptx, f23 pptx notices once per slide, f24 option problems hide fallback warnings, f25 a `-` setting never reaches `cliPath` exports, f27 `#` in a markdown directory breaks the image link, f28 extension-less Action `output` fails, f29 home-directory config reported as shadowing itself, f30 provenance action outside the manual Renovate group, f31 a split notice can name a hidden day.
- duplication: f32 medium; low: f33 Action copies CLI wording, f34 three font-path tests, f35 `--print-config` defaults, f36 `cut.ts` twins, f37 `translateSvg` closure, f38 MCP handler setup, f39 dead aliases.
- drift: low: f40 package graph, f41 `cli.md` config table, f42 WV3 `length:`, f43 milestone statuses, f44 WV8 and rule 20 severities, f45 export-pptx README, f46 `Changelog` required or not.
- tests: low: f47 LibreOffice smoke never runs in CI, f48 `pre-push` misses path-reading tests, f49 a vacuous overhang assertion, f50 determinism leg reads the developer's config; f51 is decision 6.
- verifier: dropped 0 of 53, merged 2, downgraded 4.

</details>

Previously accepted, not raised again: none in the registers.
