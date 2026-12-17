# r5 incremental review: findings

- Kind: incremental
- Range: 6a3c9d2f2b5e1a033c48c26dbf024091cfc4bda1..744a168f7cba38080bf4ae5b3f27b2ce475f612a
- Repo: lolay/nowline
- Follows: r3, the last logged anchor. r4 (2026-12-16, d3821b9..9d9fa9b) sits inside this range and was never logged; this review's fix review reads its findings, and its log row lands with this one.
- Slices: 1 `packages/layout/src`, `packages/renderer/src` (8,079 changed lines); 2 `packages/core`, layout and renderer tests (8,123); 3 `packages/mcp/test/mcp.smoke.test.ts`, `packages/integration-tests` (7,749); 4 the rest of `packages/mcp`, `share-link`, `embed`, `browser`, `preview` (7,023); 5 `packages/cli` without man pages, `packages/export` (7,304); 6 `export-pptx`, `-mermaid`, `-msproj`, `-pdf`, `-png`, `-xlsx`, `-html` (7,577); 7 `vscode-extension`, `preview-shell`, `lsp`, `lsp-worker`, `export-core` (8,037); 8 `packages/config`, `packages/nowline-action` (5,151); 9 `scripts`, `.github`, `plugins`, `tests`, `examples`, root files (4,277). Left out of the line review and read by the drift pass: the lockfile, man pages, determinism hashes, `specs/`, `.changelog/`, `CHANGELOG.md` (10,848).
- Reviewers: correctness per slice, each a fresh agent given `git diff <from>..<to> -- <paths>` and the correctness prompt at xhigh (the range carries `[study]` and `[security]` tags; `/code-review` takes one target, so the slices used the skill's fallback); drift, tests and duplication over the whole range at high; Opus. 13 reviewers and a verifier, over the standard's fewer than 10, approved by the Owner for a 74,468-line range.
- Verifier: dropped 0 of 53; merged 2 (slice 5's config-source naming into r5.f32, the split-warning test gap into r5.f18); downgraded 4 to low (r5.f24, r5.f25, r5.f46, r5.f47).
- Accepted, not raised again: none in the registers.

## correctness

### r5.f1 - An item that ends on the last day of an `--until` window can be drawn as if it ran past the cut

- Severity: medium
- Dimension: correctness
- Kind: fix
- Location: `packages/layout/src/phases/cut.ts:755` at 744a168
- Evidence: Cutter.children uses `rightEnd > r` with no epsilon (:755; rightEnd :734), unlike drop test :736, left :746, container :780 (`+ CUT_EPSILON_PX`). Item end x is chained sums (`sequence-item.ts:122,128-130`); cut x is scale.forward = range[0] + index*ppd (`time-scale.ts:90-95`). With ppd=40/7, chained a+b exceeds forward(a+b) by ~3e-14 in 402/3481 combos (node check). Then clipItem sets cutRight (:797) and renderer draws open right end data-cut="right" (`renderer/src/svg/item.ts:382,972`) for work that ends exactly on the until day. #427 (5b84376). No test with an item ending on the cutoff.
- Verified: standalone repro (`.scratch` script): a chained end `(r0+d1*ppd)+d2*ppd` lands past `r0+(d1+d2)*ppd` in about 400 of 3,481 combinations at ppd 40/7, so an item ending on the `until` day gets `cutRight` and joins `clipped`, which also drops its outgoing edges.
- Recommendation: `rightEnd > r + CUT_EPSILON_PX`; test with chained item ending on cutoff expecting no cutRight.
- Status: open

### r5.f2 - When `--until` lands inside a break's gap, the bar is drawn open at the pause start instead of at the cut

- Severity: medium
- Dimension: correctness
- Kind: decision
- Location: `packages/layout/src/phases/cut.ts:797` at 744a168 (through `:818`)
- Evidence: clipItem sets cutRight unconditionally (:797), keeps stretches with s.x < cutX - eps (:804), so when the cut is in a gap the last stretch ends at the pause start (:808); single stretch deletes stretches/captionPlacement/pauseTooltips (:815-818). Renderer opens last stretch when cutRight set (`item.ts:315`, :382): open end at pause start, nothing to the cut line, dotted connector gone. Contradicts rendering.md "Open ends" (strokes run to the cut line). Left cut mirrors this deliberately (C6/D9 leadGapFromX, cut.ts:945-949, item.ts:314,339). #427; #435 fixed only left. cutoff.test.ts:480-560 has no right cut inside a gap.
- Verified: code read: `clipItem` sets `cutRight` unconditionally (`cut.ts:797`) and keeps stretches by `s.x < cutX` (`:804`); contradicts `rendering.md:770` and the Owner's C6 ruling for the mirror case. A visual change, so the Owner picks.
- Recommendation: Owner (visual change, AGENTS.md sign-off): mirror C6 (trailGapToX = cutX, closed last stretch, dotted connector to cut) [recommended], or keep today's open end; test either way.
- Status: open

### r5.f3 - Raw style key on an entity line is ignored, but a bad value still fails the run

- Severity: medium
- Dimension: correctness
- Kind: fix
- Location: `packages/core/src/language/property-values.ts:318` at 744a168
- Evidence: Since #326 (874ad9a3) a raw style key on an entity is NL.E0804 warning, ignored (`raw-style.ts:51`); dsl.md rule 20. checkPropertyValues default: branch (:318-337) still raises NL.E0802 error for an enum key outside its list whatever the container (`group g bracket:wavy`, `item a border:wavy` -> warning + error, exit 1), NL.E0801 for bad hex (`item a bg:#12`), and the hide case (:305 -> checkHideValue :429-434, :449-454, #401) on entities without hide: (`milestone m hide:bogus`). Included files same via include-values.ts:116. Rule 19 scopes E0801/E0802 to style block / default line; S2/S4: dropping a term that leaves output unchanged is a warning. non-working case (:309-316) already skips.
- Verified: code read: the `default:` branch (`property-values.ts:318-337`) and the `hide` case (`:305`) have no container test, so `item a border:wavy` gets E0804 (warning) plus E0802 (error); rule 19 (`dsl.md:1475`) scopes E0801/E0802 to style blocks and `default` lines.
- Recommendation: skip value checks in default: and hide when the property sits on a RAW_STYLE_CHECKED_TYPES declaration where checkNoRawStyleProperties fires; keep hide on item/swimlane/group/parallel; tests.
- Status: open

### r5.f4 - MCP Apps preview ignores the theme and width from the config file

- Severity: medium
- Dimension: correctness
- Kind: fix
- Location: `packages/mcp/src/ui/entry.ts:81` at 744a168
- Evidence: mountFromPayload skips remount when result payload has same source/from/until as the mount (:81-86). For inline source, ontoolinput mounts first from parsePreviewFromArguments (`ui/payload.ts:68-91`) without theme/width. Server reads .config/nowline.yaml for every local call (`server.ts:502`), resolveMcpOptions reports file's theme (`options.ts:96-97`), result payload carries theme and width (`server.ts:1082-1091`), but dedupe ignores them so result is dropped. Breaks `specs/mcp.md:113` ("A theme the file sets also seeds the MCP Apps preview"). Regressed with #418 (93d9c821); #432/#435 added from/until to the key but not theme/width.
- Verified: code read: remount key compares only source, from and until (`entry.ts:81-86`); the input payload carries only arguments (`payload.ts:76-91`); the result carries config theme and width (`server.ts:1082-1091`).
- Recommendation: remount when any result-changeable field differs (theme, width, now, nonWorking, source, from, until); UI test.
- Status: open

### r5.f5 - MCP prompts and the condensed reference tell the model to call tools that no longer exist

- Severity: medium
- Dimension: correctness
- Kind: fix
- Location: `packages/mcp/src/prompts.ts:107` at 744a168 (also `:155`, `packages/mcp/src/reference-cheatsheet.ts:82`)
- Evidence: fix-diagnostics (:107) and convert-to-nowline (:155) say "call the `validate` tool"; cheatsheet :82 says call `reference` ... or `examples`. #385 (b3e76130) renamed to validate_roadmap/get_reference/get_examples; #388 (638abb9e) removed aliases, so only validate_roadmap is registered (server.ts:675).
- Verified: code read: registered tools are `validate_roadmap`, `get_reference`, `get_examples` since #388 removed the aliases; the prompt and cheatsheet strings still name the old ones.
- Recommendation: fix the three strings; test that scans prompt texts and REFERENCE_CHEATSHEET for backticked tool names against tools/list.
- Status: open

### r5.f6 - Font resolution errors exit 1 with a stack trace, and a shared config file can now trigger them

- Severity: medium
- Dimension: correctness
- Kind: fix
- Location: `packages/cli/src/commands/render.ts:346` at 744a168
- Evidence: produce calls resolveNodeFonts (:345-347) outside the try at :367-415; resolveNodeFonts (:467-513) doesn't catch FontResolveError. export-core loadFlag (`export-core/src/fonts/resolve.ts:254-302`) throws for missing path, unmapped alias, neither, from flag (:191), env (:200) or config (:204). main.ts:62-69 handleError prints err.stack, exits 1 (ValidationError) not 2. #418 (93d9c82) added config font-sans/font-mono (options.ts:562-576), so one bad value in a repo's .config/nowline.yaml fails every png/pdf render for everyone, on every CI platform lacking the alias. No test (cli.fonts.test.ts).
- Verified: code read: `resolveNodeFonts` runs outside the `try` (`render.ts:345-347`) and nothing maps `FontResolveError`, so `handleError` prints a stack and exits 1 against `cli.md:585`. The path predates #418 (a `.nowlinerc` `fontSans` reached it at 6a3c9d2); #418 moved it into the shared `.config/nowline.yaml`.
- Recommendation: catch FontResolveError -> CliError(InputError, source-named message); integration test exits 2 with one line.
- Status: open

### r5.f7 - pptx drops 4- and 8-digit hex colors, which the DSL accepts

- Severity: medium
- Dimension: correctness
- Kind: fix
- Location: `packages/export-pptx/src/translate.ts:494` at 744a168
- Evidence: paint() accepts only 3/6-digit hex (:494), else notice "unsupported paint ... drawn as none" (:503). DSL accepts 3-8 digits (`core/src/language/value-tables.ts:400`, dsl.md rule 17o); layout/renderer pass through (`layout/src/themes/index.ts:62`, `renderer/src/svg/primitives.ts:70`). `bg:#2563eb80`/`text:#0008` draw in SVG/PNG/PDF but vanish in the deck; textShapes skips a run with no fill so the label is lost. pptx-export.md:162 assumes only renderer colors. #405.
- Verified: code read: `paint()` accepts only `#rgb`/`#rrggbb` (`translate.ts:494`) while `HEX_COLOR_RE` allows 3 to 8 digits (`value-tables.ts:400`) and layout passes hex through.
- Recommendation: accept #rgba/#rrggbbaa, fold alpha into opacity; spec; tests.
- Status: open

### r5.f8 - Action markdown mode with `include-root` resolves block includes and logos against the include root, not the markdown file's directory

- Severity: medium
- Dimension: correctness
- Kind: decision
- Location: `packages/nowline-action/src/markdown-mode.ts:201` at 744a168 (also `packages/nowline-action/README.md:356-360`)
- Evidence: since #331 each block is stdin with cwd = markdown dir (:201-203); README :356-360 and doc comment :190-196 say block behaves as a file beside the markdown. #413 (98bc2f00) added include-root, passed to every markdown render. Under --include-root the CLI places stdin at <root>/stdin.nowline (`cli/src/cli/include-policy.ts:42`); includes and default asset root resolve there (`cli/src/commands/render.ts:310`). With include-root: ., block in docs/plan.md `include "./partner.nowline"` reads <repo>/partner.nowline. Untested.
- Verified: code read: with `include-root`, stdin sits at `<root>/stdin.nowline` (`include-policy.ts:42`) and the asset root follows it (`render.ts:308-310`), contradicting `markdown-mode.ts:189-196` and the README.
- Recommendation: Owner: (a) CLI --stdin-path option the Action sets to the markdown dir; (b) reject include-root in markdown mode; (c) document it.
- Status: open

### r5.f9 - A negative `timezone` offset fails every Action render with a CLI argument error

- Severity: medium
- Dimension: correctness
- Kind: fix
- Location: `packages/nowline-action/src/cli.ts:140` at 744a168
- Evidence: buildRenderArgs pushes `--${input}`, value as two args. action.yml:73 documents offsets like +02:00; CLI parseArgs strict (`cli/src/cli/args.ts:176`) rejects a separate value starting with `-` longer than 1 char: `--timezone -05:00` throws ERR_PARSE_ARGS_INVALID_OPTION_VALUE (checked Node 22); `--timezone=-05:00` parses. Every Americas offset exits 2. Input from #413. Untested.
- Verified: repro: `parseArgs` strict throws `ERR_PARSE_ARGS_INVALID_OPTION_VALUE` for `['--timezone','-05:00']` and accepts `--timezone=-05:00`.
- Recommendation: emit `--${input}=${value}`; test with -05:00.
- Status: open

### r5.f10 - A draft PR's green `CI gate` can satisfy the required check after "Ready for review", before macOS and Windows have run

- Severity: medium
- Dimension: correctness
- Kind: decision
- Location: `.github/workflows/ci.yml:359` at 744a168 (also `:172`, `:348`)
- Evidence: draft PR runs Linux cells only (:172) and Linux build smoke (:348); CI gate (:350-383) still reports success under the same context. Ready-for-review keeps the SHA; the new run's CI gate check run isn't created until its needs (macOS/Windows build-test, 10-cell release-build-smoke) finish, so the latest CI gate on the SHA is the draft's green one; merge possible with only Linux tested. Contradicts ci.yml:6-8, specs/ci.md:8,29, AGENTS.md. Draft split #361 (e820b886); #369 (85c60119) removed the merge queue that re-ran the full matrix. Reviewer ~75% confident (rests on GitHub creating check runs late for needs-blocked jobs).
- Verified: workflow read plus GitHub behaviour (check runs for needs-blocked jobs are created when they queue): after `ready_for_review` the draft's green `CI gate` on the same SHA satisfies the ruleset until the new gate starts. Some residual uncertainty: it rests on platform behaviour, not a repro.
- Recommendation: Owner: draft run publishes a different name (`CI gate (draft)`) so the required check stays Expected; or draft gate fails with a message (steward skill must know). Not skip.
- Status: open

### r5.f11 - A sliced in-bar caption still widens the canvas to the caption's full uncut width

- Severity: low
- Dimension: correctness
- Kind: fix
- Location: `packages/layout/src/phases/cut.ts:1542` at 744a168 (through `:1549`)
- Evidence: lanePaintedRightX grows canvas by itemCaptionLeftX + full estimated title width for right-clipped non-spilled items; feeds chart.maxRightX (:584-588), finalize.ts:621. #435 (e66bbbed) sliceCaption (:1244-1254) restores full titleLines and clips at captionCut.toX (renderer item.ts:909-927,955-961), so canvas reserves blank width past the cut (400 px title on bar cut 30 px in: ~380 px blank, past CAPTION_OVERHANG_BUDGET_PX 160). fitCaption already handles spilled captions (:1120-1124).
- Verified: code read: `sliceCaption` restores full `titleLines` (`cut.ts:1244-1254`) and `lanePaintedRightX` adds that width to `chart.maxRightX` while the renderer clips at `toX`.
- Recommendation: cap at captionCut.toX; test chart.maxRightX.
- Status: open

### r5.f12 - A `from`/`until` window wholly on hidden weekend days gives an empty, zero-width chart instead of an error

- Severity: low
- Dimension: correctness
- Kind: fix
- Location: `packages/layout/src/phases/date-window.ts:156` at 744a168 (through `:161`)
- Evidence: cutoff and start bound resolved independently; only calendar-day from>until check (layout.ts:107). Business calendar, non-working hidden, `--from 2027-01-02 --until 2027-01-03`: bound snaps to Monday index (cut.ts:163-165), cutoff day-after also Monday (cut.ts:191-193), equal; planCut compares only uncut end (:300); zero-range TimeScale ppd=0 (time-scale.ts:54-60); lane tabs only. Same for a --split piece on a weekend. render-from-history.md:113 says no caller produces it; CLI, config and --split do.
- Verified: code read: the bounds resolve independently and only calendar days are compared (`layout.ts:107`); a Saturday `from` and Sunday `until` both index Monday, and the CLI's `windowOrderError` passes it.
- Recommendation: keep one working day (cutoff.timelineDays = max(..., startBound+1)) or throw StartBoundAfterCutoffError; test.
- Status: open

### r5.f13 - Caption clip-path ids can collide between a host item and an isolated include's item with the same id

- Severity: low
- Dimension: correctness
- Kind: fix
- Location: `packages/renderer/src/svg/item.ts:912` at 744a168
- Evidence: clipToCut id `${idPrefix}-cut-${key}-${i.id}`; host and include regions share idPrefix (render.ts:121,226,234; include-region.ts:192). roadmap:isolate allows same ids (dsl.md:851). Both crossing a cut with captionCut gives duplicate SVG ids; url(#) resolves to the first, mis-clipping the second. #435.
- Verified: code read: one `idPrefix` across include regions (`render.ts:226-234`) and per-file ids under isolate (`dsl.md:848`); the fix is trivial.
- Recommendation: use IdGenerator or a per-region discriminator.
- Status: open

### r5.f14 - Layout judges a merged fragment's break against the child's missing start, not the inherited one

- Severity: low
- Dimension: correctness
- Kind: fix
- Location: `packages/core/src/language/breaks.ts:531` at 744a168
- Evidence: #326 added survivingElements dropping pre-start inline dates, threading start through evaluateBreaks and include-breaks.ts:58 (childStart = parent's start). breakStatus (layout entry, `layout/src/break-inputs.ts:114`) calls erroredBreaks(item, lookup) (:531) and checkReferences (:535) without start, so readProp falls back to resolveLocalStart(findRootNode) (:132) -> {kind:'missing'} for a roadmap:merge fragment. Parent start:2026-01-05, fragment `item x duration:4w` with `break after:1w before:2025-12-01 duration:1w`: validator drops date (E0413 warning) and accepts; layout counts 3 keys (too-many :225-231), break errored and collapsed, pause not drawn. Same in pieceWavesOf :511. Doc comment :107-112 claims agreement.
- Verified: code read: `breakStatus` omits `start` (`breaks.ts:531,535`) while the validator passes the inherited one (`include-breaks.ts:58`). Contrived trigger, one-parameter fix.
- Recommendation: add start param to breakStatus/pieceWavesOf; breakStatusOf passes root's resolved start; layout test.
- Status: open

### r5.f15 - MCP early preview accepts an impossible `until` date that the server refuses

- Severity: low
- Dimension: correctness
- Kind: fix
- Location: `packages/mcp/src/ui/payload.ts:98` at 744a168
- Evidence: parsePreviewFromArguments only regex-checks until (:88); toUntilDate (:98-102)/toFromDate (:105-109) use new Date and reject only NaN; V8 rolls 2025-02-30 to 2025-03-02. Server refuses; preview already drew a cut. Comment :64-67 says preview must not draw beside a refused call. preview-shell apply-result.ts:118-123 windowBoundToDate has the round-trip check. #428/#432.
- Verified: repro: `new Date('2025-02-30T00:00:00Z')` is 2025-03-02 and `toUntilDate`/`toFromDate` reject only NaN; trivial fix.
- Recommendation: use windowBoundToDate/round-trip check.
- Status: open

### r5.f16 - MCP lexical root check is case-sensitive while the realpath check is not

- Severity: low
- Dimension: correctness
- Kind: fix
- Location: `packages/mcp/src/workspace-roots.ts:155` at 744a168
- Evidence: guardPath runs isInsideRoots (`path-guard.ts:100`, abs.startsWith(root+sep)) then realpath isWithin (`path-guard.ts:110`, path.relative, case-insensitive on Windows). VS Code root file:///c%3A/... -> `c:\proj`; model path `C:\proj\road.nowline` refused NL.MCP.OUT_OF_ROOT. Fails closed. #336 (cacc3b97) claimed one containment rule (path-guard.ts:78-80) but left lexical check.
- Verified: repro: `path.win32.resolve('C:\\proj\\road.nowline')` keeps `C:`, `fileURLToPath('file:///c%3A/proj')` gives `c:\\proj`, `startsWith` refuses. Fails closed, not a security issue.
- Recommendation: implement isInsideRoots with isWithin; win32 unit case.
- Status: open

### r5.f17 - `--print-config` / `--init-config` stdout write failures exit 1 with a stack trace

- Severity: low
- Dimension: correctness
- Kind: fix
- Location: `packages/cli/src/commands/config.ts:45` at 744a168
- Evidence: configHandler awaits writeAndFlush with no try (:52,57,66); rejects on ENOSPC/EIO; main.ts handleError prints stack, exit 1. printToStdout and render writeOutput map to CliError(OutputError)=3. `nowline --help > /dev/full` exits 3, `--print-config > /dev/full` exits 1 with stack. #418.
- Verified: code read: no catch around `writeAndFlush` (`config.ts:44-66`); `printToStdout` maps the same failure to exit 3. Trivial fix.
- Recommendation: wrap write like printToStdout.
- Status: open

### r5.f18 - `--split` repeats every render warning once per piece

- Severity: low
- Dimension: correctness
- Kind: fix
- Location: `packages/export/src/index.ts:1187` at 744a168
- Evidence: exportDocument (:898) and windows path (:922) pass original inputs to exportStagedWindows. Dedup wraps only staging onWarning (:941-950, :909-917). Render warnings go out per window: pdf :1187 renderStaged per stage; pptx windowSvgs (:1086-1101); renderStagedPages :768 dedupes within one window only. Logo sanitizer warning is render-time (`renderer/src/svg/header.ts:310-313`). `-f pdf --split 2026-04-01,2026-07-01` with a logo needing sanitizing prints the warning 3 times; comments claim otherwise. #434. Untested (tests reviewer T3 found no split test with a warning).
- Verified: code read: the pdf pre-pass (`export/index.ts:1187`) and pptx `windowSvgs` (`:1085-1098`) render each window with the undeduped `onWarning`, and the logo warning is render-time (`header.ts:309-313`). No split test renders a source that warns (the tests reviewer's finding, merged here).
- Recommendation: wrap inputs.onWarning once in exportStagedWindows; split test asserting one warning (staging and render paths).
- Status: open

### r5.f19 - `--print-config effective` passes setups that the render then rejects

- Severity: low
- Dimension: correctness
- Kind: fix
- Location: `packages/cli/src/commands/config.ts:125` at 744a168
- Evidence: doc (:104-108, cli.md) says it runs the render's checks. pinned uses raw args.format (no resolveFormat lowercasing/aliases, formats.ts:50-64); config format: ignored (format: pdf + --page-size 16:9 passes print-config, render exits 2); bad config format never validated (render fails formats.ts:179); non-page -f with --from/--split/--page-size skips misplaced-flag checks. #418/#419.
- Verified: code read: `effectiveConfig` pins only raw `args.format` (`config.ts:125`) and never resolves config `format:` (`formats.ts:175-180`).
- Recommendation: resolve format like render; run assertExportSettingsValid.
- Status: open

### r5.f20 - pptx export throws for a `--now` date before 1980 or after 2099

- Severity: low
- Dimension: correctness
- Kind: fix
- Location: `packages/export-pptx/src/zip.ts:22` at 744a168
- Evidence: zipParts mtime from generated (:22-26) = options.generated ?? inputs.today (index.ts:282); fflate zipSync (:30) throws "date not in range 1980-2099". `-f pptx --now 1975-01-01` fails uncoded; other formats work. xlsx clamps (`export-xlsx/src/zip-normalize.ts:139-141`). #405.
- Verified: code read: `zipParts` mtime from `inputs.today` (`zip.ts:22-30`); fflate throws outside 1980-2099; xlsx clamps. Rare, one-line fix.
- Recommendation: clamp mtime year; tests.
- Status: open

### r5.f21 - Logo content hidden with `display:none` or `visibility:hidden` is drawn in the pptx deck

- Severity: low
- Dimension: correctness
- Kind: fix
- Location: `packages/export-pptx/src/translate.ts:205` at 744a168
- Evidence: renderer sanitizer keeps display/visibility (`renderer/src/svg/sanitize.ts:117,177`); translator style stack (:205-246) and walk (:1114) never read them. Inkscape/Illustrator hidden layers show on the slide. #408.
- Verified: code read: the sanitizer keeps `display`/`visibility` (`sanitize.ts:117-118,177-178`); `translate.ts` never reads them.
- Recommendation: skip display:none subtrees; carry visibility; test.
- Status: open

### r5.f22 - Windowed pptx clips only caption text, so caption icons and the spilled status dot draw past the cut line

- Severity: low
- Dimension: correctness
- Kind: decision
- Location: `packages/export-pptx/src/translate.ts:1143` at 744a168
- Evidence: caption-clip group wraps item icon (`renderer/src/svg/entity-icon.ts:41-43`, item.ts:670-680), meta/capacity icons (item.ts:606-619), spilled status dot (item.ts:946-947) and runs (:953-961); render-from.md:329 says dot clips. Translator sets ctx.clip (:1146-1151) but only textShapes uses it (:1005); comment :1143-1144 "nothing else is clipped". --from: icon over lane header; --until: dot beyond chart edge. #435.
- Verified: code read: the translator applies `ctx.clip` only in `textShapes` (`translate.ts:1005`), departing from C20; PowerPoint can't clip, so drop or keep is the Owner's choice.
- Recommendation: Owner: (a) drop non-text shapes not wholly inside ctx.clip; (b) document pptx clips text only; test.
- Status: open

### r5.f23 - Paged pptx repeats each translator notice once per slide

- Severity: low
- Dimension: correctness
- Kind: fix
- Location: `packages/export-pptx/src/index.ts:292` at 744a168
- Evidence: translateSvg per page (:292-303) with same onWarning; each flushes its own notices (translate.ts:1441). pptx-export.md:317 says once each. WebP logo in N-slide deck -> N identical lines; counts split per slide. #419.
- Verified: code read: one `translateSvg` per page with a per-call notices map flushed at `translate.ts:1441`, against `pptx-export.md:317`.
- Recommendation: gather notices across slides; emit once with summed counts; test.
- Status: open

### r5.f24 - Option problems drop the preview's window-fallback warnings

- Severity: low
- Dimension: correctness
- Kind: fix
- Location: `packages/vscode-extension/src/preview/option-resolver.ts:189` at 744a168
- Evidence: renderDocument returns `{kind:'svg', svg, warnings: fallbacks}` when it drops a refused from/until bound (`render-pipeline.ts:204-211`, #428 2245fb68, widened #435). `preview-panel.ts:273` passes the outcome through `withOptionProblems` (unchanged), whose :189 `if (outcome.kind === 'svg') return { ...outcome, warnings: problems };` replaces instead of merging. Any option problem (bad theme/width/malformed from) plus a refused config until: hides the cutoff warning row `specs/ide.md:176-177` promises. Only test `option-resolver.test.ts:298-325` uses an svg outcome with no warnings.
- Verified: code read: `{...outcome, warnings: problems}` replaces the pipeline's fallback warnings. Needs two problems at once, so downgraded to low; one-line fix.
- Recommendation: merge `[...problems, ...(outcome.warnings ?? [])]`; add a test with both.
- Status: open

### r5.f25 - A `-` in `nowline.preview.from`/`until` is not passed to `nowline.export.cliPath` runs

- Severity: low
- Dimension: correctness
- Kind: fix
- Location: `packages/vscode-extension/src/preview/option-resolver.ts:221` at 744a168
- Evidence: ide.md:176-177: setting `-` ignores the file's bound. resolveOptions parses `-` to null, beating config, so preview/in-process export draw no bound. But fromCleared/untilCleared are set only when `ctx.toolbarOverrides?.from === null` (:221-222, #433 a5294bef). `buildCliArgs` (`export-targets.ts:156-161`) emits `--from -`/`--until -` only from those flags, so a setting `-` sends nothing; CLI runs with cwd = workspace folder and reads config from:/until:, exporting a window the preview doesn't show. split handles `-` correctly (:165-166). Tests cover only toolbar Clear.
- Verified: code read: cleared flags only for a toolbar `null` (`option-resolver.ts:221-222`); `buildCliArgs` emits `-` only from them. Needs the opt-in `cliPath`, so downgraded to low.
- Recommendation: set cleared flags whenever resolved bound is null and no toolbar date overrides it (not when a layout fallback drops it); add buildCliArgs test.
- Status: open

### r5.f26 - Every VS Code export path reports problems in config blocks the chosen format never reads

- Severity: low
- Dimension: correctness
- Kind: decision
- Location: `packages/vscode-extension/src/export/export-options.ts:347` at 744a168
- Evidence: resolveExportOptions resolves pdf:/pptx:/fonts/split/headless at once and returns every parse error (:347); exportConfigFor (`extension.ts:387-398`) reports each on every Save SVG/PNG, Copy SVG, Export, no format filter or dedup. Bad `pptx: margin` warns on every Copy SVG. Contradicts paged-export.md D1 (pdf:/pptx: not read for other formats); CLI is silent.
- Verified: code read: every block's parse error is toasted on every action with no format filter (`extension.ts:387-398`); matching the CLI is an either-way call.
- Recommendation: Owner: match CLI? If yes, tag problems by format and report only those the chosen format reads; dedup per source.
- Status: open

### r5.f27 - Action markdown directory names with `#`, `?` or `%` break the image link

- Severity: low
- Dimension: correctness
- Kind: fix
- Location: `packages/nowline-action/src/markdown-edit.ts:58` at 744a168 (also `packages/nowline-action/src/markdown-mode.ts:176`)
- Evidence: #333 (0d792305) mirrors markdown dirs under output dir; dir names now appear in links. encodeMarkdownLinkPath escapes only backslash, parens, space. `docs/C#/guide.md` gives a link with `#` = fragment; broken image, run succeeds.
- Verified: code read: `encodeMarkdownLinkPath` escapes only backslash, parens, space; the mirrored directory lands in the link. Trivial fix.
- Recommendation: percent-encode each segment; test with C# dir.
- Status: open

### r5.f28 - Action file mode fails on an `output` with no extension

- Severity: low
- Dimension: correctness
- Kind: fix
- Location: `packages/nowline-action/src/render-if-changed.ts:19` at 744a168 (also `packages/nowline-action/src/inputs.ts:111`)
- Evidence: readFormat falls back to svg for no extension (spec F2, #420). renderIfChanged renders to <tmp>/<basename(output)> and reads that path (:19-23); CLI autoAddExtension (`cli/src/cli/formats.ts:200`) writes <tmp>/roadmap.svg; readFile ENOENT -> "failed to render".
- Verified: code read: `renderIfChanged` reads `<tmp>/<basename>` while `autoAddExtension` (`output-path.ts:87`) writes `<tmp>/roadmap.svg`.
- Recommendation: apply the auto-add rule before rendering, or refuse extension-less output.
- Status: open

### r5.f29 - Running from the home directory reports the user config file as shadowing itself

- Severity: low
- Dimension: correctness
- Kind: fix
- Location: `packages/config/src/find-config.ts:128` at 744a168
- Evidence: findConfig searches <cwd>/.config (:121) then userConfigDir (~/.config, :122). cwd=$HOME (or XDG_CONFIG_HOME=<cwd>/.config) finds the same file twice; sameSearchDir true; :136 pushes "~/.config/nowline.yaml is ignored; using ~/.config/nowline.yaml." CLI warns on every render (`cli/src/io/config.ts:78`); VS Code notice when workspace is home. #418.
- Verified: code read: `projectDir` and `userConfigDir` coincide when cwd is `$HOME` (`find-config.ts:121-136`).
- Recommendation: skip user dir when equal to projectDir or dedupe found; test with cwd=HOME.
- Status: open

### r5.f30 - `actions/attest-build-provenance` is SHA-pinned in the release job but missing from Renovate's no-automerge group

- Severity: low
- Dimension: correctness
- Kind: fix
- Location: `.github/renovate-shared.json:83-92` at 744a168 (used at `.github/workflows/release.yml:317`)
- Evidence: release.yml:317 pins it in publish job with contents/id-token/attestations write (:141-144). specs/ci.md:51 lists it in the manually reviewed group, but matchPackageNames (:85-88) names only softprops/action-gh-release, oven-sh/setup-bun, korthout/backport-action; so it falls to automerge minor/patch (:22-28). #341, #384.
- Verified: code read: `matchPackageNames` (`renovate-shared.json:85-88`) omits the action, so it falls to the automerge rule (`:22-28`) despite `ci.md:51`.
- Recommendation: add it to the group; fix description :92.
- Status: open

### r5.f31 - A split piece's "no items" notice can name a hidden non-working day as its last day

- Severity: low
- Dimension: correctness
- Kind: fix
- Location: `packages/export/src/index.ts:1012` at 744a168
- Evidence: pieceNotice (#434) last day = timeline.endDate - 1 calendar day; layout's lastDayBefore (`layout/src/phases/cut.ts:387-394`) steps back to the previous working day when non-working days are hidden and feeds StartBoundAfterEndError (cut.ts:301-303). With non-working: hide, empty last piece says "to 2027-12-26" (hidden Sunday) while the error names Friday. utcDayMs/DAY_MS (export/index.ts:221-225) re-implement layout/src/calendar.ts:200-208.
- Verified: code read: `pieceNotice` uses the plain calendar day before `endDate`; `lastDayBefore` steps to a working day. `render-from-history.md` deviation 5 records it unfixed; trivial fix.
- Recommendation: layout exposes last drawn day (or export lastDayBefore); use in pieceNotice.
- Status: open

## duplication

### r5.f32 - Surfaces each re-implement the `from`/`until`/`split` rules, and the copies already word errors differently

- Severity: medium
- Dimension: duplication
- Kind: fix
- Location: `packages/cli/src/cli/options.ts:231` at 744a168
- Evidence: r4 rule class (r1.f26, r3.f23, r3.f25, r4.f3); copies from #420 #427 #428 #431 #432 #434. Format eligibility: kernel `export/src/index.ts:199-217` checkWindowFormat; CLI `options.ts:414-458`; MCP `mcp/src/options.ts:121-129,183-185`; VS Code `in-process.ts:131-132`, `export-targets.ts:153,165`, `export-options.ts:387`; Action literal lists `nowline-action/src/inputs.ts:189-194` (checked :220-228) copying `export/index.ts:112,175-178` and config `PAGE_FORMATS` (`config/src/export-options.ts:37`), no lint. from-after-until: kernel :285-289, layout `layout.ts:108`, CLI :231-240, MCP :141-146. Split order: kernel :252-278 and CLI :244-270. Split needs fixed page: CLI :356-366, MCP :197-200, VS Code in-process.ts:115-119, kernel :1224. Window-error sentence: CLI :423-428, MCP server.ts:353-364. Drift already: config until before start reads `config until` in MCP but `--until` in CLI (options.ts:424 passes no names); config split out of order reads `config split ...` in CLI (:254) but `--split ...` in MCP/VS Code (kernel SplitError text export/index.ts:262).
- Verified: code read: the cited copies exist; the wording already drifted (CLI `describeWindowError` passes no names at `options.ts:423-428`, MCP passes them at `server.ts:353-364`, the kernel hard-codes `--split`). The CLI-only instance from slice 5 is merged here.
- Recommendation: move format lists, one window/split checker taking source names, one describeWindowError into @nowline/config; all surfaces call it; Action imports lists; delete CLI's split-order copy.
- Status: open

### r5.f33 - The GitHub Action copies the CLI's error wording, extension map and same-file guard, and the wording has drifted

- Severity: low
- Dimension: duplication
- Kind: fix
- Location: `packages/nowline-action/src/inputs.ts:273` at 744a168
- Evidence: pageValueError/choiceList (:273-289) copy CLI formatOptionError/formatChoices (`cli/src/cli/options.ts:586-629`) but miss minTextSize case (:608): Action says `invalid min-text-size "x". A size in points...` vs CLI `... Expected a size...`. PAGE_INPUT_FORMATS (:196-238) copies misplacedPageFlag (options.ts:466-493); EXTENSION_FORMATS (`flags.ts:91-104`) copies `cli/src/cli/formats.ts:79-91`; isSameFile (`file-mode.ts:20`) ported from `output-path.ts:108`. check-flag-parity.mjs checks none.
- Verified: code read: `pageValueError` (`inputs.ts:273-283`) lacks the minTextSize case; `check-flag-parity.mjs` doesn't compare `EXTENSION_FORMATS`.
- Recommendation: move to @nowline/config; meanwhile have check-flag-parity compare EXTENSION_FORMATS.
- Status: open

### r5.f34 - "Is this font value a file path?" is written three times, with different rules

- Severity: low
- Dimension: duplication
- Kind: fix
- Location: `packages/nowline-action/src/inputs.ts:152` at 744a168
- Evidence: export-core `fonts/resolve.ts:260-266` (path.sep, case-sensitive .ttf/.otf/.ttc); CLI configFontPath `options.ts:567-573` (#418, / or \, case-sensitive); Action looksLikeFontPath `inputs.ts:152-159` (#413, isAbsolute, case-insensitive), commented as "the CLI's own test" (`flags.ts:17`). `Inter.TTF` is a path to the Action but an alias to the CLI; on Windows `fonts/x` disagrees between CLI config reader and resolver.
- Verified: code read: three predicates differ as cited.
- Recommendation: one exported looksLikeFontPath in export-core fonts.
- Status: open

### r5.f35 - `--print-config effective` keeps its own copy of the defaults and works out precedence by hand

- Severity: low
- Dimension: duplication
- Kind: fix
- Location: `packages/cli/src/commands/config.ts:89` at 744a168
- Evidence: DEFAULT_VALUES (:89-102, #418) third copy of defaults (export-pdf/src/index.ts:276,284; export-pptx/src/index.ts:117; export-core/src/margins.ts:23; CONFIG_KEY_DOCS option-docs.ts:169,188,226,241). Loop :162-193 rebuilds flag/env/file/default precedence and re-reads NOWLINE_FONT_*/NOWLINE_HEADLESS like resolve.ts:121,133,154.
- Verified: code read: `DEFAULT_VALUES` restates defaults; the loop re-derives env precedence and misses that `--headless` outranks env/config fonts (`resolve.ts:189-205`).
- Recommendation: typed defaultValue in CONFIG_KEY_DOCS from kernel constants; resolvers report value sources.
- Status: open

### r5.f36 - `cut.ts` grew left/right twin methods and repeats its "inside the window" test inline

- Severity: low
- Dimension: duplication
- Kind: fix
- Location: `packages/layout/src/phases/cut.ts:920` at 744a168
- Evidence: 1860 lines new in #427/#431/#434/#435. Pairs clipItem :794 / clipItemLeftBar :920, itemOverrun :866 / itemOverrunLeft :1026, clipContainer :1080 / clipContainerLeft :1052; spill shift twice (:826-829, :989-996); span-inside test inline at :688,:709,:735,:769,:1659,:1686 beside insideX :593; box clip inline :716-720, :1666-1676; polyline clip cutEdges :1744-1779 same as renderer/src/svg/page.ts:615-641.
- Verified: code read: the twin methods and the repeated polyline clip exist as cited.
- Recommendation: spanInside/clipSpanToWindow/shiftSpillColumn helpers; fold pairs by side; share axis-generic polyline clip.
- Status: open

### r5.f37 - `translateSvg` is a 1,020-line closure

- Severity: low
- Dimension: duplication
- Kind: fix
- Location: `packages/export-pptx/src/translate.ts:421` at 744a168
- Evidence: :421-1444 (#405 #408 #414 #435), ~35 inner arrow functions sharing mutable closure state; 270-line walk (:1114-1383). Same pattern as r3.f25 (fixed by #387 split).
- Verified: code read: one closure from `translate.ts:421` to the end of the file over shared mutable state.
- Recommendation: split into modules with explicit context.
- Status: open

### r5.f38 - MCP's `render_roadmap` and `export_roadmap` repeat a roughly 120-line setup

- Severity: low
- Dimension: duplication
- Kind: fix
- Location: `packages/mcp/src/server.ts:1321` at 744a168
- Evidence: createMcpServer one 1,480-line closure (:439-1919; 1,258 at 6a3c9d2). Repeated steps: options+window :1004/:1333, sourceAndPath :1015/:1345, diagnosticsErrorBlock :1020/:1350, RenderInputs :1025/:1354, stage+describeWindowError catch :1046-1059/:1374-1405, cutsEverythingNotice :1113/:1396, write :1119/:1467. Every window option (#428 #432 #434) written into both.
- Verified: code read: the cited steps repeat at matching lines in both tools.
- Recommendation: prepareRender + writeOutput helpers; one module per tool.
- Status: open

### r5.f39 - Unreleased aliases `UNTIL_FORMATS` and `untilFormatMessage` are kept although no code reads them

- Severity: low
- Dimension: duplication
- Kind: fix
- Location: `packages/export/src/index.ts:115` at 744a168 (also `:170`)
- Evidence: #431 renamed UNTIL_FORMATS to WINDOW_FORMATS keeping old names "while readers move"; never released (after v0.15.0). Only readers: two tests asserting alias equality (export-from.test.ts:115-122, export-until.test.ts:72,92).
- Verified: code read: only the two alias-equality tests read them; m4.21's fragments are still pending, so never released.
- Recommendation: delete both; point tests at new names.
- Status: open

## drift

### r5.f40 - architecture.md leaves the GitHub Action's `@nowline/config` dependency out of the package graph

- Severity: low
- Dimension: drift
- Kind: fix
- Location: `specs/architecture.md:102` at 744a168 (also `:58`, `:109`, `:140`; `specs/embed.md:246`)
- Evidence: graph has only `action --> layout` (:102); :140 says the Action bundles layout only. At 744a168 the Action imports `@nowline/config` at runtime (`packages/nowline-action/src/config.ts:4`, `src/inputs.ts:4-10`), pulling export-core. #418 (93d9c82) added it and edited architecture.md but missed the edge; #420 widened it. :109 lists config consumers without the Action; :58 lists pre-#385 MCP tool names. `embed.md:246` says browser pipeline never sets `until`; since #428/#432 it passes `from`/`until` (`packages/browser/src/pipeline.ts:160,169,309-310`).
- Verified: code read: `nowline-action` imports and declares `@nowline/config` (`package.json:52`); `browser/src/pipeline.ts:309-310` passes `from`/`until`.
- Recommendation: add `action --> config`; name config at :109, :140; update :58 to `*_roadmap` names; embed.md:246: the embed never passes from/until.
- Status: open

### r5.f41 - cli.md's config key table omits `from`, `until` and `split`

- Severity: low
- Dimension: drift
- Kind: fix
- Location: `specs/cli.md:640` at 744a168 (table `:642-659`)
- Evidence: table says each recognized key is listed; no rows for from/until/split though config recognizes them (`packages/config/src/option-docs.ts:81,91,101`) and man page lists them (`packages/cli/man/nowline.1:918-923`). #427/#431/#434 added keys but only edited per-flag prose. :661 says unknown keys are ignored, so a reader thinks `until:` is ignored.
- Verified: code read: no `from`/`until`/`split` rows though `option-docs.ts:81,91,101` defines them.
- Recommendation: add the three rows with their format limits.
- Status: open

### r5.f42 - dsl.md's WV3 row stopped listing `length:` as a banned wave key, but the validator still bans it

- Severity: low
- Dimension: drift
- Kind: fix
- Location: `specs/dsl.md:1543` at 744a168 (also `:671`, `:1521`)
- Evidence: #397 (63a4287) removed `length:` from WV3 and rewrote :671 and include rule 12 (:1521) as current behaviour, while wave min length is "not built yet" (:653, :1072). `packages/core/src/language/waves.ts:348-358` `WAVE_BANNED_KEYS` still has 'length' (NL.E1105). Man pages agree with code (`nowline.5:1336,3076`).
- Verified: code read: `WAVE_BANNED_KEYS` still holds `'length'` (`waves.ts:349-358`).
- Recommendation: restore WV3 with `length:` or annotate WV3/WV19/:671/rule 12 "until built, length: is NL.E1105".
- Status: open

### r5.f43 - Milestone and spec status lines lag the PRs merged in the range

- Severity: low
- Dimension: drift
- Kind: fix
- Location: `specs/milestones.md:732` at 744a168 (also `:750`, `:712`, `:43-60`; `specs/paged-export.md:3`; `specs/action-formats.md:3`)
- Evidence: m4.19 struck through but "Status: planned"; paged-export.md:3 says PR 4 open; m4.22 "in progress" and action-formats.md:3 "PR pending" though #420 merged; m4.16 has no status though #355/#356/#358 merged; summary table stops at m4.15 while intro says m4.16-m4.23 shipped.
- Verified: code read: statuses as cited; the PRs are in the range.
- Recommendation: update statuses with PR numbers; add table rows or say they live under Milestone Details.
- Status: open

### r5.f44 - Specs still call WV8 and raw style keys on a wave errors; the code warns

- Severity: low
- Dimension: drift
- Kind: fix
- Location: `specs/dsl.md:1548` at 744a168
- Evidence: WV8 row :1548 says error; dsl.md:1102, waves.md:524 and waves.ts:670 say warning (#397 edited both lines). waves.md:263 and waves.ts:637 comment say "rule-23 error". dsl.md:660 wave table "raw style properties | error (Rule 20)" but #326 made rule 20 a warning (raw-style.ts:51, dsl.md:1476).
- Verified: code read: `dsl.md:1548`, `waves.md:263`, `waves.md:321` and the `waves.ts:637` comment say error; `dsl.md:1102`, `waves.md:524` and the code warn. Slice 3's matching note merged here.
- Recommendation: fix the four texts to warning.
- Status: open

### r5.f45 - export-pptx README and package description still describe the m1 one-slide exporter

- Severity: low
- Dimension: drift
- Kind: fix
- Location: `packages/export-pptx/README.md:3` at 744a168
- Evidence: README :3 "One-slide PowerPoint export", :51-52 effects/links/icons/logos "arrive in a later milestone"; package.json:4 "a one-slide PowerPoint deck". #408 and #419 shipped them. npm page.
- Verified: file read: `README.md:3`, `:51-52` and `package.json:4` as cited.
- Recommendation: rewrite README summary/limits and package description.
- Status: open

### r5.f46 - Docs disagree on whether `Changelog` is a required check; making it required would fail `release-check` on every `main` commit

- Severity: low
- Dimension: drift
- Kind: fix
- Location: `scripts/release-check.mjs:272-275` at 744a168
- Evidence: checkCi reads required contexts from repos/lolay/nowline/rules/branches/main (:195-207); on main a required context with no run on HEAD is a problem (:272-275) -> FAIL (:291-292). changelog.yml runs only on pull_request. Repo says Changelog is required (changelog.yml:1, Makefile.md:188, specs/ci.md:33, steward SKILL.md:68) and also only CI gate (specs/ci.md:73, ci.yml:351-352, specs/releasing.md:43). Test fakes only CI gate (release-check.test.mjs:89). #350 (1682f138).
- Verified: live ruleset read 2026-12-17: only `CI gate` is required, so `release-check` doesn't fail today; `Makefile.md:188` and `changelog.yml:1` still say `Changelog` is or should be required, which would make `release-check.mjs:272-275` fail on every `main` commit.
- Recommendation: on main, treat a required context with no run on HEAD as N/A; fail on red/unfinished or none ran; test; fix the docs that are wrong.
- Status: open

## tests

### r5.f47 - LibreOffice smoke test for PowerPoint decks never runs in CI, and the multi-slide check the plan called for was never added

- Severity: low
- Dimension: tests
- Kind: fix
- Location: `packages/export-pptx/test/soffice-smoke.test.ts:40` at 744a168
- Evidence: `describe.skipIf(!hasSoffice)` (:21-24, :40); no workflow installs LibreOffice (only apt-get is ci.yml:111 mandoc). Renders 3 one-slide fixtures (:26-30), unchanged since #408. #419 added multi-slide decks (rels renumbering, sldIdLst, shared media); `specs/paged-export.md:496` pr4.s5 asks for soffice smoke on a 3-slide deck, never landed. `specs/pptx-export.md:107` records a repair-prompt regression no gate caught.
- Verified: code read: `skipIf(!hasSoffice)` and no LibreOffice install in any workflow. Downgraded to low: the ooxml tests cover the multi-slide structure.
- Recommendation: install libreoffice-impress in one Linux job; fail instead of skip under CI (like `binaryRequired`, determinism/cli-surface.ts:51); add a paged fixture and assert PDF page count == slide count.
- Status: open

### r5.f48 - `make pre-push` skips the surface-parity test when only the CLI or MCP option code changes

- Severity: low
- Dimension: tests
- Kind: fix
- Location: `scripts/test-affected.sh:40` at 744a168 (gap shows in `packages/vscode-extension/test/surface-parity.test.ts:10-12`)
- Evidence: test-affected (new #361) uses `pnpm -r --filter "...{packages/<pkg>}"`, reaching only declared dependents. surface-parity.test.ts imports cli/src/cli/args.js, cli/src/cli/options.js, mcp/src/options.js by path; vscode-extension declares neither. Same for integration-tests/test/mcp-metadata.test.ts:17 reading packages/mcp/manifest.json. scripts/test/test-affected.test.mjs only tests dependency edges.
- Verified: code read: `test-affected.sh:40-47` filters by declared dependents; the path-reading tests have none. CI still runs every suite.
- Recommendation: add workspace devDependencies (or list path-reading tests in test-affected.sh), plus a test-affected.test.mjs case.
- Status: open

### r5.f49 - SVG overhang gate in the cutoff corpus test skips id'd and cut item groups, so it passes on -Infinity for most fixtures

- Severity: low
- Dimension: tests
- Kind: fix
- Location: `packages/integration-tests/test/cutoff.test.ts:449` at 744a168
- Evidence: hung-layer checks (:449-452, :975-981) use drawnExtent non-exact mode, which splits on `(?=<g data-layer=")` (:292) and measures parts starting `<g data-layer="` (:297-298). Renderer sorts attribute keys (`renderer/src/svg/xml.ts:27`), so item groups are `<g data-id="x" data-layer="item">` (and data-cut first when cut); never measured. `__snapshots__/minimal.svg` has no `<g data-layer="item"`. For every fixture whose items all have ids max stays -Infinity (:285) and the assertion always passes. Comment :438-440 is untrue. Exact extractor layerGroups (:260) exists and the from check uses it (:864).
- Verified: code read: sorted attributes give 203 `<g data-id=... data-layer="item">` openings in the snapshots, none of which the non-exact split isolates.
- Recommendation: pass exact=true at both sites; assert max finite when the cut model has items; fix comment.
- Status: open

### r5.f50 - Determinism binary leg runs the CLI with the developer's own config and home `.nowlinerc`

- Severity: low
- Dimension: tests
- Kind: fix
- Location: `packages/integration-tests/determinism/cli-surface.ts:92` at 744a168
- Evidence: run() spawns binary with env {...process.env, NOWLINE_HEADLESS, LANG, LC_ALL}, cwd REPO_ROOT (:87-93), no --config (:63-83). Since #418 render calls loadCliConfig (`cli/src/commands/render.ts:81`), reading user config (`config/src/find-config.ts:71-86,122-129`); a leftover ~/.nowlinerc makes every render exit 2 (`find-config.ts:217`, `cli/src/io/config.ts:55-60`). Local make determinism fails, and determinism-update records polluted hashes as cli overrides (`determinism.node.test.ts:86-87`). CI unaffected.
- Verified: code read: `run()` inherits the environment with no `--config` (`cli-surface.ts:87-93`); local only.
- Recommendation: point HOME/USERPROFILE/XDG_CONFIG_HOME/APPDATA at an empty temp dir in run().
- Status: open

### r5.f51 - Renders cut by `--until`, `--from` or `--split` have no byte-for-byte regression check

- Severity: low
- Dimension: tests
- Kind: decision
- Location: `packages/integration-tests/test/snapshot.helpers.ts:78` at 744a168 (also `packages/integration-tests/determinism/spec.ts:123`)
- Evidence: snapshot SAMPLES and determinism FIXTURES have no until/from/split; layoutSample passes only theme/today/locale (:181-186). Cut tests check geometry with tolerance (cutoff.test.ts:434-513). #435 changed every cut caption with no snapshot change. Binary leg never runs windowed or split renders.
- Verified: code read: no snapshot or determinism cell uses `until`, `from` or `split`; adding them versus relying on invariants is the Owner's call.
- Recommendation: Owner's call: (a) add snapshot samples for cutoff-crossings (until), start-bound-crossings (from), cut-gap-crossings, plus determinism cells with until/from and a split pdf/pptx cell; or (b) rely on invariant tests and say so in specs/render-from.md.
- Status: open
