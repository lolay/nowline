# Handoff: footnote indicators on groups and parallels (#280)

Branch: `claude/nice-maxwell-esjnd7` (harness-assigned). Session handoff; remove before the PR is marked ready.

## Status

Done and pushed (89f85eb): group/parallel header superscripts, NL.E0506 for on: naming person/team/label/size/status/footnote/roadmap (maintainer's call; teams.nowline retargeted to lane `mobile`), specs, fixture `tests/container-footnotes.nowline`, changelog fragment. `make pre-commit` green.

Maintainer decisions so far: placement at the right end of the title row; unlisted kinds and person/team are errors; anchor and milestone get drawn numbers in this PR (placement not yet approved).

Finding: an "untitled bracket:none container" can't carry a footnote (on: needs an id, the id titles the container), so that edge case is vacuous; `hasFootnotes` stays in `containerChrome` anyway.

## Pending question (verbatim to the maintainer)

The triage session (session_01BNKwNZa4pBaQRZ6qMaVKjJ) asked to fold #282 (multi-number footnotes collide and spill off item bars) into this PR with one shared footnote-number helper for every host. Mockups: `.scratch/i282-pair.png`, `.scratch/markers-pair.png` (regenerate from `.scratch/i282.nowline` = #282 repro, `.scratch/markers.nowline`).

1. Fold #282 in here, or separate PR?
2. Number format: comma-joined run ("4,12", no space, matching swimlane tabs today); collapse to "first +N" when the run doesn't fit the host's slot; if even that doesn't fit in the bar, it moves to the spill column after the caption.
3. Anchor/milestone: number right after the label text, 8 px bold superscript in the label colour, label box widened so the marker-row packer reserves it.

No example or fixture has two or more footnotes on one host, so the comma format moves no existing diagram.

## Resume

`make build-fast`, then continue from the answers above.
