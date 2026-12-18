# Walk: issue 455, pptx feedback from a Google Slides deck

Source: lolay/nowline#455 (seven asks), evaluated against main at 165fb62
Order: the four visual asks together (they share one before/after), then the split notice, per-lane pages, docs last (it absorbs the others' outcomes)
Status: 7 of 7 recorded; at End
End: 1a posted https://github.com/lolay/nowline/issues/455#issuecomment-7831571238; 2a agerpoint-plan started in this session

Evidence gathered before the walk (scratch, not committed):
- Before/after (mockup) of `examples/sizing.nowline` at `--page-size google --margin title-only` under a simulated deck title: today's slide vs. no canvas background (t1), no header card (t2), the attribution moved into the lane-label column with the band dropped (t3), and `--margin 80.1pt,9pt,22pt` (t4). The frame grows about 22 % wider (about 16 % from t3, 5 % from t4). The mockup doesn't narrow the label column, which t2 would also do.
- Attribution band cost over the 91 corpus renders on a `google` slide: 78 are height-bound at `title-only`; dropping the 35.44 px band grows those by p50 5.7 %, p90 14.1 %, max 21.1 %.
- Explicit margins: `--margin 80.1pt,9pt,22pt` parses today and grows every corpus render 4.6 to 5.5 % over `title-only`.
- Split notice: `planPages` (packages/export-core/src/page-plan.ts) emits only the width-limited notice; a clean split is silent, and `tests/paged-tall.nowline` splits into 3 slides while the notice says "labels draw at 3.1 pt".
- Stale docs seen on the way: `packages/export-pptx/README.md` still says one slide and that shadows, links, icons and logos arrive later; `specs/rendering.md` § Roadmap Header puts the attribution in the header card's corner (it's a bottom-right band).

## t1 Leave the canvas background out (#455 ask 1)
Kind: decision
Rec: a render flag, `--background none`, in @nowline/config: the renderer omits the full-canvas rect, so svg and png come out transparent and pptx writes no `p:bg` and no `background` shape (the translator keys both off that rect). Theme colors otherwise unchanged.
Outcome: decided: `--background none` render flag for svg, png and pptx
Note: show a before/after visual with every remaining item that has one

## t2 Drop the header card (#455 ask 2)
Kind: decision
Rec: `header-position: none`, a third value of the existing roadmap-only style key: no card, label column sized by the lane tabs. Breaks paged-export D6's "a slide taken out alone says which roadmap", by the author's choice. Alternative: a `--no-header` render flag (deck-only, but five surfaces).
Outcome: decided: an empty title (`roadmap id ""`) draws no header card
Note: not `header-position: none` and not a `-` sentinel; a missing title keeps falling back to the id as everywhere else. Today `""` parses but draws an empty 114 px card; the fix: an empty title with no author, owner, logo or link draws no card and the label column narrows to the lane tabs

## t3 The attribution band shrinks the fit (#455 ask 7)
Kind: decision
Rec: a layout option the kernel sets for fixed pages (pdf, pptx): the mark goes to the bottom of the lane-label column when it has room, else today's band. SVG, PNG and content-sized pages keep today's bytes; pptx and pdf hashes move.
Outcome: decided: roadmap-only style key `attribution-position: auto|swimlane|header|bottom`, every format, default `auto`
Note: the Owner wants control but no `none`, a little friction to remove nowline (use `bottom` and crop). `auto` takes the first of swimlane, header, bottom with room; `swimlane` is the bottom of the lane-label column under the last lane's tab (each page's last lane when paged); `header` is the empty top-left cell under an empty title, else inside the card's bottom-right, growing it a row if needed; `bottom` is today's band. An explicit slot with no room falls back to `bottom` with an info notice. Every fixture's render, snapshot, gallery and determinism hash moves. Flag override (`--attribution-position`, like `--non-working`) deferred; revisit when someone needs one roadmap rendered two ways. Also fix rendering.md § Roadmap Header's stale attribution line.

## t4 `title-only` side and bottom margins (#455 ask 6)
Kind: decision
Rec: decline. The named margin is the template's own body area (its sides align the roadmap with the title text), the reporter's deck theme differs from Simple Light (slide number at 383 pt vs 367 pt), and `--margin 80.1pt,9pt,22pt` already does it. Document it under t7.
Outcome: decided: decline; document the explicit 3-value margin in t7's deck recipe

## t5 Announce a split (#455 ask 3)
Kind: decision
Rec: one notice from `planPages` for pptx and pdf `--pages auto`: `pptx: split into 3 slides to keep labels at 8 pt; --min-text-size 4 keeps one slide`, replacing the contradictory width-limited notice when a split also happens.
Outcome: decided: one `planPages` notice on every split, pptx and pdf `--pages auto`
Note: count plus the `--min-text-size` that keeps one page (single-page label size rounded down; clause left out under 1 pt); a width-limited split folds into one notice: `pptx: split into 16 slides; labels draw at 4.0 pt, below ...`

## t6 One swimlane per slide (#455 ask 5)
Kind: decision
Rec: `--pages swimlane` for pdf and pptx: every top-level swimlane (and isolated include) starts a page, tall ones still break inside, one shared k. `--pages` becomes valid with pptx (`auto` default, `swimlane`). pptx-export.md's End state names this as the deferred multi-slide layout whose trigger is a user ask.
Outcome: decided: `--page-break <swimlane ids>`; swimlane filter deferred
Note: the Owner rejected all-or-nothing `--pages swimlane` (people want to choose where a new page starts) and reusing `--split` for lane ids (mixing dates and ids is confusing). Not `--break`: the DSL's `break` is an item pause. Each listed swimlane, nested ones included, starts a new page or slide; otherwise lanes pack and break as today at one shared k. Paged output only (pdf `--pages auto`, pptx), else an input error like `--split`; config key `page-break`; MCP, VS Code and the Action via @nowline/config; an unknown id errors listing the valid ids. Today's packing already keeps a lane whole unless it alone is taller than a page (paginate.ts:203-216). Filter (`--filter`, pick which lanes draw): deferred; revisit when someone asks to render a subset of lanes; it needs its own rules for edges, markers and footnotes into hidden lanes, as render-cutoff.md D6 had for `--until`.

## t7 Document the deck recipe (#455 ask 4)
Kind: decision
Rec: accept, in `plugins/nowline/skills/roadmap/references/conversions.md` and `packages/export-pptx/README.md` (fixing its stale lines), with whatever t1 to t6 add.
Outcome: decided: flag docs land with each feature; plus a 4-line deck recipe in packages/export-pptx/README.md and one sentence in plugins/nowline/skills/roadmap/SKILL.md § 4, as the last step
Note: not conversions.md (it covers converting into Nowline). The recipe covers what per-flag docs can't: the combination (google or widescreen, title-only, `--background none`, empty title, `--page-break`) and the import step (Slides' File > Import slides, not paste; the paste-as-image claim is the reporter's, cite it as such). Also fix the README's stale lines (says one slide; says shadows, links, icons and logos come later).
