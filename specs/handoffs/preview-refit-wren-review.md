## Summary

The preview (`@nowline/preview-shell`) now keeps a diagram fitted when a later render changes its size, until the user zooms or pans by hand. Today only the first render is fitted.

## Motivation

`mountPreview` fits the first SVG it gets (`initialFit`, default fit-page) and keeps that scale for every later `setSvg`, even while still in a fit mode. A resized viewport is re-fitted, a resized diagram isn't. A host that renders a placeholder before its real document therefore shows the real one at the placeholder's zoom: a web app opening a shared roadmap drew a one-lane, twelve-month diagram at 85% with wide margins instead of filling the width. Editing has the same gap: widen the timeline and the diagram overflows or shrinks off-fit until you press fit again.

## Before and after

| A later `setSvg` with a different size | Before | After |
| --- | --- | --- |
| Fit-page or fit-width, not touched | keeps the first diagram's scale | re-fitted to the new size |
| Fit-width, scrolled down, diagram only grows taller | unchanged | unchanged: same scale, same scroll |
| Fit-width, diagram gets wider | keeps the scale (overflows) | scale shrinks, anchored top-left, scroll kept proportionally |
| User zoomed (buttons, wheel, `setZoom`) or space-dragged | keeps the user's zoom | keeps the user's zoom |
| Viewport has no width (hidden panel) | keeps the scale | keeps the scale; the resize observer fits when it shows |

## Review guide

Review tier: [check], because it changes when every preview host (VS Code, MCP Apps preview, web apps) rescales the diagram.
Blast radius: preview zoom only, no rendered output; a wrong call shows a diagram at the wrong zoom until the user presses fit. Revert the squash commit.
Trade-off: while editing in a fit mode the zoom now follows the diagram (a new lane in fit-page shrinks it), where before it held still until the user re-fitted. Chosen to match what a viewport resize already does; a user who wants it fixed zooms once.
Proof: `re-fits when a later SVG has a different size and the user has not zoomed` and `re-fits a resized diagram in fitPage mode too` fail against `main`'s `mount.ts` and pass here.
Review time: ~8 min

<details>
<summary>Reading order and validation</summary>

1. [check] [`packages/preview-shell/src/mount.ts`](https://github.com/lolay/nowline/pull/PRNUM/files#diff-a2725c7f76fb6849ed2e6057f1b975740ecb98189f0f8923be56065adafbe293): `setSvg`'s new branch only runs when not dirty, in a fit mode, with a laid-out viewport; `setScale(..., 0, 0)` keeps scroll when the scale doesn't change. `fitPage`/`fitWidth` now share `fitPageScale`/`fitWidthScale`, same math.
2. [check] [`packages/preview-shell/test/mount.test.ts`](https://github.com/lolay/nowline/pull/PRNUM/files#diff-09d0f7d164519c5717ca912fe02b52a79fb1e7f92f09d054f109e426a414691f): four new cases (re-fit width, re-fit page, scroll kept on a height-only change, manual zoom kept).
3. [skim] [`.changelog/preview-refit-resized-diagram.txt`](https://github.com/lolay/nowline/pull/PRNUM/files#diff-23ce7d3dda008f93a287fcc885b301cb250971a09ca14cf40f0e7441454e1cdd), [`packages/vscode-extension/.changelog/preview-refit-resized-diagram.txt`](https://github.com/lolay/nowline/pull/PRNUM/files#diff-1d10737330aff752854f882450139ebcb267071a09a80a2eae0cb1fc66bf3d28)

## Validation

- `make pre-push`: lint, build-fast and typecheck pass; preview-shell 89, preview 32, vscode-extension 217, mcp 810 pass. One cli test fails locally, `render-asset-root` "resolves a relative --asset-root against the working directory": the runner's checkout and tmpdir share `/scratch`, so the test's `path.relative(process.cwd(), …)` resolves elsewhere. Untouched by this PR and green on `main`'s CI; CI here is the check.
- New tests against `main`'s `mount.ts`: the two re-fit cases fail, the scroll and manual-zoom cases pass (they guard regressions).
- `make changelog-check BASE=origin/main REQUIRE=1`: pass; no pending fragment covers preview fit.
- Rendered output: not affected (viewport scale only; no SVG, snapshot or determinism golden changes).

</details>

<details>
<summary>Decisions</summary>

- Fix in the shell, not in each host: a host-side re-fit after loading a document would cover one app and leave VS Code and the MCP preview with the same gap.
- Scale-only re-fit instead of calling `fitPage`/`fitWidth`: those reset scroll to the top, and wheel scrolling doesn't mark the view dirty, so every edit would have jumped a reader back to the top.

</details>

## Rollback

Revert the squash commit. Nothing persisted or published depends on it beyond the next release of `@nowline/preview-shell`.

## Checklist

- [x] I ran `make pre-push` locally.
- [x] I added or updated tests where the change affects observable behavior.
- [x] I updated documentation (READMEs, `specs/`, inline comments) where the change affects observable behavior.
- [x] I added a `.changelog/` fragment for any user-observable change, or the PR is labelled `no-changelog` (see [`.changelog/README.md`](../.changelog/README.md)).
- [x] If this changes or removes behaviour a pending `.changelog/` fragment or `[Unreleased]` entry describes, I edited or deleted that entry instead of adding a contradicting one.
- [x] I have disclosed any AI assistance below with an `Assisted-by:` line (see [AI_POLICY.md](../AI_POLICY.md)).
- [x] I have read [CONTRIBUTING.md](../CONTRIBUTING.md) and agree to license my contribution under Apache 2.0.

## AI assistance

Assisted-by: Claude Code

https://claude.ai/code/session_01BNKwNZ2v4sVp5NTC3Dfvkg
