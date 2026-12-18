# Deck export: history

Finished milestones folded out of [`deck-export.md`](deck-export.md) at its check-ins. Ids are the run's own.

## Steps

### ✅ m1 - A split says so (done)

Every pptx split, and every PDF `--pages auto` split, prints one notice with the page count and the `--min-text-size` that keeps one page (walk t5).

#### ✅ s1 - [exec] Split notice in planPages (done)
State: done `0998ca4`, PR 1. One split notice with the page count and the keep-one `--min-text-size`; width-limited splits fold into the same line.

Preflight (outstanding, check at the run's start):
- [x] `make doctor` fails in this cloud environment on `triage not found` (a Homebrew tool); confirm nothing the run uses needs it, or note it as unrelated. Checked 2026-12-18: only `make doctor` calls triage; `make pre-push` and `make ci` don't.
- [x] m5.s3's and every PR body's review images need `soffice` (pptx to PNG) and ImageMagick's `montage`; both were present in the planning container. A run container without them installs ImageMagick or links the review gallery, per `AGENTS.md` "Visual changes". Checked 2026-12-18: both on PATH in the root's container.
- [x] No new hosts or credentials: every step builds and tests offline from the frozen lockfile. Checked 2026-12-18: `make init` installs from the frozen lockfile through the proxy with no new host.

In `packages/export-core/src/page-plan.ts`, `planPages` adds a notice whenever it returns more than one page: `pptx: split into 2 slides to keep labels at 8 pt; --min-text-size 5 keeps one slide` (PDF: `pages`), the value being the single-page label size at k1 rounded down to a whole point; the clause is left out when that value is below 1 pt (the floor's minimum). A width-limited split folds the width notice into the same line (`pptx: split into 16 slides; labels draw at 4.0 pt, below the 8 pt floor, because the roadmap is 2,220 px wide; try a wider --page-size, or --width`) instead of printing two. A single page keeps today's notices exactly. With `--split` pieces, one notice for the whole export, counting every page. Notices go through `onNotice`, so `--strict` doesn't fail on them. Update `specs/paged-export.md` D6 step 3 and 4 with the wording, and `specs/pptx-export.md`'s notice examples. Changelog: `.changelog/feature-split-notice.txt`, `changed`.
Checks: unit tests in `packages/export-core/test/` for a clean split (`examples/platform-2026.nowline` shape: 2 slides, "keeps one" at 5), a width-limited split (one line, no second notice), a split whose single-page size is under 1 pt (no clause), and a one-page export (unchanged); a CLI integration test that `tests/paged-tall.nowline` at `--page-size google --margin title-only` prints exactly one `pptx:` line naming 3 slides; `make pre-push` green.

## Decision log

- **D2, reversible: m1.s1's CLI check pins `--now` and asserts one `pptx:` line with the count that date gives.** The spec says `tests/paged-tall.nowline` at google title-only names 3 slides; that holds only with today's date (a width-limited split, labels at 3.1 pt); with `--now 2026-02-09` it is 13. The point of the check is one notice, not the number. Undo: assert 3 with today's date (a test that changes as the calendar moves). PR 1.
- **D3, reversible (PR 1's driver): the split notice's open edges.** Multi-window and `--split`: one line, only when a piece really draws more than one page, the width sentence from the smallest-scale split piece, and no "keeps one" clause; a piece that stays one page keeps its own width notice. PDF's "floor above 10 pt" sentence folds into the split line. The count is the pages `paginate` drew, through an exported `splitNotice`; `PagePlanResult` gained `pages` and `noticeParts` for m4.s2. PR tier `[check]`, not the planned `[skim]`. Undo: the multi-window branch of `planPagedExport`. PR 1.

## Deviations

## Check-in items

### C1 Review m5.s1: the attribution slots
Kind: decision
Rec: (a) go on with the note as written, including R1: with no header card, the lane-label column is at least 86.164 px wide so the mark fits under the last lane's tab (relaxes m2's "no wider than the widest tab plus padding" once m5 lands) (b) go on without R1: an empty-title roadmap with short lane names falls back to the bottom band (c) redirect: name the slot or rule to change
Outcome: decided: (b) go on without R1
Note: b (after a before/after mockup of a short-lane empty-title roadmap)

### C2 m1.s1's slide-count check pins --now (D2)
Kind: decision
Rec: (a) keep D2: pin `--now`, assert one `pptx:` line with the count that date gives (b) assert 3 slides with today's date, as the spec reads
Outcome: decided: (a) keep the pinned date, as merged
Note: a (after the slide-1 comparison of today's date and --now 2026-02-09)

### C3 Merge PR 1: split notice
Kind: merge
Rec: (a) merge [#465](https://github.com/lolay/nowline/pull/465) (`[check]`, CI green, mergeable; Decisions to confirm in its body, logged as D3) (b) send it back with a change
Outcome: decided: merge
Note: merged (engineer, 2026-12-18 06:46 UTC)
