# Plan: draw `icon:` where an entity has a slot

Status: m1 proposal shown to the Owner; waiting on the four design questions below before implementing.

Branch: `claude/confident-gates-lyv2i9` (runner-assigned; the prompt's `feature/draw-icon-style` is the topic name only).

## Rule

"If there is a way to apply the style, then it should be displayed. But, if setting something that isn't applicable, it would warn." Applied to `icon:`.

## Proposed slots

| Entity | Where the icon draws | Size | Colour |
| --- | --- | --- | --- |
| item | Leading column of the bar: after the link tile and the in-bar `after:` glyph, before the title. The whole caption (every title line and the meta line) indents past it, as it does for the link tile. When the caption spills out of a narrow bar, the icon spills with it, ahead of the title. | 12 px, top-aligned with the `after:` glyph's row | the title's colour |
| swimlane | Frame tab, before the name; the tab widens by the icon and a 4 px gap | 12 px | the tab's text colour |
| group, parallel | Header title row, before the title (past an `after:` glyph). An icon counts as header content, so an untitled container with one gets a header row. | 11 px | the header ink |
| label | Its chip, before the text; the chip widens by the icon | 9 px | the chip's text colour |
| anchor, milestone | Marker row, between the diamond and the label (mirrored when the label flips left) | 11 px | the label's colour |
| footnote | Its panel entry, before the title. Not on the superscripts on hosts. | 11 px | the title's colour |
| person, team | Today: replaces the lane tab's owner glyph. Add: replaces the group/parallel header's owner glyph too, and `shield`, `warning`, `lock` now draw. | as today | as today |
| status | Question 1 | | |
| size | Question 2 | | |
| roadmap | Question 3 | | |
| wave | Question 4 | | |

Value forms, every slot: a library name draws its SVG; a `symbol` id draws its `unicode:` as text; an inline literal draws as text; `multiplier` draws `×`; `none` (the default) draws nothing and reserves nothing. Where `text:none` hides the slot's text, the icon goes with it.

Library: add Lucide `shield`, `triangle-alert` (as `warning`) and `lock` to `RENDERER_BUILTIN_ICON_SVG`, 24x24, `currentColor`, ASCII `S`, `!`, `L` (to confirm against the rendering.md glyph table).

Warnings (`NL.W0703`): `icon` joins the drawn keys of anchor, milestone and footnote (it warns there today). Entities answered "warn" below keep or gain the warning.

Unstyled renders: no rendered fixture under `examples/` or `tests/` sets `icon:` today (only `tests/grammar-properties.nowline`, which is not rendered), so every existing SVG and snapshot stays byte-identical. A new `tests/style-icons.nowline` fixture covers every slot.

## Mockup

Renders from a renderer-only hack (since reverted), saved to the session's outputs bucket:
`icon-slots.nowline`, `icon-slots-before.png`, `icon-slots-after.png`, `icon-mock-hack.patch`.

## Questions for the Owner

1. status: replace the status dot with the icon, in the dot's colour, on every item with that status (recommended), or warn.
2. size: warn, no slot (recommended), or draw before the size token in the meta line.
3. roadmap: draw before the header card's title (recommended), or warn (the logo already fills that role).
4. wave: draw before the strip label, like the date-floor glyph (recommended), or warn.

## Steps (after the answers)

- m1.s1 [deep] layout: shared `resolveEntityIcon` (generalise `laneOwnerIconEntry`), reserve each slot in geometry (caption inset, frame tab, container header, chip width, marker label box, footnote title column), add `icon` fields to the positioned types.
- m1.s2 [exec] renderer: draw each slot; add the three glyphs.
- m1.s3 [exec] core: `ENTITY_DRAWN_STYLE_KEYS` per the answers; validator tests.
- m1.s4 [exec] tests: byte-identity of unstyled renders, one test per slot, new `tests/style-icons.nowline`.
- m1.s5 [exec] docs: `specs/dsl.md`, `specs/rendering.md`, both man pages (French restamped per the steward skill), `.changelog/` fragment.
- m1.s6 [exec] `make pre-commit`, draft PR from `.github/PULL_REQUEST_TEMPLATE.md`, after renders in the PR.
