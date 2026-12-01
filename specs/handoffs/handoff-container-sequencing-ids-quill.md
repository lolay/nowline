# Handoff: inert `after:`/`before:` ids on swimlanes and containers

Branch: `claude/charming-faraday-dfsj4m` (harness-assigned task branch; the prompt's
`fix/container-sequencing-ids` is the workstation name for the same topic).

Status: proposal made, waiting on the Owner's per-case decision. Nothing implemented.

## Probe (re-run 2026-12-01 on `d5cd31a`)

- `swimlane docs after:beta`: SVG byte-identical with and without the key, no diagnostic
  under `--dry-run --strict`. Same for `swimlane … before:<id>`.
- `group api before:freeze` and `parallel p before:freeze` where both overrun `freeze`:
  byte-identical SVG, no diagnostic.
- Side finding: an item's `before:` tail runs from the cap to the item's end even when
  the item starts after the cap, so it paints leftward over earlier work
  (`sequence-item.ts`, `overflowBox.x = earliestCapX`). An item wholly past its cap
  also has its title hidden under the tail.

Where the gaps are: both engines start a lane at 0 (`schedule.ts` `walkLane(lane, 0)`,
`swimlane-node.ts` `laneLeftX`); `dependency-graph.ts` keeps a swimlane opaque ("not
implemented by any engine"); `group-node.ts` / `parallel-node.ts` read `before:` only
for the inline-date glyph. `specs/dsl.md` "Dependencies and Anchoring" already admits
the container `before:` gap.

## Proposal put to the Owner

1. Swimlane `after:<id>` — honor (recommended). The lane's first child starts at the
   latest of the lane's start and every `after:` term; it only delays. Touches both
   engines, the dependency graph (cycle check: `swimlane s after:x` with `x` in `s` is a
   loop), Mermaid (first task's `after`) and MS Project (lane summary predecessor). Inline
   date on a swimlane stays `NL.E0411`. No arrow, as for group `after:`.
2. Swimlane `before:<id>` — reject with a warning (recommended): a lane has no bracket or
   bar to carry an overrun. Alternative: honor by pushing the cap onto every leaf item.
3. Group/parallel `before:<id>` (and `before:<date>`, which today draws only the glyph) —
   honor with a container-level mark (recommended): the header bracket from the cap to
   the container's end turns the overrun colour, the body past the cap gets the overflow
   tint behind the children, `past <cap>` caption at the bracket end when it fits, and
   `NL.I1003` raised for the container. Alternative A: push the cap onto every leaf
   (no new visuals, but one red box per late item and their titles hidden).
4. Fold the leftward-tail clamp (`x = max(cap, logicalLeft)`) into this PR, or card it.

Previews (regenerate from the fixtures below; hand-edited SVGs, rasterized with
`@resvg/resvg-js`): `lane-after` before vs. mock (mock = `after:beta` moved onto the
lane's first item), `group-before` before vs. mock A (cap on every leaf, tails clamped)
vs. mock B (container mark).

```nowline
nowline v1

roadmap r "Lane after" start:2026-01-05 scale:1w length:12w

milestone beta "Beta" date:2026-02-02

swimlane core "Core"
  item a "Design" duration:2w
  item b "Build" duration:2w

swimlane docs "Docs" after:beta
  item d "Write docs" duration:2w
  item e "Publish" duration:1w
```

```nowline
nowline v1

roadmap r "Group before" start:2026-01-05 scale:1w length:12w

anchor freeze date:2026-02-02

swimlane core "Core"
  group api "API work" before:freeze
    item a "Design" duration:2w
    item b "Build" duration:3w
  parallel p "Docs and SDK" before:freeze
    item c "Docs" duration:2w
    item d "SDK" duration:2w
  item z "Item for contrast" duration:3w before:freeze
```

## Resume

Read the Owner's answer in the session; implement per case with tests, `specs/dsl.md`,
`specs/rendering.md`, `specs/true-width-layout.md` §3.5, man pages (French restamped per
`.claude/skills/steward/SKILL.md`), a `.changelog/` fragment, `make pre-commit`, then a
draft PR from `.github/PULL_REQUEST_TEMPLATE.md`. Visual changes need final before/after.
