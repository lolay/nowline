# Handoff: label styles stay on the chip (lolay/nowline#279)

Branch: `claude/confident-knuth-v10ads`. Session-scoped; delete before the PR is marked ready.

## Done

- Read #279. Maintainer decision: `specs/dsl.md` (Label Declaration) is canonical; `rendering.md` and code drift.
- Prototyped the fix (drop level 3 from `styleLayers` in `packages/core/src/language/style-chain.ts`), rendered every `examples/` and `tests/` fixture before and after, then reverted the prototype. Nothing implemented yet.
- Changed renders: `examples/long`, `nested`, `nested/{android,data,ios,platform,web}`, `platform-2026`, `product`. No `tests/` fixture changes. Snapshots: `platform-2026`, `platform-2026-dark`, `platform-2026-grayscale`.
- Side effects seen: group `audit-track` in `examples/product.nowline` (labels:security, no style) loses its blue tint; `sso` loses the dashed orange border from `low-confidence` (the chip keeps it). `specs/samples/platform-2026.svg` is a hand-built m2 reference that still shows the blue bar; not tested against.

## Pending question (verbatim)

Visual-change gate: OK to proceed with chips-only, and add no item `style:` to the examples (they mirror the dsl.md example that says the label never styles the host)?

## Resume

On a yes: implement steps 1-4 of the task (style-chain + consumers + NL.W0704, rendering.md, regression test, `.changelog/claude-confident-knuth-v10ads.txt`), bump the three snapshots, `make pre-commit`, draft PR with "Fixes #279".
