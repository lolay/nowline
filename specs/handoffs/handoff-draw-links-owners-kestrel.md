# Handoff: draw links and owners on roadmap, lanes, notes (kestrel, card 2)

Branch: `claude/pensive-meitner-jsrnyn` (harness-assigned). Base: `main` at `5194d9e`,
after lolay/nowline#293 (card 1, merged). Queue: undrawn-props-kestrel 2.

Status: the Owner agreed to the treatment as shown (2026-12-01). Prototype applied and
finished: tests, specs, man pages (French restamped), changelog fragment and the
finalize coverage register done; `make pre-commit` running, then a draft PR.

## Gate question (answered: agree as shown)

"Draw `link:` and `owner:` as shown in the before/after renders? Links: the item's link
tile after the title, title and tile in one `<a>` (roadmap header after the title's last
line; swimlane chiclet between title and owner; footnote entry after the title). Owners:
roadmap owner as a glyph + name line under the author; group/parallel owner as glyph +
name after the header title, in the header's ink."

Options offered: agree as shown (recommended); change the treatment (say how).

## Prototype

- Patch: `gs://lolay-agents-outputs/linux/2026-12-01/cse_01BNKwNY68mub3abCTvqWejd/undrawn-props/prototype.patch`
  (same folder holds the before/after SVG and PNG renders). `git apply` it on this branch.
- New fixtures committed: `tests/entity-links.nowline`, `tests/entity-owners.nowline`.
  No existing file under `examples/` or `tests/` uses these keys, so no existing render
  should change; verify with the snapshot suite and `make determinism` after applying.

## Design in the prototype

- `link-target.ts` `resolveLinkTarget` (wraps `parseLinkIcon`), `owner-display.ts`
  `resolveOwnerDisplay` (replaces swimlane-node's private `resolveLaneOwner`; same
  resolution as an item's `resolveActorDisplay`, plus the glyph kind).
- Renderer `link-tile.ts`: `linkTileMarkup` + `linkAnchor`, extracted from item.ts
  (item output must stay byte-identical).
- Layout reserves the tile's slot whether or not `noLinks` is set (the item precedent:
  layout never sees `noLinks`); the renderer drops tile and anchor under `noLinks`.
- Tile and owner sit behind semibold titles by the frame tab's classed width estimate
  (`estimateSemiboldTextWidth`); reservations keep the pessimistic estimates.
- A wave-only group with `owner:` now draws its header (an owner needs one, like a
  footnote). Document in specs/waves.md §9.7.

## Remaining after agreement

Apply patch; tests (layout geometry, renderer markup, noLinks, disallowed scheme,
wave-only group with owner); confirm none of these keys warn `NL.W0706`; specs/dsl.md,
specs/rendering.md, specs/waves.md; both man pages (French restamped per steward skill);
`.changelog/` fragment; `make pre-commit`; draft PR with before/after; remove this file
before marking ready.
