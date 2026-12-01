# Handoff: apply bulk state on default lines (osprey)

Branch: `claude/quirky-sagan-ra9mpe` (harness-assigned). Queue: undrawn-props-kestrel 4,
after lolay/nowline#293 (merged, in this branch's base `5194d9e`).

Status: implemented (core helper, layout, three exporters, validator, tests, dsl.md,
both man pages, changelog). Next: `make pre-commit`, commit, draft PR.

## Facts

- Default lines are read only by the style chain (`core/src/language/style-chain.ts`)
  and `layout/src/lane-utilization.ts` (`utilization-*` on `default swimlane`).
- Default lines run no value or reference checks beyond capacity syntax and the
  `utilization-*` placement error: `default item status:bogus labels:[nope]`,
  `default milestone owner:ghost foo:1`, `default swimlane owner:ghost after:x
  link:...`, `default group after:research`, `default roadmap author:"x" start:...`
  all validate with zero diagnostics.
- No file in `examples/` or `tests/` puts a non-style key on a default line, so no
  existing fixture, snapshot or determinism cell changes render.
- Consumers read entity props directly (`propValue(props, ...)` in layout,
  `getProp(host, ...)` in exporters). Item reads: `layout/src/nodes/item-measure.ts`
  (status, capacity, labels), `layout/src/calendar.ts` (capacity, utilization),
  `export-xlsx`, `export-mermaid` (status, labels drop), `export-msproj` (labels drop).
  Defaults come from `resolved.config.defaults` (include-merged).
- `specs/dsl.md` says `utilization-*` is allowed on `default item`; the validator
  errors on it ("only valid on swimlane or default swimlane").

## Demo (visual gate)

`.scratch/defaults-demo-before.nowline` (rendered on base) vs the same with the
default values written onto each item that lacks them (what the change will draw):

```nowline
config

default item status:at-risk labels:[platform] capacity:2

roadmap demo "Default item bulk state" start:2026-01-05 scale:1w

label platform "Platform"

swimlane eng "Engineering" capacity:4
  item research "Research" duration:2w status:done
  item design "Design" duration:2w
  item build "Build" duration:3w capacity:1
```

Before: the default line paints nothing. After: Design and Build turn at-risk,
every item gets a Platform chip, Research and Design show `2×`, and the lane
utilization bar covers all three items.

## Questions (asked 2026-12-01; answers at the end)

1. Keys that start applying. Proposed: item `status`/`labels`/`capacity`;
   swimlane `owner`/`status`; group and parallel `owner`/`status`; milestone and
   anchor `owner`/`status`; footnote `owner`. Entity's own value wins, whole key
   (an item's `labels:` replaces the default list).
2. Keys an entity draws but a default shouldn't set: `after`/`before` on
   swimlane/group/parallel, `link` on swimlane/group/parallel/roadmap, every non-style
   key on `default roadmap`. Proposed: add to `DEFAULT_BANNED` (error). Alternative:
   `NL.W0706`.
3. `NL.W0700` for keys unknown to the entity on default lines. Proposed: yes.
4. Approve the render change shown above.

## Owner's answers (2026-12-01)

1. Full list.
2. Ban `after`/`before` on swimlane/group/parallel defaults. "link is allowed. I would
   warn": `link` on swimlane/group/parallel/roadmap defaults gets `NL.W0706`. Read as
   also covering the non-style `default roadmap` keys (warn, not ban); flagged in the PR.
3. Yes.
4. Approved.

## Plan once answered

Core helper (applied-default props per entity, from `ResolvedConfig.defaults`),
read through it in layout and the three exporters; validator: value/reference checks
on applied keys, `NL.W0706` for the rest, `NL.W0700` if approved, bans if approved.
Tests, `specs/dsl.md`, both man pages (FR restamped per `steward`), changelog
fragment, warning sweep, `make pre-commit`, draft PR.
