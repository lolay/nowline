# Handoff: item break (ember)

Branch: `claude/friendly-edison-taz3ot`. Spec only; no code and no PR. The spec, this handoff and the mockups are committed and pushed.

## What was decided

A new DSL feature, `break`, nested under an `item`, pauses the item's work. The full design is [`specs/break.md`](../break.md) (Status: Proposed). In short:

- `break` takes exactly two of `after:`, `before:` and `duration:`. The item's `size:` or `duration:` stays its total work.
- `after:` and `before:` take a relative offset (`2w`, `50%`) or the usual references. `before:` on a break is hard (it sets the resume date), unlike everywhere else.
- The item draws as stretches on one row, with square gap-facing corners and a dotted connector. A collapsed break draws nothing.
- On a waved item, `before:<wave>` moves the work after the break into that wave, so membership is per stretch.
- Rejected: a `continues:<id>` link between two items (needed the first exception to "rows never move up").

## What is done

- `specs/break.md`, including the migration plan (m1 to m4) and the list of decisions taken while writing (§13), which the maintainer should check first.
- Two approved mockup images, referenced from the spec: `specs/handoffs/item-break-mock-waves.png` and `specs/handoffs/item-break-mock-anchors.png`. They are mockups, made with a throwaway packer prototype plus SVG post-processing (since reverted). They show the intended look, not an implementation. The relevant source lines are the spec's worked examples (§9).
- No `dsl.md` pointer was added: nothing in it misleads a reader today.

## What is pending

1. Spec written, reconciled with main at `7acbce9` and pushed; maintainer review of `specs/break.md` starting with §13 (decision 20 records the reconciliation).
2. Implementation by milestone (m1 to m4 in the spec), using cheaper subagents for the `[exec]` and `[fast]` steps and a stronger model for the `[deep]` ones (the validator, the resolver, the wave plan, both scheduling engines and the layout model).
3. No release between m1 and m4: until m3, a break validates but the item draws as a plain bar.
4. m1 in progress: s1 (grammar and AST) and s2 (printer and round-trip) are being implemented first; s3 (validator) and s4 (editor support) follow.

## Side finding

Fixed on main by #290 (`7acbce9`): forward `after:` and `before:` references are honoured and loops through lane order are a circular-dependency error. The spec was reconciled with it (`specs/break.md` decision 20).
