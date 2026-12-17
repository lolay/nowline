# Walk: r5 incremental review

Source: lolay/nowline#437, register specs/reviews/2026-12-17-r5-incremental-findings.md at 61fa79b
Order: decisions, then fixes in the issue's order, then the carried r1.f14 and r4.f1
Asks: an item that involves rendering gets a before and after example image (Owner, at r5.f22)
Status: 16 of 16 recorded; at End
End: 1a posted https://github.com/lolay/nowline/issues/437#issuecomment-7800477296; 2a plan the remediation now

## r5.f10 A draft's green CI gate can satisfy the required check after Ready for review
Kind: decision
Outcome: decided: draft run publishes `CI gate (draft)`; the required `CI gate` waits for the ready run

## r5.f8 Action markdown mode with include-root resolves includes and logos against the root
Kind: decision
Outcome: decided: markdown blocks are single-file like the embed; Action passes --no-includes and refuses include-root in markdown mode
Note: logos then resolve against the markdown file's folder; a logo above it needs the asset-root input, which the Action docs should say

## r5.f2 --until inside a break's gap leaves the bar open at the pause start
Kind: decision
Outcome: decided: mirror C6; last visible stretch closes and the break's dotted line runs to the right cut
Note: shown a before and mocked after for --until inside a break; the gap edge stays square and stroked

## r5.f22 Windowed pptx clips caption text only
Kind: decision
Outcome: decided: pptx drops non-text shapes in a caption clip that aren't wholly inside it
Note: shown the pptx slide with the shield icon past the cut and the lane edge

## r5.f26 VS Code warns about config blocks the chosen format never reads
Kind: decision
Outcome: decided: match the CLI; report only problems the chosen format reads, deduped per config source, mapping from @nowline/config

## r5.f51 Cut renders have no byte gate
Kind: decision
Outcome: decided: add windowed snapshot samples (until, from, gap) and determinism cells (until/from svg, split pdf and pptx)
Note: lands before the r5.f2 and r5.f22 fixes so their diffs show as deliberate snapshot bumps

## r5.f1 An item ending on the until day can draw open
Kind: fix
Outcome: fix
Note: reproduced at head with Prep 4d then Ship it 13d, --until 2026-01-21; shown before and mocked after

## r5.f3 An ignored raw style key with a bad value still fails the run
Kind: fix
Outcome: fix

## r5.f4 MCP Apps preview drops the config file's theme and width
Kind: fix
Outcome: fix

## r5.f5 MCP prompts and the cheatsheet name tools removed in #388
Kind: fix
Outcome: fix
Note: with the test that checks backticked tool names in prompts and the cheatsheet against tools/list

## r5.f6 A bad font in a shared config exits 1 with a stack trace
Kind: fix
Outcome: fix
Note: reproduced at head with a missing font-sans path in .config/nowline.yaml: stack trace, exit 1

## r5.f7 pptx drops 4- and 8-digit hex colors
Kind: fix
Outcome: fix
Note: shown a pptx export losing a #2563eb80 fill and a #0008 title next to the svg

## r5.f9 A negative Action timezone fails every render
Kind: fix
Outcome: fix
Note: --input=value for every value input, not only timezone

## r5.f32 from/until/split rules copied across surfaces, wording drifted
Kind: fix
Outcome: fix
Note: its own PR; lands before or with r5.f8 and the Action copies, which edit the same call sites

## r1.f14 A floating milestone's after: a later floating milestone is linked by Mermaid and MS Project, ignored by layout, never warned
Kind: decision
Outcome: decided: finish #344 for milestones; W1101 warns on milestone owners with a declare-first hint, and Mermaid and MS Project drop the unresolved term
Note: reproduced at head with milestone m1 after:m2 declared before m2; chart Jan 5, Mermaid Jan 19, no warning

## r4.f1 The PDF floor notice still advises a wider page
Kind: fix
Outcome: fix
Note: the notice half only; widthNotice tests uncappedWidthFit >= maxScale, and the page-plan test's expected text changes

