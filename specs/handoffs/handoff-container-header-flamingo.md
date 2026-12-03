# Handoff: container header band (flamingo)

Branch: `claude/stoic-newton-bx42jy` (harness-assigned task branch). Plan: `specs/handoffs/plan-container-header-flamingo.md`. Runs in a single session (Opus high), not orchestrated.

## Done

- s1: before/after renders of `examples/platform-2026.nowline` and `tests/utilization-states.nowline` from a throwaway hack (bracket-only band 6 px, bracket line at body top minus 5 px). The hack is reverted; no source changes committed. The renders lived in `.scratch/` and are not on the branch; rebuild them with the s1 recipe if needed.

- Per the Owner, re-rendered with the container as the lane's first child (scratch fixture: lane `Models` with an anonymous `parallel` first, lane `Data` with an anonymous `group` first). Both lanes lose 12 px; the bracket sits right under the lane top.

## Pending question (verbatim)

"Go with the 6 px bracket-only band (bracket line 1 px under the container top, bars 12 px under it instead of 24)? Snapshots that will move: platform-2026 (all three themes), break-stress, text-wraps-inside-bars, and any other fixture with an anonymous parallel or untitled group."

## Next

On a yes: s2 (layout), s3 (renderer), s4 (tests, snapshots, specs, changelog fragment), s5 (`make pre-commit`, `make pack-mcpb`, draft PR). Resume by reading the plan and continuing at s2.

## Gotchas

- Fixtures with anonymous containers: `examples/platform-2026`, `examples/long`, `examples/product`, `examples/showcase` (each `parallel after:x`), `tests/utilization-states`, `tests/break-stress`, `tests/text-wraps-inside-bars`, `tests/before-overruns`. `tests/inline-date-corners` groups have date pins, so they keep the full band. Wave-only groups draw nothing and are unaffected.
- A container with a `before:<anchor>` (no date) keeps the full band so its `past <anchor>` overrun caption still has a title row.
