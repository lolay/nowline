# Plan: draw `icon:` where an entity has a slot

Status: design approved by the Owner (answers below); implementing m1.s1.

Branch: `claude/confident-gates-lyv2i9` (runner-assigned; the prompt's `feature/draw-icon-style` is the topic name only).

## Rule

"If there is a way to apply the style, then it should be displayed. But, if setting something that isn't applicable, it would warn." Applied to `icon:`.

## Proposed slots

| Entity | Where the icon draws | Size | Colour |
| --- | --- | --- | --- |
| item | Inline at the start of the title's first line, as if it were an emoji plus a space, past the link tile and the in-bar `after:` glyph. Only line 1 carries it: line 2 and the meta line start at the normal caption inset. Wrap: all on one line if it fits; else the icon alone on line 1 and the whole title on line 2 if the title fits there; else a normal word break with the icon leading line 1. The two-line limit and the spill rule are unchanged; a spilled caption carries the icon at its head. | 12 px on the title's row | the title's colour |
| swimlane | Frame tab, before the name; the tab widens by the icon and a 4 px gap | 12 px | the tab's text colour |
| group, parallel | Header title row, before the title (past an `after:` glyph). An icon counts as header content, so an untitled container with one gets a header row. | 11 px | the header ink |
| label | Its chip, before the text; the chip widens by the icon | 9 px | the chip's text colour |
| anchor, milestone | Marker row, between the diamond and the label (mirrored when the label flips left) | 11 px | the label's colour |
| footnote | Its panel entry, before the title. Not on the superscripts on hosts. | 11 px | the title's colour |
| person, team | Replaces the lane tab's owner glyph (today) and the group/parallel header's owner glyph (new), and leads its name in an item's meta line (new, like size). `shield`, `warning`, `lock` now draw. | as today; 11 px in the meta line | as today; the meta line's colour |
| status | Replaces the status dot on every item with that status | 12 px, centred on the dot | the dot's colour |
| size | Before its token in the meta line (`★ 3`) | 11 px | the meta line's colour |
| roadmap | Before the header card's title | the title's cap height | the title's colour |
| wave | Before the strip label, like the date-floor glyph; dropped when the cell is too narrow | 12 px | the label's colour |

Value forms, every slot: a library name draws its SVG; a `symbol` id draws its `unicode:` as text; an inline literal draws as text; `multiplier` draws `×`; `none` (the default) draws nothing and reserves nothing. An explicit `icon:` survives `text:none`: the words are hidden and the icon draws alone in the slot's theme colour. A person or team without `icon:` still hides its default glyph with its name.

Library: add Lucide `shield`, `triangle-alert` (as `warning`) and `lock` to `RENDERER_BUILTIN_ICON_SVG`, 24x24, `currentColor`, ASCII `S`, `!`, `L` (to confirm against the rendering.md glyph table).

Warnings (`NL.W0703`): every entity that takes `style:` now has a slot, so `icon` warns nowhere: it joins the drawn keys of size, status, anchor, milestone and footnote.

Unstyled renders: no rendered fixture under `examples/` or `tests/` sets `icon:` today (only `tests/grammar-properties.nowline`, which is not rendered), so every existing SVG and snapshot stays byte-identical. A new `tests/style-icons.nowline` fixture covers every slot.

## Mockup

Renders from a renderer-only hack (since reverted), saved to the session's outputs bucket:
`icon-slots.nowline`, `icon-slots-before.png`, `icon-slots-after.png`, `icon-mock-hack.patch`.

## Decisions (Owner, 2026-12-01)

1. status: replace the status dot.
2. size: draw before the token (`★ 3`). Use cases discussed: points, a flag on a bucket, glyph-only tokens (a Unicode glyph can already be the size's title).
3. roadmap: before the header title.
4. wave: before the strip label.
5. An explicit `icon:` survives `text:none` (icon only), on every entity.
6. Wrapping: the icon is part of the title's text (an emoji plus a space). Break after the icon when the whole title then fits on the next line, else break at a word; the meta line stays left-aligned. Applied to every title that wraps: item, footnote entry, roadmap header.

Follow-on by the same rule (agent's call, reported): a person's or team's `icon:` also leads its name in an item's meta line.

## Steps (after the answers)

- m1.s1 [deep] layout: shared `resolveEntityIcon` (generalise `laneOwnerIconEntry`), reserve each slot in geometry (caption inset, frame tab, container header, chip width, marker label box, footnote title column), add `icon` fields to the positioned types.
- m1.s2 [exec] renderer: draw each slot; add the three glyphs.
- m1.s3 [exec] core: `ENTITY_DRAWN_STYLE_KEYS` per the answers; validator tests.
- m1.s4 [exec] tests: byte-identity of unstyled renders, one test per slot, new `tests/style-icons.nowline`.
- m1.s5 [exec] docs: `specs/dsl.md`, `specs/rendering.md`, both man pages (French restamped per the steward skill), `.changelog/` fragment.
- m1.s6 [exec] `make pre-commit`, draft PR from `.github/PULL_REQUEST_TEMPLATE.md`, after renders in the PR.
