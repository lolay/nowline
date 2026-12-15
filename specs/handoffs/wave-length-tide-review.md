## Summary

Specs a minimum length for waves: `length:` on a `wave` line, and a `default wave` line to set it for every wave. Spec only; nothing is built.

## Motivation

Today a wave has no size of its own. It opens when the previous wave's slowest member ends and closes when its own slowest member ends (`waves.md` §5.1). `length:` on a wave is the warning `NL.E1105` and is ignored, and there is no `default wave` line. A team that runs on a cadence ("every wave is at least 5w") has to add a placeholder 5w item per wave in a dummy lane, which draws a bar and shows up as the wave's "held by" member.

This makes `length:` a floor, measured as an item's `duration:` that opens with the wave would be. A wave whose work runs longer simply grows, with no diagnostic. `default wave length:5w` writes the cadence once. `waves.md` §14 plans the build in two milestones.

## Before and after

| Input | Before | After |
| --- | --- | --- |
| `wave w1 length:4w`, members end at W3 | `NL.E1105`, ignored; w1 is [W0, W3] | w1 is [W0, W4], held by its length |
| `wave w2 length:4w`, a member ends at W10 | `NL.E1105`, ignored; ends at W10 | ends at W10; grows past 4w, no diagnostic |
| `default wave length:4w` | parse error (`wave` is not a default entity type) | sets the minimum for every wave without its own `length:` |
| `wave w3 length:2w`, no members | `NL.I1006`, not drawn, zero width | drawn as an empty 2w column; not in `NL.I1006` |
| `wave w4 length:none` under a default | n/a | opts out of the default |
| `length:soon` or `length:0w` on a wave | `NL.E1105` | `NL.W1102` (warning), ignored, falls back to the default |
| Included file with a different resolved length | passes | `NL.E0202` `length` variant (error) |

## Review guide

Review tier: [study], because it fixes new DSL syntax (`length:` on a wave, `default wave`) and a new include-agreement rule.
Blast radius: none yet (spec only). Once built, files that already write `length:` on a wave change render; everything else stays byte-identical. A revert of this PR is safe.
Review time: ~20 min

1. [study] [`specs/waves.md`](https://github.com/lolay/nowline/pull/PRNUM/files#diff-26c8347b4f238a5ccc367b572c70f9e51bf42dd5080ee05b73998e76fc2f06d2) §4.2, §4.5, §5.1: `length:` is a minimum measured like an item `duration:` from `S_k`; `default wave` applies `length:`, `owner:`, `status:` and style and bans `after:`; held-by-length when the length binds
2. [study] same file §7 and Example 22: include agreement compares resolved lengths; the worked numbers hold
3. [check] same file §8.2, §9.1, §10: the barrier driver gains `lenEnd` (monotone, so termination holds); empty waves with a length are drawn; XLSX `Length` column, MS Project `(minimum length)` task
4. [study] [`specs/dsl.md`](https://github.com/lolay/nowline/pull/PRNUM/files#diff-561c60fbf17fd8a6529efa8bdc434f9055131e8d128820e69a026c96f73dd0a8): the canonical reference matches `waves.md` (Wave Declaration, Defaults tables, rules 12, 23a, WV3, WV19)
5. [check] [`specs/rendering.md`](https://github.com/lolay/nowline/pull/PRNUM/files#diff-b90949574cecdb12965bf0d1595224916e4b27fe9c3e6b65922cdcdf2113460b): strip, XLSX and MS Project mirror `waves.md`
6. [skim] [`specs/milestones.md`](https://github.com/lolay/nowline/pull/PRNUM/files#diff-c85d8f05fd64e936a2c43042a99766beae33410ae24c41cd1cfd801983538f7d): a "specified, not built" row
7. [skim] `waves.md` §14: two milestones, the visual-change gate on the new fixture

Needs your call: `default wave` also applying `owner:` and `status:` (consistent with `default swimlane` and `default group`, but beyond the ask), and drawing an empty wave that has a length.

## Validation

- `make pre-push`: pass
- Example 22's schedule: computed by hand from §5.1, not run (nothing is built)
- Docs: no docs map in `AGENTS.md`; the specs are the docs, and `dsl.md`, `rendering.md` and `milestones.md` are updated beside `waves.md`. README and man pages change when it's built (§14 m2).

## Rollback

Revert the squash commit.

<details open>
<summary>[study] Language and semantics</summary>

The recurrence becomes:

```
Λ_k = S_k + span(len_k, S_k)   (−∞ with no length)
E_k = max(S_k, Λ_k, max member end)
```

`span` is the span a `duration:<len>` item opening at `S_k` would have, so non-working days stretch it under `calendar:business`. It reuses the roadmap's `length:` key, which already means "minimum span, not a cap".

</details>

<details>
<summary>Decisions</summary>

- A minimum, not a fixed length with an overrun warning: fixed-length waves stay a non-goal (§12), and a deadline is still a dated milestone `after:<wave>`.
- `default wave` is allowed although `default item` bans `duration:`: an item's size is the item, while a wave's span still comes from its members.
- `after:` is banned on `default wave`, as sequencing keys are on every default line.
- MS Project models the length as a task feeding the wave-end task, appended so no UID renumbers.

</details>

## Checklist

- [x] I ran `make pre-push` locally.
- [ ] I added or updated tests where the change affects observable behavior. (Spec only.)
- [x] I updated documentation (READMEs, `specs/`, inline comments) where the change affects observable behavior.
- [x] I added a `.changelog/` fragment for any user-observable change, or the PR is labelled `no-changelog` (see [`.changelog/README.md`](../.changelog/README.md)).
- [x] If this changes or removes behaviour a pending `.changelog/` fragment or `[Unreleased]` entry describes, I edited or deleted that entry instead of adding a contradicting one.
- [x] I have disclosed any AI assistance below with an `Assisted-by:` line (see [AI_POLICY.md](../AI_POLICY.md)).
- [x] I have read [CONTRIBUTING.md](../CONTRIBUTING.md) and agree to license my contribution under Apache 2.0.

## AI assistance

Assisted-by: Claude Code

https://claude.ai/code/session_01U87if7yV4tCVoP17wL5BSx
