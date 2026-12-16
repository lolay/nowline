# Stable perf checks

Status: approved 2026-12-16, not started. Owner: not needed. Branch: `claude/optimistic-lamport-vk53vb`.
Handle: plover
Budget: about $4 for the run (API-equivalent). Spent: none.

## Goal

`packages/integration-tests/test/perf.test.ts` ("lays out a dense roadmap
under 100ms") stops failing on a busy machine and still fails on a real
regression. It already takes the fastest of 15 warm samples, and that is not
enough: on #416's first CI attempt both Linux cells failed with every one of
15 samples over budget (fastest 115.3 ms and 100.3 ms), because `pnpm -r test`
runs the packages' suites side by side on four cores. Alone, here, the fastest
layout sample is about 12 ms (24 ms with six busy loops on four cores), so the
100 ms budget is also too loose to catch an extra layout pass, which only
doubles the time. Done means a deterministic work-count gate on every cell
that catches an extra pass, and the wall-clock check kept for gross blowups
but run alone, after the suites.

Options weighed:

| Option | Flake under load | Catches an extra pass | Cost |
|---|---|---|---|
| More samples, min or median | already min of 15; still failed | no (100 ms vs ~12 ms) | none |
| Ratio to a same-process baseline | lower, but contention is bursty, and the ratio differs per OS, arch and Node | only with a tight per-platform ratio, which brings the flake back | calibration workload to maintain |
| Count work (text measurements) | none: same input, same count on every machine | yes: the count doubles | a ceiling to bump when layout legitimately grows |
| Absolute time in its own target, run alone | low: nothing else on the runner then | no | one Makefile target, one config |

Picked: count work as the gate, plus the absolute time moved to its own
target. The count is the only option that is both deterministic and
sensitive to a 2x change; the isolated wall-clock check covers what a count
can't see (a constant-factor slowdown per call, a slow regex, a deep clone).

## End state

Known: partial
Where this goes: if more perf checks appear (render, export), they join the same `make perf` target.
Reuse goals: none.
Built for it now (under ~10% extra): `make perf` takes a vitest config, so a second file is one glob.
Deferred, with trigger: a dedicated benchmark job with history; when a regression slips past both checks.

## Shape

New:

- `packages/layout/test/layout-work.test.ts`: the work-count gate; lives in
  the layout package because its suite imports `src/` through Vitest, so the
  test can wrap `text-measure.js` with `vi.mock` and change no production code.
- `packages/integration-tests/vitest.perf.config.ts`: runs only `perf.test.ts`,
  as `vitest.determinism.config.ts` does for its gate.

Modified:

- `packages/integration-tests/vitest.config.ts`
- `packages/integration-tests/test/perf.test.ts`
- `Makefile`
- `Makefile.md`
- `specs/ci.md`

## Execution

Recommended: this session (Execute), Sonnet high; one PR, every step `[exec]`.
Runner-up: none; nothing here needs a second session.
Chosen: this session (Execute), Opus high (2026-12-16)

## Steps

### ⬜ m1 - Perf checks that don't flake

One PR, `[check]`, no risk tags, label `no-changelog`.

#### ⬜ s1 - [exec] Work-count gate for layout

Add `packages/layout/test/layout-work.test.ts`: `vi.mock('../src/text-measure.js')`
with `importOriginal`, wrapping `estimateTextWidth`, `ellipsizeToWidth` and
`wrapText` in counters (calls from other modules count; calls inside
text-measure don't, consistently). Lay out `examples/long.nowline` once (parse
with `@nowline/core` as the existing layout tests do) and assert the count is
at most a `MAX_TEXT_MEASURES` ceiling, set to today's count plus 20%, with the
count in the failure message and a comment saying a legitimate rise bumps the
constant in the same PR. Also assert the count is identical across two
layouts (deterministic, no hidden cache making the second one cheaper). If
`vi.mock` does not intercept the src imports, fall back to a counter exported
from `text-measure.ts` and log it as a deviation. Done when the layout suite
passes.

#### ⬜ s2 - [exec] Wall-clock check runs alone

Exclude `**/perf.test.ts` from `vitest.config.ts` (same comment style as the
determinism and e2e exclusions); add `vitest.perf.config.ts`; add `perf:` to
the Makefile (`## Wall-clock layout and render budget, run alone`) and make
`ci: lint build typecheck test perf`, so the canonical cell runs it after the
suites on an otherwise idle runner and `make pre-commit` still matches CI
with no workflow change. `ci-platform` and `pre-push` don't run it: the work
count covers them. Update the comment in `perf.test.ts` (why it runs alone,
what it does and doesn't catch). Done when `make perf` passes and
`make test` no longer runs `perf.test.ts`.

#### ⬜ s3 - [exec] Prove it, document it

Deliberate slowdown: call `new RoadmapNode().place(...)` twice in
`layoutRoadmap`, run the layout suite (expect s1 to fail with about 2x the
ceiling's base) and `make perf` (report the result, expected to pass: this is
why the count exists), revert, and confirm green. Paste both outputs in the PR
description. Update `specs/ci.md` (a short "Performance checks" section and
the `make ci` line in "What runs where") and the `perf` entry in `Makefile.md`.
Then `make pre-push`, push, and `personal-ship-it`; remove this file before
the PR is marked ready.

## Open questions

None. Two reversible calls are taken in the steps: the 20% ceiling slack
(s1) and the wall-clock check gating rather than reporting (s2; if it ever
flakes when run alone, switch it to report-only).
