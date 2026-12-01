# Handoff: style an owner's name everywhere it is drawn

Branch `claude/gracious-rubin-p8d5y3`. Delete this file in the PR's last commit.

## State

Gate reached, nothing implemented. Pending question for the Owner (verbatim):
"Footnotes: a footnote accepts `owner:` but neither the panel entry nor the
superscripts draw it, and `resolveOwnerDisplay` has no footnote caller (#294
drew `link:` on footnotes, not `owner:`). So there is no footnote owner to
style. Proceed with group headers, parallel headers and the roadmap header
only, and leave footnote `owner:` undrawn (recommended), or also draw it?"

Before/after renders of `tests/entity-owner-styles.nowline` were sent in the
session (the after is a hand-edited SVG, not an implementation).

## Plan once approved

1. `owner-display.ts`: `resolveOwnerDisplay` returns `style` and `icon`, and
   undefined for `text:none`; fold `resolveLaneOwner` and `laneOwnerIconEntry`
   (swimlane-node.ts) into it. Build the `vocabularyStyles` for the roadmap
   header in `phases/measure.ts` (export the builder from layout-context.ts).
2. Types: `ownerStyle` / `ownerIcon` on `PositionedGroup`, `PositionedParallel`
   and `PositionedHeader`; rename `LaneOwnerIcon` to `OwnerIcon`.
3. Widths: `estimateOwnerTextWidth(owner, fontSizePx, style)` generalising
   `estimateFrameTabOwnerWidth`; each surface takes the max with its own
   pessimistic estimate. Container header (`container-header-geometry.ts`:
   glyph slot, label right edge, right slots, overrun, pins, `containerHeaderRightX`)
   and header card (`sizeBesideHeader`, indent 0 under `icon:none`).
4. Renderer: one shared owner-glyph helper in `authored.ts` used by the lane
   tab, container headers and the header card; `authoredTextAttrs(ownerStyle)`
   on the name; glyph ink = style `text`.
5. Tests (styled and unstyled, byte-identical unstyled), specs/dsl.md row,
   specs/rendering.md bullet, both man pages (fr restamp), `.changelog/`
   fragment, `make pre-commit`, draft PR from the template.
