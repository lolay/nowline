Incremental review of `main` from d3821b9 to 9d9fa9b (3 commits: #422, #423, #424; 1,689 changed lines), weighted on #423, the text-size floor (m4.20 part 2 of the `paged-export-refinements` run). Follows r3, but not from its anchor: see "Range" below. Register: `2026-12-16-r4-incremental-findings.md`.

## Review guide

Review tier: [skim], records only; the findings below are the reading.
Verdict: 1 medium, 2 low; no decisions for you.
Review time: ~3 min

## Fix now

- r4.f1 medium: a PDF `--min-text-size` above 10 pt can draw smaller text than 10 pt does (one page at 9 pt instead of two at 10 pt), and its notice says 10 pt. Cap the floor scale at PDF's `maxScale` in `page-plan.ts`; D5.9's acceptance of the floor and its notice stands.

## Range

The log's last anchor is r3 at 6a3c9d2. This review covers only d3821b9..9d9fa9b, the range the run's root asked for, so 6a3c9d2..d3821b9 (104 commits, about 52,500 changed lines, carrying the 45 fix claims under `specs/reviews/r1/` and `r3/`) has had no review of `main`. For that reason this record adds no log row: a row with this range would move the anchor past those commits. The fix review is left to the review that covers them, since every claim landed there.

## Rules changed

- Proposed, not written: `AGENTS.md` "A rule that several surfaces apply (CLI, `--print-config`, MCP, VS Code) lives once in `@nowline/config` or `@nowline/export-core`; a surface calls it" (r1.f26, r3.f23, r3.f25, r4.f3).

<details>
<summary>Details by dimension</summary>

- correctness: `/code-review high` over the range; one finding (r4.f1), reproduced against the source.
- drift: #423's specs (`paged-export.md`, `cli.md`, `mcp.md`, `ide.md`, `agent-skill.md`), help, both man pages and the READMEs match the code. #422's `make perf` is documented in `Makefile.md` and `specs/ci.md` but three lines still give the old `make ci` (r4.f2, low). #424 is a spec only.
- tests: #423's tests fail without it on every surface (`page-plan`, kernel, CLI integration, MCP smoke and options, VS Code args and in-process); the gap is r4.f1's tall-roadmap case. #422's `layout-work.test.ts` asserts the count wrapper saw calls and a second layout repeats the count.
- duplication: the PDF floor's `pages: auto` gate is restated on five surfaces (r4.f3, low; D5.1 and D5.2 stand).
- verifier: dropped 2 of 5, both behaviour that predates the range or is documented.

</details>

Previously accepted, not raised again: none in the registers. Owner-confirmed in the run and not raised: #423's nine calls (D5, C4).
