Incremental review of `main` from a5287055ac8da4a7312d2e780f3aff5ff648547d to 6a3c9d2f2b5e1a033c48c26dbf024091cfc4bda1 (72 commits, about 41,700 changed lines, v0.12.1 to v0.13.0 plus the `break:` and swimlane-reference work), following r1. Five path slices each got a fresh correctness reviewer; drift, tests and duplication reviewers read the whole range; two verifiers tried to disprove each finding. Register: [`2026-12-02-r3-incremental-findings.md`](2026-12-02-r3-incremental-findings.md). Tracking issue: lolay/nowline#315.

## Review guide

Review tier: [skim], records only; the decisions below are the reading.
Verdict: 7 medium, 18 low; 5 decisions; 3 of 29 candidates dropped by the verifiers, 1 folded into r1.f32.
Review time: ~8 min

The range held up: the security fixes from r1 (#252, #253, #254, #257, #303) are sound, escaping is complete in every new drawing path, the OSS boundary invariant holds, and nothing in it changes determinism. What it left behind is the edge of its own new features: lane ids became schedule references (#314) but three consumers still don't know (wave-order checks, LSP completion, `break.md`), `after:`/`before:` still accept ids no scheduler reads, and the MCP sandbox checks extensions without matching them to the format.

## Decisions for you

1. **r3.f1 MCP output extension.** Now: `render`/`export` write any format to any allowed extension, so `output:"README.md"` overwrites it with SVG, and both tools claim `readOnlyHint`. Recommended: the extension must match the format, and drop `readOnlyHint`.
2. **r3.f4 Non-schedulable `after:`/`before:` targets.** Now: `item b after:sam` (a person) validates, is ignored, and Mermaid writes `after sam`. Recommended: a shared schedule-target predicate, a warning (not an error, so today's renders keep working), and exporters drop non-targets.
3. **r3.f6 Loops through a soft `before:`.** Now: a loop that needs a `before:` edge is a circular-dependency error that fails the render. Recommended: report only loops that survive without `before:` edges, and edit rule 25.
4. **r3.f11 Symbols in included files.** Now: an undeclared `icon:` in an included file goes unreported; the color twin is reported. Recommended: check symbols there too, on the color walk.
5. **r3.f13 Agent plan gate.** Now: the newest `## Plan` from any org member, read-only ones included, is pinned. Recommended: accept only a plan from the bot, or from an author with `admin` or `write` permission, the check the verdict gate already runs.

## Fix now

- r3.f2 medium: wave-order checks ignore `after:<swimlane>`, so an impossible wave order validates
- r3.f3 medium: a break naming a person, label, team, size, status or footnote is a silent no-op
- r3.f5 medium: a forward reference to fractional-duration work lands early, depending on lane order
- r3.f7 medium: Mermaid ids equal to a gantt tag word lose their id and break `after` chains

## Since last review

No package boundary moved except one edge: export-core now imports `@nowline/core/internal` at runtime (#296), which `architecture.md` still draws as types-only (r3.f19). Lane ids joined the schedule graph as start and end nodes, like groups (#314).

## Rules changed

- Proposed: a CI check that every `tests/*.nowline` is in the render manifest or an include-child list (r3.f14: three PRs in a row missed it).
- Proposed, `AGENTS.md`: "A change that makes a new id kind a schedule reference updates every consumer: core validation (`waves-order.ts`, `breaks.ts`), both schedulers, both exporters, LSP completion, and `dsl.md`/`break.md`" (r3.f2, r3.f12, r3.f17; r1.f14 was the same class).

<details>
<summary>Fix review</summary>

None of r1's 20 open findings was fixed in the range; three were narrowed. #259 has no comments, so its six decisions are still open.

| Finding | Was | Now | By |
| --- | --- | --- | --- |
| r1.f14 | open | open, narrowed | #290 (forward `after:` now honoured by the chart) |
| r1.f26 | open | open, narrowed | #253 (MCP copy uses `realpath`; four copies still lexical) |
| r1.f32 | open | open, narrowed | #267 (`architecture.md` pin gone; CONTRIBUTING's pnpm pin drifted further) |
| r1.f6, f10, f11, f12, f13, f17, f18, f19, f21, f22, f23, f27, f28, f29, f30, f31, f33 | open | open | - |

r2 (estate, #245): estate r1.f1 and r1.f2 done; r1.f3, r1.f5, r1.f12 and r1.f13 open.

</details>

<details>
<summary>Details by dimension</summary>

- **correctness**: f8 zero-day break gap under `show`, f9 BK6 cascade, f10 `description:` on symbol and color lines, f12 LSP lane completion, f14 four fixtures off the gallery, f15 busy `--port` stack trace. Five slices; the render/export slice found every new user string escaped and every link through `linkAnchor`.
- **tests**: f16 sandbox gaps. Every removed assertion in the range followed a documented semantic change, every snapshot move states its reason, and every new diagnostic code has a test.
- **drift**: f17 to f22, all spec text.
- **duplication**: f23 include walks, f24 dead tables, f25 `schedule.ts` start rule. Link sanitization is one function everywhere.
- Dropped: owner-glyph duplication (copies agree), text diagnostics hiding warnings (intended, `cli.md:417`), inline-date `after:` in exporters (documented gap).

</details>

Previously accepted, not raised again: none.

Assisted-by: Claude Code
