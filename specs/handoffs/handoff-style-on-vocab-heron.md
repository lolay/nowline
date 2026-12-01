# Handoff: apply style: on people, teams, sizes, statuses, markers (heron)

Branch: `claude/stoic-pascal-sq47h9` (runner-assigned; the prompt's `feature/style-on-markers-vocab` is the topic only).
Queue: undrawn-props-kestrel 3. Sibling: lolay/nowline#293 (Queue 1, open) touches `specs/dsl.md`, both man pages, `codes.ts`, `validator/style.ts`, `tables.ts`, `value-tables.ts`; expect conflicts there.

## State

Gate passed 2026-12-01: the Owner chose to fold the warning into `NL.W0703` and approved the table as drawn (queue a separate card for drawing `icon:`). Implementation in progress.
Gate page: https://claude.ai/artifact/VFdpjm1A1259cwJCGPXqie (applicability table, before/after mockup, four judgment calls).

## Questions asked at the gate (answered)

1. Warning code: fold into `NL.W0703` (recommended: it already means "this style key does nothing on this entity"; generalise its slug to style-key-not-drawn, args gain a key list) or a new `NL.W0708`.
2. Approve the applicability table as drawn, or overturn any of the four calls: text-size warns everywhere here; icon applies only to person/team (lane-tab owner glyph); status stays narrow (tint, border colour, dot, caption colour); footnote fg = number, text = words.

## Applicability table (proposal)

| key | person, team | size | status | anchor | milestone | footnote |
| --- | --- | --- | --- | --- | --- | --- |
| bg | warn | warn | bar tint | diamond fill | diamond fill | warn |
| fg | warn | warn | bar border + dot | diamond outline + cut line | same | panel number + superscripts |
| text | owner name (meta line, lane tab name+glyph) | size token (`none` hides) | caption | label | label | title + description |
| font, weight, italic | owner name | size token | warn | label | label | font: title+desc; weight/italic: title |
| border | warn | warn | warn | cut line dash | cut line dash | warn |
| shadow | warn | warn | warn | diamond | diamond | warn |
| icon | lane-tab owner glyph | warn | warn | warn | warn | warn |
| everything else | warn | warn | warn | warn | warn | warn |

Only authored keys change the render (detect via core `styleLayers`), so unstyled files stay byte-identical. Status style sits under the item's own chain (fills only theme-default values, like today's tint). No fixture or snapshot uses these, so no existing render moves.

## Facts found

- No entity draws `icon:` today (items and swimlanes included): card candidate.
- Item bars don't draw `border:` dashes.
- rendering.md already claims milestone cut line uses resolved `fg`; renderer ignores it.
- Probe fixture (becomes `tests/style-on-vocab.nowline`): styles `owner-ink` (text purple, bold), `size-ink` (text orange, italic), `hold` (bg #fef3c7, fg #b45309, text #78350f), `gate` (orange bg/fg/text, bold) on an anchor, `launch` (green) on a milestone, `vendor-note` (fg/text purple, italic) on a footnote; `size med "M"`, `status on-hold`, `person sam`, `team core`, roadmap `length:10w`.

## Resume

After the Owner answers: implement layout (authored-key paint on PositionedAnchor/Milestone/FootnoteEntry, meta-line token runs, lane-tab owner style, status layer), renderer, validator warning, tests incl. no-warning cases, specs/dsl.md, specs/rendering.md, both man pages (French restamped per `.claude/skills/steward/SKILL.md`), `.changelog/` fragment, `make pre-commit`, draft PR with `.github/PULL_REQUEST_TEMPLATE.md` and "Queue: undrawn-props-kestrel 3". Remove this handoff before marking ready.

## Progress (2026-12-01)

Done and pushed: validator (`NL.W0703` folded), layout (`resolveAuthoredStyle`, markers, footnotes, meta runs, status layer, lane owner), renderer, tests, `tests/style-on-vocab.nowline`, specs, man pages (French restamped), changelog fragment. `make pre-commit` found the finalize-coverage register (`packages/layout/test/finalize-coverage.json`) needed the new fixture; regenerated (only additions). Next: green `make pre-commit`, open the draft PR (body drafted in `.scratch/pr-body.md`, rebuildable from the PR template), run `/code-review`, ship.

The `icon:` follow-up card ("[deep] Draw icon: on items, lanes and markers") was sent with `spawn_task`, which timed out; it may not have queued. Its prompt is in the session's final report.
