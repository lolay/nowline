# Walk: r1 full review, open decisions

Source: lolay/nowline#259, register specs/reviews/2026-11-04-r1-full-findings.md at 874ad9a (Status and Resolution lines as left by the r3 fix review, lolay/nowline#316)
Order: the issue's decision order
Status: 6 of 6 recorded; next: the remediation plan

Every item was re-read against the code at 874ad9a before the walk; all six still hold. Decisions that touch diagnostics are framed against `specs/dsl.md` § Diagnostic severity (S1 to S4).

## r1.f12 `nowline x.nowline -f nowline` overwrites its input in place and drops the comments
Kind: decision
Outcome: decided: exit 2 (InputError) when the default output resolves to the input's real path, every format; an explicit `-o` naming the input stays allowed

## r1.f13 The `scale` block's `label:` and `name:` are specified and used in examples, but layout ignores them
Kind: decision
Outcome: decided: remove `label` and `name` from the `scale` block in `dsl.md`, `examples/` and `tests/`; the validator warns `NL.W0700` when either appears (S2). No render changes

## r1.f14 Mermaid and MS Project exports honour `after:` references the chart ignores
Kind: decision
Outcome: decided: apply S2: `NL.W1101` fires in every roadmap, not only with waves (WV12 widened), and Mermaid and MS Project drop floating-milestone terms through r3.f4's schedule-target filter, counted as lossy
Note: reproduced at 874ad9a without waves: exit 0, no diagnostic, Mermaid writes `after fl w`

## r1.f21 VS Code Export ignores the export-only `.nowlinerc` keys `ide.md` says it reads
Kind: decision
Outcome: decided: implement: move the remaining export option specs into `@nowline/config`, resolve the extension's export settings over the rc layer (settings read through `inspect`, untouched defaults unset), report bad rc values like the preview's width row, and `buildCliArgs` passes only explicit settings
Note: `pageSize` already moved to `SURFACE_OPTION_SPECS` since r1; rides with r1.f17 and r1.f29's `buildCliArgs` tests

## r1.f22 The font-resolution contract is stale and partly undocumented
Kind: decision
Outcome: decided: precedence flag, then env, then rc (rc leaves the flag layer); an explicit headless (`--headless`, `NOWLINE_HEADLESS`, MCP's `headless: true`) beats env and rc, the CI-without-TTY heuristic does not; document the env vars, the CI rule and `--use-system-fonts` in `cli.md`, both `nowline.1` pages and the VS Code `fonts.*` descriptions, and fix the stale default text

## r1.f23 The export kernel isn't browser-safe for five of its eight formats
Kind: decision
Outcome: decided: make export-html, -mermaid, -msproj and -xlsx browser-safe (Node font resolver behind a Node-only subpath, `Buffer` and `process` guarded, the four added to `BROWSER_FORMATS`); pdf stays Node-only and the specs say so
