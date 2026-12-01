# Handoff: item break (ember)

Branch: `claude/friendly-edison-taz3ot`. m1, m2 and m3 of four milestones are implemented; no PR yet. The spec, this handoff and the mockups are committed and pushed.

## What was decided

A new DSL feature, `break`, nested under an `item`, pauses the item's work. The full design is [`specs/break.md`](../break.md) (Status: Proposed). In short:

- `break` takes exactly two of `after:`, `before:` and `duration:`. The item's `size:` or `duration:` stays its total work.
- `after:` and `before:` take a relative offset (`2w`, `50%`) or the usual references. `before:` on a break is hard (it sets the resume date), unlike everywhere else.
- The item draws as stretches on one row, with square gap-facing corners and a dotted connector. A collapsed break draws nothing.
- On a waved item, `before:<wave>` moves the work after the break into that wave, so membership is per stretch.
- Rejected: a `continues:<id>` link between two items (needed the first exception to "rows never move up").

## What is done

- `specs/break.md`, including the migration plan (m1 to m4) and the list of decisions taken while writing (§13), which the maintainer should check first.
- Two approved mockup images, referenced from the spec: `specs/handoffs/item-break-mock-waves.png` and `specs/handoffs/item-break-mock-anchors.png`. They are mockups, made with a throwaway packer prototype plus SVG post-processing (since reverted). They show the intended look, not an implementation. The relevant source lines are the spec's worked examples (§9).
- No `dsl.md` pointer was added: nothing in it misleads a reader today.

## What is pending

1. Spec written, reconciled with main at `7acbce9` and pushed; maintainer review of `specs/break.md` starting with §13 (decision 20 records the reconciliation).
2. Implementation by milestone (m1 to m4 in the spec), using cheaper subagents for the `[exec]` and `[fast]` steps and a stronger model for the `[deep]` ones (the validator, the resolver, the wave plan, both scheduling engines and the layout model).
3. No release between m1 and m4: until m3, a break validates but the item draws as a plain bar.
4. m1 is done and pushed (commits `a7640a8`, `3dd7d7f`, `799fd83`): a break parses, prints, validates (`NL.E1200` to `NL.E1205`) and has editor and MCP support, but is not scheduled or drawn, so an item with breaks still renders as a plain bar of its total duration. `make pre-commit` was green at each step.
5. m2 is done and pushed: `break-windows.ts` resolves the windows, the wave plan holds one wave per piece, and both scheduling engines use them, so dates, wave windows, lane order and dependents are right for an item with breaks. Interim drawing: the item still paints as ONE bar from its first start to its last end (`breaks-interim.test.ts` pins this). `make pre-commit` was green at each step.
6. m3 is done and pushed: an item with breaks draws as stretches on one row with square gap-facing corners, the dotted connector and one caption; utilization, arrows, anchor stubs, slack lines, wave marks and the `before:` tail are stretch-aware. Fixtures `tests/break-*.nowline`, `examples/breaks.nowline` and two new snapshots (`breaks`, `break-stress`) landed; no existing snapshot changed. The real renders were shown to the maintainer against the approved mockups.
7. Next is m4 (exporters, docs, changelog), which waits for the maintainer's go-ahead: Mermaid and MS Project parts per stretch with `break-fixed` drop counts, the XLSX `Breaks` sheet (after the Vocabulary sheet #293 added) and distinct waves in the `Wave` column, `dsl.md`, `waves.md`, `rendering.md`, README, man pages (en, fr), `specs/mcp.md` (`breakPropertyKeys`), and `.changelog/item-break.txt`. `packages/export-msproj/test/lane-links.test.ts` lists five break files under `KNOWN_LOSSES`; remove them as the MS Project export gains parts. Known limitation found, unrelated to breaks: with waves and `non-working:show`, a wave boundary on a weekend gives engine A a different start than engine C (reproduces with no break). Before the PR is marked ready, remove this handoff and the two mock PNGs or promote what is durable.

## Side finding

Fixed on main by #290 (`7acbce9`): forward `after:` and `before:` references are honoured and loops through lane order are a circular-dependency error. The spec was reconciled with it (`specs/break.md` decision 20).
