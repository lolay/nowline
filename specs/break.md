# Nowline Breaks

**Status: Implemented (m1 to m4).** As built: the exports differ from the first draft in the ways decisions 39 to 43 and 46 record.

This is the design for `break`, a line nested under an `item` that pauses the item's work for a stretch of time. It is implemented. Where this file and [`dsl.md`](./dsl.md) disagree after implementation, fix whichever is wrong in the same PR. It was written against `dbe9b87` and reconciled with `main` at `7acbce9` (decision 20).

Related files:

- **Fixtures that show the look:** [`tests/break-waves.nowline`](../tests/break-waves.nowline) (Example 1, 2 and 4), [`tests/break-anchors.nowline`](../tests/break-anchors.nowline) (Example 3) and [`examples/breaks.nowline`](../examples/breaks.nowline), rendered by `make build` and in the review gallery.
- **Builds on:** [`waves.md`](./waves.md) (barriers), [`true-width-layout.md`](./true-width-layout.md) (bars on their dates), [`scheduler-unification.md`](./scheduler-unification.md) (engine C is canonical).

## 1. Summary

**A break is a pause in one item's work. The item keeps its total size or duration, the author states when the pause starts and ends, and the bar draws as several stretches on one row joined by a dotted line.**

Motivation. An author wants one item that is worked in stretches with gaps: work in wave Foundations, nothing during Build, the rest in Launch. Today they write two or three items with the same title. Nowline never levels resources ([`principles.md`](./principles.md)), so the tool does not decide where the pauses go; the author states them.

**Authoring.**

- `break` is a line indented under an `item`, in the block that holds the optional `description`. Zero or more, in document order. It has no id and no title and cannot be referenced.
- A break takes exactly two of `after:`, `before:` and `duration:`.
- The item's `size:` or `duration:` stays its total work. A break adds elapsed time, never work.

**Computation.** Each break resolves to a window `[stop, resume)` in which the item does no work. The work flows around the windows. The next child in the lane follows the item's end.

**Drawing.** One row, one item, N stretches of equal height. A side that faces a gap is square, the outer ends keep the theme radius, a dotted connector runs along the bottom edge across each gap, and the caption is painted once.

**Waves.** A break can end its pause when a wave opens (`before:<wave>`). On a waved item the work after that break then belongs to that wave, so one item can be a member of several waves, one per stretch.

**Compatibility.** Files with no `break` parse, validate, lay out and render byte-identically, including their JSON AST (§8).

**Surface added.** One keyword (`break`), no new property keys.

## 2. Mental model

A break is a pause, not a task. The item is one piece of work with one owner, one status and one total; the break says it stops for a while.

- **Time versus work.** `duration:` and `size:` count work. A break counts only elapsed time. Add a break and the item's end moves later by the pause, never the work done.
- **Two of three.** A pause has a start, an end and a length. Any two fix the third: `after:` is when it starts, `before:` is when it ends, `duration:` is how long it lasts.
- **Offsets and references.** `after:` and `before:` take a relative offset into the item's own work (`after:2w`, `before:20%`) or the usual references (an item, group, parallel, milestone, anchor, wave or ISO date).
- **`before:` is hard here.** Everywhere else `before:` is soft: nothing moves and a miss paints red. On a break it sets the resume date. This is the one place `before:` moves anything, and it is stated at the top so nobody carries the soft reading over.
- **The item stays one block in its lane.** Nothing else in the same lane can run inside a gap. That is deliberate (§4.3); the other lane's work, or a later item, is how an author shows what preempted this one.

## 3. Syntax

### 3.1 Grammar (`packages/core/src/language/nowline.langium`)

```langium
ItemDeclaration:
    'item' (name=EntityName)? (title=STRING)?
    (properties+=EntityProperty)*
    (INDENT (
        (description=DescriptionDirective (breaks+=BreakDeclaration)*) |
        (breaks+=BreakDeclaration)+
    ) DEDENT)?;

BreakDeclaration:
    'break' (properties+=EntityProperty)*;
```

- A `break` is valid only in an item's block, after the optional `description`. Anywhere else, or before the `description`, it is a parse error.
- It has no `name` and no `title` slot. `break "Pause"` is a parse error, not a titled break.
- `DefaultEntityType` does not change, so `default break` is a parse error.
- The AST keeps `description` single-valued, and adds `breaks: BreakDeclaration[]` on `ItemDeclaration`.

### 3.2 Keys on a break

| Key | Meaning |
| --- | --- |
| `after:` | When the pause starts (work stops). One offset, or a reference, or a list of references. |
| `before:` | When the pause ends (work resumes). Same value forms. |
| `duration:` | How long the pause lasts. A duration literal, counted in working time under the roadmap calendar like an item duration. |
| `size:` | **Warning** (`NL.E1201`), the key is ignored. A pause has no effort; the hint says to put the work on the item and the pause length in `duration:`. |
| `wave:` | **Warning** (`NL.E1201`), the key is ignored. The hint says to use `before:<wave>`. |
| `status:`, `owner:`, `labels:`, `remaining:`, `capacity:`, `style:`, `link:`, `description` | **Warning** (`NL.E1201`), the key is ignored. These stay on the item. |

Exactly two of `after:`, `before:` and `duration:` must be present. All three is an error and fewer than two is an error (`NL.E1200`).

### 3.3 Offsets and references

`after:` and `before:` each take one of two shapes.

- **Offset.** A duration literal (`2w`) or a percent (`50%`). An offset cannot appear inside a list.
- **Reference.** The usual forms of [`dsl.md` § Dependencies and Anchoring](./dsl.md#dependencies-and-anchoring): the id of an item, group, parallel, milestone, anchor, wave or swimlane, an inline ISO date, or a list of those. The list meaning is the existing one: the latest for `after:`, the earliest for `before:`.
- **Declaration order does not matter.** As on an item, a reference may name work declared later (an item, group or parallel in a later swimlane, or a later track of the same `parallel`; the item's own lane is the exception: `after:<own lane>` is a loop and `before:<own lane>` is `NL.E1205 enclosing`, as for a group): lane order is presentation. A reference that closes a loop is the existing circular-dependency error (§4.1, §5). The one reference an item ignores and a break rejects is a floating milestone (§5, BK7); a swimlane id is a reference on both, read as a group's (decision 52).

References mean what they mean everywhere, applied to the pause.

- `after:x`: the pause starts when x finishes. For a date or an anchor, on that date. For a wave, when it closes.
- `before:x`: the pause ends when x starts. For a date or an anchor, on that date. For a wave, when it opens.

Offsets count the item's own work, as bar time (the unit of `duration:`), not effort. The two differ only when `capacity:` is not 1.

| Offset | Meaning |
| --- | --- |
| `after:2w` | Stop after 2w of this item's work, counted from the item's start or from the previous break's resume. Relative, never cumulative: an earlier break may stop on a date or an entity that moves, so a cumulative count would move with it. |
| `after:50%` | The same, with that share of the item's **total** work. |
| `before:1w` | Stop when 1w of work is left, counted from the end of the item's work. |
| `before:20%` | The same, with that share of the total. |

### 3.4 Valid pairs

| Pair | Reading |
| --- | --- |
| `after:<offset>` + `duration:` | Stop after that much work, pause for that long. |
| `after:<offset>` + `before:<ref>` | Stop after that much work, resume at the reference. |
| `before:<offset>` + `duration:` | Stop when that much work is left, pause for that long. |
| `after:<ref>` + `duration:` | Stop when the reference finishes, pause for that long. |
| `after:<ref>` + `before:<ref>` | Stop when the first reference finishes, resume when the second starts. |
| `duration:` + `before:<ref>` | Resume at the reference, having paused for that long, so the pause starts that long before it. |

Errors (`NL.E1202`):

- `after:<offset>` + `before:<offset>`: two split points in the work.
- `before:<offset>` + `after:<ref>`: two stop points.

**Known limit.** "Stop with 1w left and resume at `<ref>`" has no spelling, because one `before:` cannot be both the stop offset and the resume reference. Use `after:` with an offset or a reference to stop earlier.

**Out of scope for v1.** "Resume when item x finishes" is not expressible: `before:x` means before x starts, the existing rule, and it is not bent. Dates, anchors, dated milestones and waves cover the common cases.

### 3.5 Reserved keyword and v1 compatibility

`break` becomes a reserved keyword, so the compatibility question is the one [`waves.md` §4.7 and §4.8](./waves.md#47-lexer-and-v1-compatibility) answered for `wave`.

- **Bare-word uses keep parsing.** `EntityName` gains `| 'break'`, and `PropertyAtom`, `StylePropertyValue` and `BlockPropertyValue` gain `| 'break'` (the `'wave'` precedent in `nowline.langium`, which `'non-working'`, `'working'` and `'color'` have followed since). `item break`, `after:break`, `labels:[break]` and `owner:break` therefore still parse, and the generated `name` type stays `string`. The design brief assumed an item id named `break` would stop parsing; with this precedent it does not (decision 1).
- **Lexing.** `break:` lexes as a property key (longest match). `breaks` and `break-1` lex as `ID`.
- **No greedy-name hazard.** The residual ambiguity `waves.md` records (a bare keyword followed by a `wave` line) cannot arise: a `break` line is always one level deeper than its item, so an `INDENT` token sits between them.
- **Self-analysis gate.** As in waves, a test builds the parser with the production lookahead and `skipValidations: false` and asserts no definition error.

**Keyword budget.** `dsl.md` Design Rule 1 moves from "currently 25" (after `color`) to "currently 26". `break` has identity-free but real semantics: a window with a shape (two of three keys), a place in the schedule and a seam in the drawing. `item` cannot nest, `after:` only delays, and a `breaks:[...]` property cannot hold records of two keys each. The rejected alternative is in §10.

## 4. Semantics

### 4.1 Resolution

All quantities are working-day offsets from the roadmap origin, as in [`working-calendar.md`](./working-calendar.md) §5; a date that falls on a non-working day counts as the next working day (`NL.I1008` applies to a date on a break as it does on an item). `S[k]` is a wave's start from the barrier solver ([`waves.md`](./waves.md) §5.1). `W` is the item's total work, in working days.

```
s0 = max(seq, aft, F(first piece's wave))        // the item's start, today's rule
t = s0; R = W; wave = ew(item)                    // current time, work left, current wave
for each break b in document order, while R > 0:
    (stop, resume) = timing(b, t, R, W)           // table below
    next = b names a wave later than `wave` (waved item) ? that wave : wave
    stop = max(stop, t)                           // a window never starts before the previous resume
    if b has a duration d and a stop: resume = stop + d   // the pause keeps its length when the stop is clamped
    if stop >= t + R: continue                    // nothing left after it: collapses
    if next is a wave: resume = max(resume, S[next])   // work after the break is held at that wave's start
    if stop > t: emit piece [t, stop) in `wave`; R -= stop - t; t = stop
    if resume > t: t = resume                     // a gap; otherwise the break is collapsed
    wave = next
emit piece [t, t + R) in `wave`
```

- A **piece** is a run of work in one wave. A **stretch** is a maximal run of touching pieces, and is what is drawn. Pieces matter to the barrier, stretches to the picture. A collapsed break that moves membership leaves two pieces and one stretch (Example 2).
- The item spans the first piece's start to the last piece's end. `end(x)` is the last piece's end everywhere `end(x)` is read today.
- A break with an error resolves as collapsed and moves no wave (§5), so it is skipped. `timing(b, t, R, W)`, with offsets as work (a percent is `p x W`) and references as days (`after:` list: the latest end, `before:` list: the earliest start):

| Keys | stop | resume |
| --- | --- | --- |
| `after:<offset o>` + `duration:` d | `t + o` | `stop + d` (from the clamped stop) |
| `after:<offset o>` + `before:<ref>` | `t + o` | start of ref |
| `before:<offset l>` + `duration:` d | `t + max(R - l, 0)` | `stop + d` (from the clamped stop) |
| `after:<ref>` + `duration:` d | end of ref | `stop + d` (from the clamped stop) |
| `after:<ref>` + `before:<ref>` | end of first ref | start of second ref |
| `duration:` d + `before:<ref>` | start of ref `- d` | start of ref |

- **References.** A break's references follow the item's own rules on `main` (`dsl.md` "Dependencies and Anchoring", #290): a target declared later is honoured exactly as it is for an item, because engine C's `settleForwardRefs` repeats the lane walk and a reference to work this walk has not placed reads the previous walk's value. `after:<item>` reads the item's end (the last piece), `before:<item>` its start (its first piece); for a group or parallel, its end and its earliest child's start. Anchors, dated milestones and waves are always known. The two differences from an item:
  - A floating milestone, which an item's reference ignores, is an error on a break (§5, `NL.E1205 floating-milestone`): an ignored term would leave the break with one of its two values. An id that no schedule reads (a person, team, label, size, status, footnote or the roadmap) is dropped with the warning `NL.W0711` when its list keeps another term (`after:[a, sam]`), and is the error `NL.E1205 not-schedulable` when it was the only term (`after:sam`), as it would leave the break with one of its two values. A swimlane id is not an error: it reads like a group's, `after:<lane>` at the lane's last work's end and `before:<lane>` at its first work's start (decision 52).
  - `before:` moves a date here, so `before:` is an edge of the schedule like `after:`. A break's `after:` and `before:` are both edges of the item (to the target's end, to the target's start), and a loop through them, lane order included, is the existing "Circular dependency detected" error (rule 25), which names the implicit link (`b follows a in swimlane "s"`). `hasScheduleLoop`, which turns look-ahead off for a scope with a loop, counts them the same way. A scope with such a loop walks once with no look-ahead, so a break that reads nothing resolves as collapsed (§5, cascade control). The rule is general, not specific to loops: a break one of whose references a walk cannot place (work not walked yet with no look-ahead for it, a loop, an id that does not resolve) resolves as collapsed on that walk, where an item's reference to it reads 0 or is ignored (decision 29).
- **Convergence.** #290's settle argues that ends only grow. A break breaks that: with `duration:3w` and `before:r` on 4w of work, a start of `r` at 6.9w gives an end of 7w and a start at 7w collapses the break and gives 4w. Termination rests on the graph instead: without a loop, each walk fixes one more level of the dependency order, so the same cap (one walk per named entity) holds.
- **The window length is not "resume minus stop" when clamped.** A resume that is floored by a wave, or a stop that is clamped to the previous resume, changes the window, never the work. A pause given by `duration:` and a stop keeps its length from the clamped stop (decision 26); `before:` stays hard: the resume is the reference's start, or later when a wave holds it.

### 4.2 Collapse

A break that opens no gap between two stretches of work draws nothing. The item is one plain bar: no seam, no dots, normal rounded corners, and no diagnostic when the cause depends on the schedule. The cases:

- the stop is at or past the end of the work, or an offset is larger than the work left;
- the resume is at or before the stop;
- a window with no work on one side of it.

A window that covers the item's start just delays the start: the first stretch begins at the resume. The scheduler still records it in `ScheduledItem.breakWindows` (marked `overStart`), so the exports can show and carry the delay (decisions 39 and 42). A window with no work before it that follows another window extends that gap.

A collapsed break still moves wave membership. In Example 2 the first 5w end exactly when Foundations closes, so the break draws nothing, yet the last 4w belong to Build. The result is one 9w bar that crosses the Foundations/Build boundary. That is allowed, and [`true-width-layout.md`](./true-width-layout.md) §3.5 ("a bar can no longer paint past its wave's closing edge") gains the exception: a bar whose stretches are members of different waves can cross a boundary between them.

### 4.3 The item as a whole

- **Lane flow.** The next child in the lane, group or parallel track follows the item's end (the end of the last stretch). `after:<item>` elsewhere waits for that end. Item-level `after:`, `before:` and `wave:` keep their meaning for the item's start and end.
- **Nothing runs inside a gap.** This holds by construction: the lane cursor sits at the item's end, so no later sibling starts inside the gap, and a parallel's tracks sit on rows of their own. It is the deliberate limit of this design (§10).
- **`before:` on the item** compares the last stretch's end with the cap, as today. `NL.I1003` reads the same date.
- **Item properties stay item-level.** `status:`, `remaining:`, `owner:`, `capacity:` and `labels:` do not vary by stretch. Progress fills the stretches in order of work. Lane utilization reads the item's load only inside stretches, so a pause reads zero load.
- **Milestones, the date window and the now-line** read the last stretch's end as the item's end.

### 4.4 Waves

Membership becomes one wave per piece. The rules are [`waves.md`](./waves.md) §4.4 and §5 with these changes.

- **No `wave:` on a break.** `before:<wave>` ends the pause when that wave opens.
- **Waved item.** If the item has an effective wave, the work after a break that names a later wave belongs to the named wave: it is held at that wave's start and keeps that wave open until it finishes. Later stretches stay in it until another break names a later wave. This is forced: otherwise the resumed work would hold the earlier wave open and the named wave could never open.
- **Order.** The named wave must be later than the wave current at that point, else `NL.E1204` (analogous to `NL.E1103`). A break that names no wave leaves the resumed work in the current wave, which stays open through it. If a `before:` list names several waves, the earliest declared is the named one; its start is also where the pause ends, since it is the earliest.
- **Unwaved item (background work).** `before:<wave>` only times the resume. The item stays background on both sides and still draws hatched (Example 4).
- **`after:<wave>`** on a break is allowed only on an unwaved item. On a waved item it is an error (`NL.E1204`); use an offset.
- **Inherited waves.** A break may not name a wave when the item's effective wave comes from an enclosing `group wave:` or `parallel wave:`: that would opt out of the container's wave, which `NL.E1102` forbids (`NL.E1204`, decision 7).
- **Barrier theorem** holds per piece: for every pair of pieces `x` in wave k and `y` in wave j, k < j, `end(x) <= E_k <= S_j <= start(y)`.
- **Membership and counts.** `M_k` holds pieces. A wave's member count counts an item once however many pieces it has there. `heldBy_k` can name an item for the end of any one of its pieces.

**Solver changes** (`packages/layout/src/wave-barrier.ts`, `packages/core/src/language/waves-plan.ts`):

- `WavePlan` gains `pieceWaves(item): Array<number | undefined>`, one entry per piece in order, and `memberWave(item)` keeps returning the first. The list is static: one entry per break plus one, whether or not a break later collapses (decision 27).
- `WavePass.floor` and `apply` take a wave index as well as a node. `accumulate(item, end)` becomes `accumulate(item, wave, end)`, called once per piece.
- The pass loop and `solveWaveBarriers` are unchanged. A pass stays a function of the previous `S` and `E`: forward references, a break's included, settle inside the pass (§4.1). Termination holds because a piece in wave j depends only on constants, `S_1..S_j` and `E_1..E_{j-1}`: its start is the previous piece's end, which depends on lower waves.
- The static order check (`waves-order.ts`) reads an item's first piece's wave where a rule is about its start and its last piece's wave where it is about its end (decision 28).
- A break's references are not followed by the static order check (`waves-order.ts`: WV10 now follows an item's forward `after:`, but reads only `slot.node.properties`, never a break's). An unsatisfiable combination (for example a background item with `before:harden` followed in its lane by work in Launch) settles to the pass cap and layout emits the existing `NL.W1002` ("an ordering conflict that validation did not catch"). Decision 9.

### 4.5 Interaction with existing features

| Feature | Behaviour with breaks |
| --- | --- |
| `after:` / `before:` on the item | Unchanged for the item's start and end. |
| `parallel`, `group` | An item with breaks is one track child with one end. A group or parallel ends at its latest child's end. |
| Cycles | A break's references count as edges of the item (a swimlane id is an edge to the lane's end, or its start for `before:`, as a group's is): `after:r` waits for r's end, `before:r` for r's start, both as `after:`-class edges (a break's `before:` is hard). A cycle through them, explicit or through lane order, is the existing "Circular dependency detected" error. A reference to work in a later swimlane is no loop and is honoured; one to later work of the same lane is a loop (the later work follows the item). |
| Forward references | Honoured as on an item (§4.1). |
| Inline dates | The existing rules apply to a date on a break: at most one per direction (`NL.E0410`), `start:` required (`NL.E0412`), on or after `start:` (`NL.E0413`). `NL.E0411`'s text gains "and on a break". |
| `size:` with `capacity:` | An offset counts bar time, which is `effort / capacity`. A percent is of that bar time. |
| Calendar | Windows and offsets count working days. Under `non-working:show` a stretch paints straight across shaded days like any bar. |
| Includes | Break references follow `NL.E0302` (never cross a file). An included file's breaks take part in its scope's barrier. |
| `status:done`, `remaining:` | No scheduling effect; the fill is §7. |
| Dependency arrows, inline-date glyphs | A break's references draw no arrow and no glyph; the dotted connector already says it. |

## 5. Validation rules

Rules BK1 to BK8 run per file (and, through `resolveIncludes`, on every participating included file), beside the wave rules; BK9 is a layout-time warning. Codes are allocated in a new range, `NL.E1200` to `NL.E1299` (breaks), still unused on `main` (no `NL.E12xx` in `codes.ts`, whose highest error is `NL.E1106`; the last warning and insight are `NL.W1101` and `NL.I1008`). The range comment in `packages/core/src/i18n/codes.ts` gains it.

| # | Rule | Severity | Code |
| --- | --- | --- | --- |
| BK1 | `break` appears only in an item's block, after the optional `description`. | error | parse error |
| BK2 | Exactly two of `after:`, `before:`, `duration:`, each at most once. Variants `too-few`, `too-many`, `repeated`. | error | **NL.E1200** |
| BK3 | A break takes no other key. Variants `size`, `wave`, `other`. The key is ignored and the break stands; a break left with fewer than two pause keys reports `too-few` as well (decision 21). | warning | **NL.E1201** |
| BK4 | No `after:<offset>` + `before:<offset>` (`two-splits`), no `before:<offset>` + `after:<ref>` (`two-stops`). | error | **NL.E1202** |
| BK5 | Values: an offset or `duration:` is positive; a percent is in `(0%, 100%]`; an offset is not inside a list. Malformed literals keep the existing duration-pattern error (`NL.E0400`). `duration:` is one value: a list is an error. Variants `zero`, `percent`, `list`, `duration-list`. | error | **NL.E1203** |
| BK6 | Wave order (§4.4): a named wave is later than the current wave; `after:<wave>` only on an unwaved item; no named wave when the wave is inherited. Variants `not-later`, `after-wave`, `container-wave`. | error | **NL.E1204** |
| BK7 | References resolve (`NL.E0302`), do not name a floating milestone (`floating-milestone`) or an id that is no schedule target (`not-schedulable`: a person, team, label, size, status, footnote or the roadmap; see `isScheduleTarget`; a warning, `NL.W0711`, when the list keeps another term), and a `before:` does not name a swimlane, group or parallel that encloses the item (`enclosing`). A reference to later-declared work is fine (§4.1). Runs in every roadmap, with the existing `isFloatingMilestone` lookup of `waves-order.ts`. | error | **NL.E1205** |
| BK8 | A break's references are edges of the item in the rule 25 graph (`dependency-graph.ts`, §4.5), so a loop through them is reported. A swimlane reference is an edge to the lane's end (`after:`) or start (`before:`), as a group's is (decision 52). A reference to the item itself (either key) and an `after:` naming an enclosing group or parallel are loops, so they need no variant of their own. | error | existing |
| BK9 | A barrier that does not settle with breaks present. | warning | existing `NL.W1002` |

**Cascade control and no duplicates.**

- A break that fails BK2 skips BK4 to BK6 (the pair is unknown). A break with a list that holds an offset (BK5 `list`) skips BK4 and BK6 too: its shape is unknown (decision 22). A break whose `duration:` is not one valid literal (a malformed one, `NL.E0400`, or a list, BK5 `duration-list`) skips BK4 and BK6 too, and is errored on the status path (decision 50). BK7 runs on every reference that resolves, whatever BK2 found. A reference that does not resolve gets only `NL.E0302`, and an offset is never read as a reference, so it never gets one.
- A key a break may not take (BK3) is ignored, so it does not count toward the pair: `break size:2w after:1w` has one pause key and reports `NL.E1200 too-few` beside the `NL.E1201` warning (decision 21).
- `checkUnknownEntityProperties` skips a break's keys; `NL.W0700` never fires for them.
- A break with an error resolves as collapsed for the later rules and for layout. A break with only warnings (`NL.E1201`, `NL.W0711`) is not errored: it resolves with the ignored keys and terms dropped.

**Why BK7 is an error and not WV12's warning.** A reference to a floating milestone on an item is ignored (WV12 warns, in every roadmap) and costs nothing the author did not already ask for. An ignored term on a break leaves the pair underdetermined, so it is an error, in every roadmap (decision 8). `before:<enclosing>` is the same case, whether the container is a group, a parallel or the item's own swimlane: the container starts no later than the item, so the resume would land at or before the stop. `after:<enclosing>` and a self reference are loops, which rule 25 already reports.

**Messages (en-US).** Each code and variant gets an entry in `messages.en.ts` and `messages.fr.ts` (CI requires every en key in fr, `messages-coverage.test.ts`; [`localization.md`](./localization.md)). The validator stashes `{ code, args }` in `data` so the CLI re-formats in the operator's locale.

| Code | Message |
| --- | --- |
| NL.E1200 `too-few` | `A break needs exactly two of after:, before: and duration: to fix its window; this one has {count}. Add {missing}.` (`{missing}` reads `one of before: or duration:` for a break with one key, `two of after:, before: or duration:` for none.) |
| NL.E1200 `repeated` | `A break takes each of after:, before: and duration: at most once; this one repeats {key}:. Remove the extra {key}:.` |
| NL.E1200 `too-many` | `A break takes exactly two of after:, before: and duration:; this one has all three. Remove one: two already fix the window.` |
| NL.E1201 `size` (warning) | `"size:" is not allowed on a break: a pause has no effort. Keep the work on the item and give the pause a length with duration:.` |
| NL.E1201 `wave` (warning) | `"wave:" is not allowed on a break. To resume in a later wave, use before:<wave>: the pause ends when that wave opens.` |
| NL.E1201 `other` (warning) | `"{key}:" is not allowed on a break; only after:, before: and duration: describe a pause.` |
| NL.E1202 `two-splits` | `after:{a} and before:{b} are both offsets into the item's work, so they name two split points. Give one a date, an anchor, a milestone or a wave, or use duration:.` |
| NL.E1202 `two-stops` | `before:{a} and after:{b} both say when the pause starts. Pair before:<offset> with duration:, or after:<reference> with before:<reference>.` |
| NL.E1203 | `{value} is not a valid break {key}: {reason}.` (`reason`: `a pause or offset must be longer than zero`, `a percent must be above 0% and at most 100%`, `an offset cannot be one element of a list`, `a duration is a single value, not a list`; the last is echoed as the bracketed list, `[1w, 2w] is not a valid break duration: ...`) |
| NL.E1204 `not-later` | `Break on "{name}" names wave "{value}", but the work before it is in wave "{current}". Name a later wave, or remove the wave from before:.` |
| NL.E1204 `after-wave` | `after:{value} on a break of "{name}" is not allowed because "{name}" is in wave "{wave}". Use an offset such as after:2w.` |
| NL.E1204 `container-wave` | `Break on "{name}" names wave "{value}", but "{name}" takes wave "{wave}" from its enclosing {container}. Put wave: on the item instead of the {container}.` |
| NL.E1205 `floating-milestone` | `{key}:{ref} on a break of "{name}" refers to milestone "{ref}", which has no date. Floating milestones are placed after all work, so a break cannot read when it happens. Use a dated milestone, an anchor, a date or a wave.` |
| NL.E1205 `not-schedulable` | `{key}:{ref} on a break of "{name}" names {type} "{ref}", which nothing schedules against, so the break cannot read when it happens. Use an item, group, parallel, swimlane, milestone, anchor or wave, or a date.` |
| NL.E1205 `enclosing` | `before:{ref} on a break of "{name}" refers to "{ref}", which contains "{name}". It starts no later than "{name}", so the pause would end before it began. Use a date, an anchor, a milestone, a wave or work outside "{ref}".` |

## 6. Layout

**One item, one footprint.** The row packer sees a single item whose footprint runs from the first stretch's start to the last stretch's end (or the spill cluster's right edge, whichever is later). No packer rule changes, and "rows never move up" ([`true-width-layout.md`](./true-width-layout.md) §3.2) is untouched: this is the reason the design is a nested `break` and not a link between two items (§10).

**Engine C** (`packages/layout/src/schedule.ts` and `packages/layout/src/schedule/`) is canonical.

- A new pure function `resolveBreaks` in `packages/layout/src/break-windows.ts` implements §4.1 over a small axis interface (`advance`, `workBetween`, the wave floor), so engine C instantiates it with working-day indices and engine A with x.
- `walkNode` resolves an item with breaks to pieces, accumulates each piece into its wave, and returns the last piece's end for the lane cursor and the `itemEnd` map. `scope.itemStart` already exists on `main` (it holds each named item's and container's start, registered with its end), so `before:<item>` reads it; what is new is that wave ids are seeded into it with `S_k` (`walkScope` seeds only `itemEnd` today) and that the look-ahead map (`WalkScope.ahead`, ends only) also carries starts, so a forward `before:` reads the previous walk's start.
- Forward references and loops follow #290 (§4.1): `settleForwardRefs` settles a break's forward references with an item's, and `hasScheduleLoop` (`packages/core/src/language/dependency-graph.ts`) gains the break edges.
- `ScheduledItem` gains `stretches?: ScheduledStretch[]` (`start`, `end`, `days`, `wave?`, the wave's id), present only when an item has a gap. `start`, `end` and `days` keep their meaning: first start, last end, total work. Items without a gap are byte-identical.

**Engine A** (pixels) instantiates the same resolver with `scale.advanceX` and a `workBetween` counterpart on the x axis (`breakAxisX` in `break-layout.ts`; decision 30). `waveFloorX` and `accumulateWaveMember` take the piece's wave. `measureItem` takes the footprint from the stretches in place of `itemSpanPx(days)`. A forward `after:` or `before:` in a break reads engine C's spans through `RoadmapSchedule.spansByContent` (`aheadEdgeX`), whose item span is the hull (first start, last end), which is what both keys read. Engines A and C must agree on every stretch: the divergence register stays empty, and `date-truth.test.ts` checks each stretch's edges.

**Positioned model.** `PositionedItem.box` stays the hull, so the packer, arrows and every consumer that reads one box keep working. It gains `stretches?: Array<{ x; width; work }>` (`work` is the stretch's working days, from `ItemMeasure.breaks.stretches[].work`; present only with 2 or more stretches; an item whose breaks all collapse is positioned exactly like a plain item and has none), `captionPlacement?: 'inside' | 'gap' | 'last'` and `pauseTooltips?: string[]`, both present only with `stretches` (decision 35). The first stretch's left edge and the last one's right edge keep the 1 px seam of the hull; a side that faces a gap sits exactly on the date, and every stretch is at least 1 px wide or merged into a neighbour (the floor rules of decision 37). Utilization (`lane-utilization.ts`) walks the stretches. `dateSpan` is the hull.

**Sub-pixel stretches.** The 1 px floor never moves a date a pause is measured from, and painted stretches never overlap or run out of order. A floored stretch grows only on a side that does not face a gap (the item's outer end, where the first grows left and the last grows right). A stretch with a gap on both sides stays centred on its dates and grows by at most half of each adjacent gap, so it never touches a neighbour. When a pause is left under 1 px between two painted stretches (`MIN_DRAWN_GAP_PX`), the two paint as one bar with no connector, as a collapsed break does, and the pause gets no tooltip line; engine C keeps the dates, `stretches` on `ScheduledItem` is unchanged, and an item left with one bar is positioned as a plain item. Wave-crossing marks, arrows, the connector and utilization read these painted bars, so none of them covers paused time (decision 37).

**Caption cluster.** The caption (title, meta line, link icon, status dot, footnotes, inline-date glyphs, label chips) is laid out once, against the first stretch.

1. Inside the first stretch when it fits there, by the existing fit rules ([`rendering.md`](./rendering.md) "Item Bars").
2. Otherwise the spill cluster (`layoutSpillCluster`) goes right of the first stretch, into the first gap, when its widest line ends a gutter (`ITEM_SPILL_GUTTER_PX`, 6 px, the clearance a spilled cluster keeps before the next bar elsewhere) before the second stretch's left edge, so a caption exactly as wide as the gap does not touch the next stretch.
3. Otherwise right of the last stretch, as a normal spill, with the normal `NL.I1000` insight (decision 3).

Everything that sits in a bar (link icon, status dot, an in-bar footnote run, inline-date glyphs, chips that fit inside) is laid out against the first stretch's width, whichever of the three places the caption takes; only the spill column moves (decision 36). The row packer's footprint is the hull, plus the spill past the last stretch in case 3: a cluster in the first gap reserves nothing beyond the hull, so a following item may start at the hull's end on the same row, and `NL.I1000` is raised only for case 3.
**Dependency arrows.** An arrow into the item lands on the first stretch's first day; an arrow out leaves the last stretch's last day. The ports read the stretch's width as they read a bar's. Each stretch is its own router obstacle, so a vertical leg may cross a gap (decision 11).

## 7. Rendering

The fixtures `tests/break-waves.nowline` and `tests/break-anchors.nowline` show the look.

- **Stretches.** Every stretch has the item's height, so bottom edges align. All share the item's fill, border, status tint and, for background work, the hatch (and each stretch's boundary crossing marks, [`waves.md`](./waves.md) §9.3).
- **Corners.** A side facing a gap is square, top and bottom. The item's outer ends keep the theme radius (`min(radius, width / 2, height / 2)`). Three stretches read `{ ]...[ ]...[ }`. A single stretch keeps today's `<rect>`; stretches with square sides draw as `<path>`.
- **Seams.** The outer ends keep the 1 px seam of [`true-width-layout.md`](./true-width-layout.md) §3.1. A gap-facing side has no seam: it sits exactly on the stop or resume date, so the connector spans exactly the pause (decision 4).
- **Connector.** A dotted line along the bottom edge across each gap, from one stretch's edge to the next, in the item border's colour and stroke width (1 px), dash `1 3`. It has its own `data-layer="break-connector"` and is emitted inside the item's group. A pause under 1 px between painted stretches draws no connector: the two stretches paint as one bar (§6, decision 37).
- **Progress strip.** The fill runs through the stretches in order of work: the filled share of the item's total work covers the first stretch, then the next, each by `filledWork / stretchWork` of its own width, so a stretch's painted width never changes how far the fill reaches. `status:done` fills every stretch; an item whose stretches hold no work fills nothing until it is done.
- **Caption and decorations** are painted once, in the place §6 chose. Later stretches are bare. The meta line shows the item's total (size chip or duration), as today.
- **Tooltip.** The item's `<title>` gains one line per drawn gap (a pause merged away by §6 gets none), `Paused 2026-02-02 to 2026-02-23`, so the dates of a pause that depends on a wave or an anchor are readable (decision 12). A pause starts on the first working day the item does not work (the day after the stretch's last worked day, skipping non-working days, so work that stopped on a Friday pauses from the Monday) and ends on the next stretch's first day (decision 43). Layout builds the lines from the locale's `breakPaused` template (`Paused {start} to {end}`, `En pause du {start} au {end}`) and engine C's stretch dates, after any background-item line; the renderer only joins them ([`localization.md`](./localization.md): the renderer has no locale table).
- **Collapsed items** render exactly as a plain item.

## 8. Exporters and tooling

| Surface | Change |
| --- | --- |
| Grammar, AST, JSON | `BreakDeclaration` nodes in `ItemDeclaration.breaks`. Langium initializes every array, so the serializer omits an empty `breaks`, keeping every existing file's JSON byte-identical (decision 5). Additive; `NOWLINE_SCHEMA_VERSION` stays `'1'`. |
| Printer (`packages/core/src/convert/printer.ts`; `packages/cli/src/convert/printer.ts` re-exports it) | `simpleEntity('item', ...)` prints the description, then each break as `break <props>` one level deeper. A break prints its keys in its own order, `after`, `before`, `duration` (the global `KEY_ORDER` would put `duration` first), so a pair reads as the examples here do. `roundtrip.test.ts` keeps text to JSON to text drift-free. |
| Validator | §5. New file `packages/core/src/language/breaks.ts`, pure functions like `waves.ts`, called by the validator and by `resolveIncludes`. `dependency-graph.ts` adds a break's references to the owner's edges (`buildDependencyGraph` reads only `owner.properties` today), so rule 25 and `hasScheduleLoop` see them. |
| Messages | §5. `codes.ts` (type and allowed list), `messages.en.ts`, `messages.fr.ts`. |
| LSP (`packages/lsp`) | Completion: `break` as a child of an item; `after`, `before`, `duration` after `break`; id and wave completion inside break values (`REF_KEY_TO_KINDS` already cover `after` and `before`). The AST walkers in `ast-utils.ts` visit `breaks[].properties` so references and rename find ids used there. Hover on a break states the pair in words from syntax alone (decision 13). Folding covers the break lines. No symbol (it has no id). |
| TextMate and snippets | `break` joins the start-of-line pattern `^\s*(wave|non-working|working|break)(?![\w-])(?=\s)`; `duration`, `after` and `before` are already property keys. Sync with `packages/vscode-extension/scripts/sync-grammar.mjs`. Snippet `break` and `item-break`. |
| MCP | `schema-vocab.ts` gains `breakPropertyKeys: ['after', 'before', 'duration']` and `entityTypes += 'break'`; `reference-cheatsheet.ts` and the man page feed `nowline://reference`. |
| Man pages | `nowline.5` (en and fr): `.Ss break` under ITEM PROPERTIES, a Breaks subsection under VALIDATION, an example. `make lint-man` gates both. |
| XLSX | **Items:** `Start` is the first stretch's start, `End` the last stretch's end, `Duration` the total work, so `End - Start` can exceed `Duration`. The `Wave` column lists the distinct waves the scheduled work is in, `; `-joined (`ScheduledItem.waves`; a wave a break names after all the work is not listed, decision 46). **New last sheet `Breaks`** (after the Containers, Footnotes and Vocabulary sheets #293 added; decision 34), only when a break exists: Item ID, Item title, Order, Pause start, Resume, Pause (working days), After, Before, Duration (as written), Collapsed (yes or no, dates blank when yes). Existing sheet indices are unchanged. `Pause start` is the first working day the item does not work (decision 43), a pause that only delays the item's start has its dates and reads `no`, and the per-break windows come from `ScheduledItem.breakWindows` (decisions 39 and 42). |
| MS Project | MSPDI has no split task in its task list, so an item with a gap becomes one task per stretch at the item's outline level, named `{title} (part k of N)`, each with its stretch's duration. Part k+1 gets an FS link to part k with `LinkLag` equal to the pause. Predecessor links to the item's id attach to the last part, and the item's own predecessors to the first. A stretch that crosses a wave boundary is cut at the start of each wave it enters, with no lag, so every wave opens on its engine C date (decision 41). A pause over the item's start becomes a Start No Earlier Than constraint on the first part (decision 42). The lag is fixed, so a pause that followed a wave or an anchor no longer follows it in MS Project: counted in the drop summary as `break-fixed (n)`, absent when zero (one per pause, decision 40). Every part carries the owner, `link:` and `description`; a gapless item that crosses a wave boundary is split at the wave (decision 41). |
| Mermaid | A Gantt task cannot have a gap, so an item with a gap becomes one task per stretch, ids `{id}-1` to `{id}-N` (when one of those collides with an explicit id, a wave id or another part, the item's parts take `{id}-part1` to `{id}-partN` instead, decision 49), titled `{title} (k/N)`. The item's id resolves to the last part for `after` tokens and lane chaining. The first part starts as the item would, or on its engine C date after a pause over the item's start (decision 42). Later parts start on their engine C date (`YYYY-MM-DD`) and last their stretch's days. Counted in the `%%` drop summary as `break-fixed (n)`, one per pause (decision 40). Each part carries the status; owner, labels, description and `before:` are dropped once per item. |
| HTML, PDF, PNG | Inherit the SVG. |
| Layout insights | No new code for a collapsed break (§4.2). A spill that falls back to the right of the last stretch raises the existing `NL.I1000`. |
| Fixtures | `tests/break-pairs.nowline` (every valid pair and every error pair as comments), `tests/break-collapse.nowline` (each collapse case), `tests/break-waves.nowline` and `tests/break-anchors.nowline` (the two mock sources, now parseable), `tests/break-stress.nowline` (many stretches, stretches under 3 px, wrapped titles, label chips, capacity, `non-working:show`, spill fallbacks, background hatch). Each stresses one axis, as `tests/README.md` asks. |
| Example | `examples/breaks.nowline`: a user-grounded roadmap in the shape of Example 1 (a release plan whose search, wallet and observability work pause across waves). `make build` renders it. |
| Snapshots | No existing snapshot moves. Two new ones are added deliberately: `breaks` (light) and `break-stress`, in `snapshot.helpers.ts` `SAMPLES`. |
| Docs | `dsl.md`: Design Rule 1, Keywords table, an "Item breaks" section, Item Properties (`wave` row: "one wave per stretch"), Validation rules BK1 to BK9, Dependencies (a break's `before:` is hard). `waves.md` §1, §3.1, §4.3, §5.1 (members are pieces). `rendering.md`: Item Bars, Dependency Arrows, XLSX and MS Project sections. `true-width-layout.md` §3.5 exception. `README.md` Entities table, `packages/core/README.md` (`ScheduledItem.stretches`). Changelog fragment `.changelog/item-break.txt`, `release-note:added`. |

## 9. Worked examples

Dates assume `start:2026-01-05 scale:1w calendar:full`.

### Example 1: across waves

```nowline
// 2w in Foundations, nothing in Build, 2w in Launch, 2w in Harden.
item search "Search rebuild" duration:6w wave:foundations status:in-progress
  break after:2w before:launch
  break after:2w before:harden
```

Search draws as three stretches on one row in the Web lane: Jan 5 to Jan 19 (Foundations), Mar 23 to Apr 6 (Launch) and Apr 20 to May 4 (Harden), joined by dotted lines along the bottom. Each `before:` names a later wave, so the work after it belongs to that wave and holds it open: the first stretch is a member of Foundations, the second of Launch, the third of Harden. Launch closes on Apr 20 because App store release runs until then, so the second pause ends there. The title wraps inside the first stretch and the later stretches are bare. See [`tests/break-waves.nowline`](../tests/break-waves.nowline).

### Example 2: collapsed

```nowline
// Foundations closes when the first 5w end, so this is one plain 9w bar.
item wallet "Wallet integration" duration:9w wave:foundations status:in-progress
  break after:5w before:build
```

The first 5w are the last work in Foundations, so Foundations closes on Feb 9 and Build opens the same day. The pause would run from Feb 9 to Feb 9, so it opens no gap and draws nothing: Wallet is one plain 9w bar, Jan 5 to Mar 9, with normal rounded corners. It still crosses the Foundations/Build boundary, because the last 4w belong to Build. Without the break, Wallet would hold Foundations open until Mar 9.

### Example 3: anchors

```nowline
// Stop after 2w, resume on `legal`; stop after 2 more weeks, resume on `freeze`.
item warehouse "Warehouse migration" duration:5w status:in-progress owner:data
  break after:2w before:legal
  break after:2w before:freeze
```

With `anchor legal date:2026-02-23` and `anchor freeze date:2026-04-13`, Warehouse is three stretches: Jan 5 to Jan 19 (2w), Feb 23 to Mar 9 (2w) and Apr 13 to Apr 20 (the last 1w). It is unwaved, so nothing holds it. Each `after:2w` counts from the previous resume, not from the start, so moving `legal` moves the second stretch and the third still follows by its own 2w. The item ends Apr 20, and Dashboards, the next child in the lane, starts then. See [`tests/break-anchors.nowline`](../tests/break-anchors.nowline).

### Example 4: a background item resumed by a wave

```nowline
item obs "Observability rollout" duration:6w status:in-progress
  break after:3w before:launch
```

Observability has no wave, so `before:launch` only times the resume. It draws as two hatched stretches (Jan 5 to Jan 26, and Mar 23 to Apr 13), stays background on both sides and extends no wave. Its caption spills into the gap right of the first stretch, where it fits, and the dotted line runs under it.

### Example 5: other pairs

```nowline
// A fixed-length pause: 2w of work, 3w off, then the rest.
item migrate "Data migration" duration:4w
  break after:2w duration:3w

// A pause that starts on a date: work to Feb 2 (4w), pause 3w, the last 2w follow.
item vendor "Vendor onboarding" duration:6w
  break after:2026-02-02 duration:3w

// A size-based item with a percent offset: 4w of effort, half done, 1w off.
item reports "Reporting" size:l
  break after:50% duration:1w

// Resume on a date, having paused 2w, so the pause starts 2w before it.
item audit "Audit prep" duration:4w
  break duration:2w before:2026-01-26
```

`migrate` is Jan 5 to Jan 19, then Feb 9 to Feb 23. `vendor` is Jan 5 to Feb 2, then Feb 23 to Mar 9. `reports`, with `size l effort:4w`, is 2w, a 1w gap, then 2w; with `capacity:2` the bar time is 2w, so `after:50%` is 1w. `audit` resumes on Jan 26, so its pause is Jan 12 to Jan 26: Jan 5 to Jan 12, then Jan 26 to Feb 16. Each item here starts on Jan 5 in a lane of its own, and a date needs `start:` (rule 27).

### Example 6 (invalid)

```nowline
item a duration:4w wave:launch
  break after:2w before:build        // NL.E1204 not-later: Build is before Launch
  break after:launch duration:1w     // NL.E1204 after-wave: use an offset
  break after:1w before:1w           // NL.E1202 two-splits
  break after:1w duration:1w before:2w  // NL.E1200 too-many
  break size:2w duration:1w          // NL.E1201 size (warning) and NL.E1200 too-few: duration: is all that is left
  break after:1w before:next-ship    // NL.E1205 floating-milestone (milestone next-ship has no date)
  break after:ops duration:1w        // fine: stops when the ops lane's last work ends
```

## 10. Alternatives considered

**`continues:<id>` linking two separate items.** Each half stays an item and the second says `continues:first`.

- It allowed other work of the same lane between the halves.
- It needed the first exception to "rows never move up" ([`true-width-layout.md`](./true-width-layout.md) §3.2): the second half starts later than the work between them but belongs on the first half's row.
- It needed a fallback connector when the halves could not share a row.
- It needed two ids and a duplicated title, which is the problem being solved.

A nested `break` gives up "other work of the same lane runs inside the gap" (the deliberate limit of §4.3) and keeps one item, one id, one title and one footprint. Also out of scope: resource levelling, per-stretch status, owner, label or style, and the two limits of §3.4.

**`breaks:[...]` as a property.** It cannot hold two keys per record, has no place for a pair's error messages and puts schedule logic in a value.

## 11. Test strategy

| Piece | A test that fails without it |
| --- | --- |
| Grammar, keyword edits | `break-identifier.test.ts`: `item break`, `after:break`, `labels:[break]` parse; the parser self-analysis (`skipValidations: false`) throws no definition error. |
| JSON, printer | `roundtrip.test.ts` with a break source; a JSON test that a file with no break serializes byte-identically. |
| Rules BK2 to BK8 | `breaks.test.ts`: one case per code and variant, the cascade rules, and the loops through a break (self, `after:<enclosing>`, a lane-order loop through `before:`), each reported as the existing circular-dependency error and never as `NL.E1205`; a floating-milestone reference is `NL.E1205`, a swimlane id and a forward reference are no diagnostic, and `before:<own swimlane>` is `NL.E1205 enclosing`. |
| Messages | `messages-coverage.test.ts` fails on a missing fr key; `break-messages.test.ts` formats each variant. |
| Resolver | `break-windows.test.ts`: every valid pair, `before:<offset>` clamping, the previous-resume clamp, each collapse case, a window over the start, a wave floor. |
| Wave membership | `schedule-breaks-waves.test.ts`: Examples 1 and 2 (the wallet bar crosses the boundary; Foundations closes on its first stretch). |
| Forward references | `schedule-breaks-forward.test.ts` (beside `forward-refs.test.ts`): a break's `after:` and `before:` naming work in a later swimlane or a later parallel track give the same stretches as the lanes swapped, engine A equals C, and a scope with a loop through a break's reference walks once and collapses the break. |
| Engine agreement | `date-truth.test.ts` extended to every stretch, and the generated roadmaps (`generated-roadmaps.ts`) gain breaks; the divergence register stays empty. |
| Barrier | `wave-barrier` property test that the theorem holds per piece; the unsatisfiable case ends in `NL.W1002`. |
| Packer | `no-overlap.test.ts`: no item lands on another item's stretch or inside a gap of the same row; `item-bumps-up` shapes unchanged. |
| Renderer | The two new snapshots; a corner-radius unit test (square gap sides); a collapse test that a collapsed item's SVG equals the plain item's. |
| Utilization, arrows | `lane-utilization.test.ts` reads zero load in a gap; `arrow-ports.test.ts` checks the first and last stretch ports. |
| Exporters | `export-xlsx` (Breaks sheet, Start and End), `export-msproj` (parts, lag, drop count), `export-mermaid` (parts, ids, drop count). |
| Byte stability | Every existing snapshot and determinism golden unchanged. |

## 12. Migration plan

No release is cut between m1 and m4: until m3 lands, a `break` validates but the item draws as a plain bar spanning its schedule.

### m1 - Grammar, AST, validation, printer, editor support

Each step leaves `make pre-commit` green; the feature is validated but not yet scheduled.

#### s1 - Grammar and AST [exec]

`BreakDeclaration`, the `'break'` edits to `EntityName` and the three value rules, `breaks` on `ItemDeclaration`, the omit-empty rule in the JSON serializer, and the self-analysis and identifier tests.

#### s2 - Printer and round-trip [exec]

Print breaks, add a round-trip test source under `packages/cli/test/` (not under `examples/`, which render).

#### s3 - Validator and messages [deep]

`breaks.ts`, BK2 to BK7 (BK7 is the floating-milestone and `before:<enclosing>` check), the break edges in `dependency-graph.ts` (BK8: `findCycles` and `hasScheduleLoop`), the codes, the en and fr messages, `NL.E0411`'s text.

#### s4 - LSP, TextMate, snippets, MCP vocabulary [exec]

Completion, AST walkers, hover text, grammar sync, snippets, `schema-vocab.ts`.

### m2 - Scheduling

#### s1 - The resolver [deep]

`break-windows.ts` and its unit tests (§4.1, §4.2) over the axis interface.

#### s2 - Wave plan and order rules [deep]

`pieceWaves` in `waves-plan.ts`, per-piece `WavePass`, the last-stretch wave in WV10 and WV11, the `WavePlan.memberWave` callers.

#### s3 - Engine C and engine A [deep]

Both engines in one step, because the agreement test would fail with one. `ScheduledItem.stretches`, wave starts seeded into `itemStart` and starts in the look-ahead map, the pixel instance, `workBetweenX`, per-piece floors and accumulation. Interim drawing: the item is one bar from the first start to the last end, which the date-truth test accepts.

### m3 - Layout, renderer, fixtures

#### s1 - Positioned model, measure and caption cluster [deep]

`stretches` on `PositionedItem`, the footprint in `measureItem`, the three-way caption placement.

#### s2 - Renderer [exec]

Per-corner paths, the connector and its layer, the progress fill, the tooltip, the hatch per stretch.

#### s3 - Utilization and arrows [exec]

Stretch loads, ports, router obstacles.

#### s4 - Fixtures, example, snapshots [exec]

The five `tests/break-*.nowline` files, `examples/breaks.nowline`, the two new snapshots, generated-roadmap and invariant test extensions, `true-width-layout.md` §3.5.

### m4 - Exporters, docs, changelog

#### s1 - Mermaid and MS Project [exec]

Parts, ids, lag, drop counts.

#### s2 - XLSX [exec]

The `Breaks` sheet, `Start`, `End`, `Wave`.

#### s3 - Docs and changelog [fast]

`dsl.md`, `waves.md`, `rendering.md`, README, man pages (en, fr), MCP cheatsheet, `.changelog/item-break.txt`.

## 13. Decisions taken while writing

The settled design left these open. Each is grounded in the code or specs named and open to the maintainer's call.

1. **`break` as a reserved word.** Applied the `wave` precedent (`EntityName` and the value rules), so an id named `break` keeps parsing; the brief expected it to stop. A line `break ...` under an item is the only new meaning.
2. **Grammar shape.** `description` first, then breaks (`description` stays single-valued, so the JSON field is unchanged). A `description` after a break is a parse error.
3. **Caption fallback.** When the spill cluster does not fit in the first gap, it goes right of the last stretch, with the normal `NL.I1000`.
4. **No seam on gap-facing sides.** The stretch edge sits on the stop and resume dates, so the connector spans the pause exactly; outer ends keep the 1 px seam.
5. **JSON.** `breaks` is omitted when empty, so existing files' JSON is byte-identical.
6. **Piece versus stretch.** The scheduler tracks pieces (per wave) and draws stretches (merged touching pieces), so a collapsed break that moves membership is representable.
7. **Inherited waves.** A break may not name a wave when the item's wave comes from an enclosing `group` or `parallel` (`NL.E1204 container-wave`), keeping `NL.E1102`'s no-opt-out rule. It can be lifted later.
8. **References on a break** follow the item's rules on `main` (#290): later-declared work is honoured and a loop is the existing circular-dependency error. A reference to a floating milestone, which an item still ignores, is an error (`NL.E1205 floating-milestone`), not WV12's warning, and runs in every roadmap, because an ignored term leaves the pair underdetermined. `before:<enclosing group or parallel>` is the one other ignored term, `NL.E1205 enclosing`. (Written against `dbe9b87` as "a forward reference is `NL.E1205 forward`", before #290 honoured them.)
9. **Static order check ignores break references.** An unsatisfiable combination ends in `NL.W1002`. Following them statically needs to know whether work remains after the break, which depends on durations and dates. (Still true on `main`: WV10 follows an item's forward `after:` since #290, but not a break's references.)
10. **Value limits.** Zero offsets and pauses are errors; a percent is in `(0%, 100%]`; `before:<offset>` larger than the work left stops immediately (it delays the stretch, and at the item's start delays the start).
11. **Router.** Each stretch is its own obstacle, so an arrow's vertical leg may cross a gap.
12. **Tooltip.** One `Paused A to B` line per gap.
13. **LSP hover** on a break reads the pair in words from syntax; it does not need the schedule.
14. **Wave lists.** In a `before:` list that names several waves, the earliest declared is the named wave. A date earlier than that wave's start is allowed and has no effect, because the wave holds the resume.
15. **Counts.** An item counts once in a wave's member count however many pieces it has there; the XLSX `Wave` column lists the distinct waves the scheduled work is in (decision 46).
16. **Code range.** `NL.E1200` to `NL.E1299`, with no new warning or insight; `NL.W1002` and `NL.I1000` are reused.
17. **Codes in exporters.** Mermaid and MS Project report a split item as `break-fixed (n)`, and both fix later parts to engine C dates or a lag, since neither format can follow a wave or an anchor.
18. **Printer path.** The printer is `packages/core/src/convert/printer.ts`; the `packages/cli/src/convert/printer.ts` that `AGENTS.md` links re-exports it.
19. **No `dsl.md` edits now.** Nothing in `dsl.md` misleads a reader today; the real edits land with the implementation (§8, Docs).
20. **Reconciliation with `main` (`7acbce9`, #290).** Written against `dbe9b87`; five commits later:
    - The `NL.E1205 forward` variant for a later item is gone: later-declared work is honoured as on an item, and a loop is the existing error (§3.3, §4.1, §4.5, §5, decision 8).
    - `self` and `container` are dropped as variants: rule 25 reports a self reference and `after:<enclosing>` as loops once a break's references are edges of the item. `before:<enclosing>` is not a loop, so it stays as `NL.E1205 enclosing`; the floating-milestone variant is renamed from `forward` to say what it is.
    - A break's `before:` is hard, so both of its keys are `after:`-class edges in `dependency-graph.ts` and in `hasScheduleLoop`; a `before:` loop that stays an overrun on an item is an error on a break (§4.1, §4.5, BK8).
    - #290's settle assumes ends only grow; a break can shorten an item as its `before:` target moves, so termination is argued from the loop check instead (§4.1, Convergence).
    - §6: `scope.itemStart` already exists on `main`; what is new is seeding wave starts into it and carrying starts in the look-ahead map. §4.4: a pass stays a function of `S` and `E` because forward references settle inside the pass.
    - Checked and still correct: the code range `NL.E1200` to `NL.E1299` (free), `wave-barrier.ts` (`WavePass.floor`, `apply`, `accumulate`), `waves-plan.ts` (`memberWave`), `wave-layout.ts` (`waveFloorX`, `accumulateWaveMember`), `item-measure.ts` (`measureItem`, `layoutSpillCluster`), the `'wave'` precedent in `nowline.langium`, the printer path, `NL.E0302`, `NL.E0410` to `NL.E0413`, and the `true-width-layout.md` §3.5 sentence. The other four commits only add `color` (a fourth bare-word precedent and the 25th keyword, so break is the 26th), footnote runs, `icon:` resolution and a `labels:` warning, none of which the design cites. `heldBy_k` in §4.4 is `heldBy` in `types.ts`.
21. **BK2 and BK3 interplay, and a repeated key.** `break size:2w duration:1w` has one of the three pause keys. This decision first skipped `too-few` beside `NL.E1201` because the stray key is often the missing one in disguise. `NL.E1201` is now a warning that ignores the key (dsl.md § Diagnostic severity), so the break really is left with one pause key and `too-few` is reported too (`too-many` still applies). A repeated pause key (`after:1w after:2w`) is not covered by "exactly two", so it gets its own `NL.E1200 repeated` variant, one per extra key, in place of the count.
22. **A list with an offset has no shape.** `after:[2w, x]` is BK5 `list` only: the offset is not read as an unresolved id (`NL.E0302`), and BK4 and BK6 skip the break until it is fixed, since whether the key is an offset or a reference is unknown.
23. **Included files.** `resolveIncludes` runs BK2 to BK7 on every participating child (the walk `runResolverWaveChecks` uses, children that failed include rule 12 skipped), reporting at the child's path through `include-breaks.ts`. A break's unresolved references reach the child through `unresolvedReferences`. BK8 is not run on children: no loop check runs over an included file today, a break or not.
24. **Where the rules look.** `BreakDeclaration` is not a declaration in `ast-walk.ts` (it has no id), so the shared walkers (`visitProperties`, `declarations`) do not visit it. `checkPropertyValues` skips every key a break may not take, so BK3 is the only diagnostic for it, and `NL.W0700`, `NL.E0804` and the like never run on a break. `unresolvedReferences`, `checkInlineDatePins` and `buildDependencyGraph` visit `item.breaks` themselves.
25. **BK6 reads.** An item whose own `wave:` failed `NL.E1101` is background for BK6. `after-wave` names the wave current at that break (the item's, then each earlier valid break's). A break that errs under BK6 leaves the current wave alone.
26. **A clamped stop keeps the pause length.** The §4.1 pseudocode computed `resume = stop + d` before clamping the stop to the previous resume, which makes acceptance case 15 (`after:(end 40) duration:10` after a resume at 50) collapse instead of extending the gap by 10. The resume of a `duration:`-with-a-stop break is now computed from the clamped stop (`resume = max(stop, t) + d`); a `duration:` + `before:<ref>` break still resumes at the reference. The pseudocode and the `timing` table say so.
27. **`pieceWaves` is static, resolver pieces map onto it by break.** `pieceWaves(item)` has one entry per break plus one: the item's wave, then the wave current after each break (an errored break, one on an inherited wave, and one that names no later wave leave it alone; an unwaved item is background throughout). The resolver emits a piece only for work that exists, so a collapsed break contributes no piece of its own and its neighbours' pieces keep the entries the plan gives them. Engines read the resolver's own `wave` per piece (the caller marks a break `moveTo` by the same rule); the plan's list serves the static rules and exporters. An errored break is one with a BK2 to BK5 error finding (not the `NL.E1201` warning, decision 53), a failed pair rule, an after-wave or not-later or container-wave finding, or a BK7 error finding on a reference the plan's lookup resolves (`resolvedContentLookup`: anchors, milestones, waves, and the content's swimlanes, groups, parallels and items, so `enclosing` is seen; decision 32). BK6 now treats a break whose `after:` names a wave as errored for the wave walk (decision 25), where it previously could still advance the current wave.
28. **First and last piece in the order rules.** WV11 compares an item's own `before:` cap with the wave it ends in (last piece), and a `before:<item>` target's start wave (first piece). WV10 keeps the first piece for where an item starts, and uses the last piece for where it ends: the lower bound `E(item)`, `ownConstant`, `ownWaveOrigin`, `laterBefore` and the `sequence` message's `refWave`. `memberWave` stays the first piece for the XLSX, MS Project and Mermaid wave columns until m4 lists every piece.
29. **A reference a walk cannot place collapses the break.** §4.1 said a break "that reads nothing" in a looped scope resolves as collapsed. Implemented as one rule for both engines: a break one of whose references (after `breakStatus` found no error) has no position collapses on that walk. A position is a placed entity, a constant (anchor, dated milestone, date, wave edge) or the previous walk's value for work not walked yet (engine C `ahead`, engine A `aheadSpans`). Without one it has none: the first walk of a settling scope (the next walk reads the look-ahead), a scope with a loop, a walk past the settle cap, and an id that does not resolve (`NL.E0302`). An item's own `after:` reads 0 or is ignored in those cases; reading 0 on a break would be wrong in one pair (`after:<ref>` + `duration:`, where a clamped stop at the item's start plus the pause would delay the start instead of collapsing), so the whole break collapses. A list with one unplaced element collapses the break too. Both engines apply it through `resolveBreakInputs`, so they agree.
30. **Axes.** Amounts (offsets, pauses, work) are working days in both engines; positions are a working-day index in engine C and px in engine A. Engine A's `workBetween` is `(to - from) / pixelsPerDay`, and under `non-working:show` the difference of `scale.indexAtX`; its `advance` is `scale.advanceX`, with a backward step for `duration:` + `before:<ref>`. The resolver's tolerance is `WAVE_EDGE_TOLERANCE_PX`, as the barrier solver's, so a resume that lands within it of the stop (the wallet case) opens no gap on the pixel axis either. A gap opens only when the resume is later than `advance(stop, 0)`, where work at the stop next runs: the stop itself, except under `show`, where a stop at Friday's end runs on at Monday's start. So a pause that holds no working day (work stops at Friday's end and resumes on Monday) collapses on the pixel axis under `show` as it does on engine C's working-day axis, and draws one bar. Under `show` a stretch start that lands in a non-working day snaps to the next working day (`scale.startX`), as a lane start does. There is no separate `workBetweenX` function; it is the `workBetween` member of `breakAxisX`.
31. **`ScheduledStretch.wave` is the wave id.** It names the wave of the stretch's first piece (a collapsed break that moves membership leaves two pieces in one stretch, so the first is the stretch's wave); omitted for background work and without waves. `BreakStretch` (the resolver's) carries the 1-based index.
32. **Errored breaks in layout.** `breakStatus` (`breaks.ts`, exported from `@nowline/core`) combines `erroredBreaks` with the BK6 findings of the wave walk and the per-piece waves, memoized per wave plan and item by layout (`breakStatusOf`; the same AST scheduled with and without its plan must not share an answer, decision 44). Its reference lookup is core's `resolvedContentLookup` (the plan's lookup, decision 27, plus the layout plan's waves): anchors, milestones, waves, and the scope's own swimlanes, groups, parallels and items, the declarations the validator's per-file lookup resolves for BK7. So `NL.E1205 enclosing` (`before:<enclosing group or parallel>`) is seen on the layout and schedule path and the break is errored, collapsed in engine C and engine A alike, from the first pass. The earlier lookup resolved anchors, milestones and waves only, a known gap that left the break to collapse on its own once the look-ahead settled. The scope is one `ResolvedContent`: an item in an isolated region resolves that region's declarations, not the host's (the wave plan picks the region's lookup for a region item). `break-enclosing.test.ts` pins it; the A/C agreement cases in `break-roadmaps.ts` keep the divergence register empty. A break that moves membership is the one whose static piece wave differs from the previous piece's.
33. **Wave starts in `itemStart`; look-ahead carries starts.** Engine C seeds `S_k` into the start map beside `E_k` in the end map. The look-ahead is the previous walk's whole `ScopeRun` (ends and starts), compared for settling on both. The seeded wave ids are kept out of `spansByContent` (they are edges, not named work), so engine A's `aheadSpans` is unchanged for every roadmap without a break.
34. **Reconciliation with `main` (`0c7d24d`, #291 and #293).** Checked against the m3 work. #291 gives groups and parallels a `before:` cap (`group-node.ts`, `parallel-node.ts`, `NL.I1003`): it touches no item bar, no arrow and no citation of §6 or §7, and a break's `before:` stays hard and separate from a container's cap. #293 adds XLSX columns and sheets (Containers, Footnotes, Vocabulary after Waves) and MS Project fields: the only citation it moves is the XLSX sheet order, so the `Breaks` sheet goes last, after Vocabulary (§8). Nothing in §6 or §7 changes.
35. **Two more positioned fields.** `PositionedItem` also carries `captionPlacement` (`inside`, `gap` or `last`, present only with `stretches`) and `pauseTooltips` (one localized line per gap): the renderer needs the first to anchor the spill column and layout insights need it to raise `NL.I1000` only for `last`, and the renderer has no locale table. `ItemMeasure` carries `stretches`, `captionPlacement`, `spillBarRightX` (where the spill column hangs from) and `captionBarWidth` (the first stretch's width, or the box's).
36. **The caption anchor.** All in-bar decorations, the in-bar footnote run, the inline-date glyphs and the inside chips are laid out against the first stretch (a stretch narrower than a decoration spills it, as a narrow bar does), and the caption fit reads that width. The three places are decided in `measureItem` so the row track and `sequenceItem` agree: with nothing spilling the placement is `inside`; else the spill cluster (icon, caption, footnotes, dot, and the widest packed chip row) is tried at the first stretch's right edge and is `gap` when it ends a gutter (6 px) before the second stretch's left edge; else `last`, laid out and capped at the chart's end as a normal spill past the last stretch. `NL.I1002`'s "bar too narrow" reads the first stretch's width.  The gutter is `ITEM_SPILL_GUTTER_PX`, shared with the row packer's spill reservation (decision 45).
37. **Stretch geometry and drawing.** Stretch bars are `x` and `width` in px: the first starts at the hull's `box.x` (seam in), the last ends at the hull's right edge (seam in), a gap-facing side is exactly the engine A date, and each is at least 1 px wide or merged into its neighbour. The floor never widens a stretch on a gap-facing side: the first grows left and the last grows right (the item's outer ends), a stretch with a gap on both sides grows centred by at most half of each adjacent gap, and a pause under 1 px between painted stretches paints the two as one bar with no connector (`planStretches` in `item-node.ts`), so painted stretches never overlap, and a gap-facing edge sits exactly on the stop or resume date whenever the gap is drawn and its stretch needs no floor. Every stretch draws as a `<path>` (each has a gap-facing side), the hatch of background work as a matching inset `<path>`. The connector is a `<line data-layer="break-connector">` at `box.y + box.height`, `stroke` the item's `fg` (the border colour, tinted by status), width 1, dash `1 3` even when the border style is dashed or dotted. The progress fill is allocated by work, not by pixels: a stretch that spans shaded non-working days under `non-working:show`, or sits at the 1 px minimum, is wider than its work, so the renderer fills each stretch by `filledWork / stretchWork` of its own width, in order (a plain bar's fill stays a share of its width). The tooltip's pause runs from the first working day the stretch does not work to the next stretch's start (decision 43).
38. **Consumers of `PositionedItem.box` (m3.s3).** `box` stays the hull and most readers keep it; these read a stretch:
    - Lane utilization: one load contributor per stretch, so a pause reads zero load from the item (`lane-utilization.ts`).
    - Dependency arrows: `itemArrowEnd(item, bandwidth, role)`; an arrow into the item is its first stretch (dates `dateSpan.startX` to the stretch's right edge, painted box and head width the stretch's), an arrow out of it is its last (the stretch's left edge to `dateSpan.endX`). A same-row successor that starts where the last stretch ends draws no arrow; one that waits gets the dotted leg from the last stretch's end. Anchor stubs land on the first stretch.
    - Router obstacles: one block and one pair of edges per stretch, plus a spill block right of the first stretch (caption `gap`) or of the last (`last`), so a vertical leg may cross a gap and a horizontal one never crosses a caption.
    - Wave crossing marks: per stretch, never across a gap.
    - The `before:` overflow tail: starts at the later of the cap and the last stretch's left edge, so it never crosses a gap.
    - Milestone slack lines and the same-row dotted leg: leave the last stretch's end at the row midline when the caption sits in a gap (nothing right of the last stretch to run under), at the progress strip's centre when it spilled past the last stretch, as for a plain bar.
    Hull is right for: the row packer, the content extent and date window (`maxLeafItemRightX`), include regions, `entityLeftEdges` and `entityRightEdges` (first start, last end), the now-line and now-pill (chart-wide), footnote indicators and inline-date glyphs (laid out against the first stretch, decision 36), wave hatch (per stretch in the renderer, decision 37).
39. **`ScheduledItem.breakWindows`.** The XLSX `Breaks` sheet needs each break's pause, which `stretches` alone cannot give (which break opened which gap, and which collapsed, is not recoverable from the stretches). `resolveBreaks` returns `windows` (one entry per break: where work stopped, resumed, and the start of the piece before), and engine C copies them to `ScheduledItem.breakWindows` (`start` the first working day not worked (decision 43), `end` the resume day, `days` the pause in working days; `undefined` for a break that collapses), present whenever some break opens a window, with or without `stretches` (revised by decision 42). It is a pure addition: no date, stretch or drawing changes. An item whose breaks all collapse has none, so all its breaks are `yes`. The Items `Start`, `End` and `Duration` needed no change: they already read the first start, last end and total work.
40. **What each part carries; `break-fixed` counts pauses.** Mermaid: every part carries the status; owner, labels, remaining, description and `before:` are dropped once per item (as for an item). MS Project: every part carries the owner (an assignment), `link:` (`<Hyperlink>`) and `description` (`<Notes>`), so each part opened alone reads as the item; a disallowed link counts once per item. `break-fixed (n)` counts pauses (stretches minus one, summed over items, plus each pause over an item's start, decision 42), since each is what becomes fixed.
41. **MS Project cuts a stretch at the wave it crosses.** Example 2 (a collapsed break that moves membership) leaves one stretch through two waves; one task would make the earlier wave's end task wait for the whole stretch, so every later wave opens late, against §8's requirement that dates equal engine C's. MS Project writes each stretch as one task per wave it enters, cut at the wave's start, with no lag, and each part is a member of its wave. The cut applies to every stretch, gapless or not: an item with a collapsed wave-moving break and a real gap (`duration:9w wave:one`, `break after:5w before:two` collapsing, `break after:2w before:three` opening) has a first stretch that runs through One into Two, and is cut there too. Lag stays only between real gaps, and only the pauses count as `break-fixed`. Mermaid needs nothing: its wave milestones carry engine C's dates.
42. **A pause over the item's start is carried to the first part.** A window that covers the item's start delays the start and opens no gap, so there is no part to carry the delay. The resolver records it as a window (`overStart`) and the scheduler lists it in `breakWindows`, whether or not the item has stretches. Mermaid then writes the first task on engine C's date (`YYYY-MM-DD`) instead of `after <predecessor>`, and MS Project puts a Start No Earlier Than constraint (`ConstraintType` 4, `ConstraintDate`) on the first part, since a lane-first item has no link to carry a lag. Each such pause counts as `break-fixed`, as a gap's pause does. The XLSX `Breaks` sheet shows its dates and `Collapsed: no`. `tests/break-collapse.nowline` is no longer a known loss of `lane-links.test.ts`.
43. **A pause starts on the first working day not worked.** The previous stretch's exclusive end is the Saturday after a Friday on a weekday calendar, so a tooltip `Paused 2026-01-17 to 2026-02-23` for work that stopped on Friday 2026-01-16 named a day off. The pause starts on the working-day position of the stop (`pointAt(stop)` in the scheduler), so `Paused 2026-01-19 to 2026-02-23`, in the tooltip and in `breakWindows[].start` (the XLSX `Pause start`). On a full calendar the date is unchanged. The tooltip reads it from the stretch's end through the calendar, since two adjoining windows are one gap.
44. **The break status is memoized per wave plan.** `breakStatusOf` keyed its cache on the item alone, so the same AST scheduled with waves and then with `options.plan: null` (or the other way round) read the first call's pieces. It is keyed on the plan as well, and `BreakInputArgs.waveStart` may return undefined (no wave solution), in which case a break moves no wave, so no caller dereferences a wave that is not there.
45. **Caption gutter in the first gap.** The gap placement required only `clusterRight <= stretches[1].x`, so a caption exactly as wide as the gap touched the next stretch. It now keeps `ITEM_SPILL_GUTTER_PX` (6 px), the gutter the row packer adds to a spilled cluster before the next bar, else falls back to `last`. The two new snapshots did not move for it.
46. **`ScheduledItem.waves`.** The Items `Wave` column read the static `WavePlan.pieceWaves`, so `item x duration:4w wave:foundations` with `break after:10w before:launch` (which never opens) listed `foundations; launch`. The scheduler records the waves of the pieces it emitted (`waves`, only for an item with breaks in a roadmap with waves, empty for background work), and the column lists those.
47. **One offset rule.** Layout's `break-inputs.ts` and the LSP hover each kept a copy of the offset regex (hover accepted any letter suffix, such as `2h`, which the validator reads as a reference). Both use core's `isBreakOffset` (exported from `@nowline/core/internal`).
48. **Declined: a part that resumes mid-day.** A part that resumes part-way through a day is exported on a whole date by Mermaid, because Mermaid dates have day granularity. Left as it is.
49. **Part ids never take an explicit id.** Mermaid has one id space, so `item plan` split by a gap (`plan-1`, `plan-2`) beside an explicit `item plan-1` wrote two tasks with the id `plan-1`, and `after:plan-1` followed the wrong one. Explicit ids stay as written, since the user's `after:` tokens and other tools rely on them; the generated part ids move. The exporter first collects every explicit id and wave id, then gives each split item the first base of `{id}-`, `{id}-part`, `{id}-part_`, ... whose N parts collide with nothing taken or already allocated (one base for all of an item's parts), in emission order. A file with no collision keeps `{id}-k` byte for byte. `after:` on the item and the lane chain read the allocated last part. MS Project has no such collision: its parts are named `{title} (part k of N)` and identified by sequential UIDs, never by the item's id.
50. **A `duration:` that is not one valid literal errors the break.** `break duration:wat before:launch` got `NL.E0400` from the generic property check, but the status path (`erroredBreaks`, `breakStatus`) counted only the break rules' findings, so the break was not errored and the resolver read the duration as 0: a waved item still moved into Launch with no pause. A list (`break after:1w duration:[1w, 2w]`) got no diagnostic at all, since the generic check reads only a scalar `prop.value`, and the break was silently ignored. Now a malformed or list-valued `duration:` makes the break's pair unknown (`pairKnown` false: BK4 and BK6 skip it, and the break is errored, so it collapses in both engines and moves no wave), and a list is BK5 variant `duration-list` of `NL.E1203`, reported on the list. A malformed scalar adds no diagnostic beyond `NL.E0400`. `NL.E1203` is used rather than a new code because the generic duration check has no list-valued code to match (`item duration:[1w, 2w]` is not diagnosed there), and BK5 already owns this break's value limits, including the `list` variant for offsets.
51. **A swimlane id in a break is an error.** *Superseded by decision 52.* BK7's lookup (`fileRefLookup` in the validator, `resolvedContentLookup` for includes and layout) resolves a swimlane id, so `break after:<swimlane> duration:1w` validated, and the scheduler, which places no reference to a lane, collapsed the break with no diagnostic. The dependency graph's break loop, unlike its item loop, added an edge to the lane, so `item x` with `break after:t` beside `swimlane t after:x` reported `Circular dependency detected: x → t → x` for a reference nothing schedules. Now `checkReferences` reports `NL.E1205 swimlane` on any `after:` or `before:` element that resolves to a `SwimlaneDeclaration` (an ignored term would leave the break with one of its two values, as with `floating-milestone`); it is checked before `enclosing`, so `before:<the item's own lane>` is a swimlane error, not an enclosing one. The finding also errors the break on the status path (`erroredBreaks`, `breakStatusOf`), so it collapses in both engines from the first pass, and `buildDependencyGraph` skips a swimlane target in the break loop, as it does for an item's reference. The lookups still resolve lanes: that is what lets BK7 name them, and an id that resolved to nothing would be `NL.E0302` instead. **An item's own `after:<swimlane>` or `before:<swimlane>` is unchanged**: it is silently ignored on `main` (the item draws as if the key were absent, with no diagnostic), and reporting it is left to the maintainer.
52. **A swimlane id is a schedule reference, on a break as on an item.** Decision 51 rejected it because nothing scheduled against a lane and an item's reference to one was ignored. Now a lane is a node with a start and an end like a group (`dependency-graph.ts`; both engines register a named lane's first-work start and last-work end, `walkSwimlane` and `swimlane-node.ts`): `after:<lane>` waits for the end of everything inside (wave-less background work included), `before:<lane>` caps at its first work's start, a floating milestone `after:<lane>` sits on its end, and the lane draws no arrow. `NL.E1205 swimlane` is gone, so the dependency graph's break loop adds the lane edge like an item's reference does, and `before:<the item's own lane>` falls to `NL.E1205 enclosing`, as for a group. `after:<the item's own lane>` is a loop (rule 25). **Decision:** the Owner chose this over reporting the item-side reference, and chose to count background work, 2026-12-01; the MS Project export links `after:<lane>` to the lane's summary task.
53. **A stray key on a break is ignored; the break proceeds.** `NL.E1201` is a warning. `erroredBreaks` counts only error findings, so a break whose only finding is `NL.E1201` is not errored: layout resolves it from its pause keys as if the stray key were not written, and it no longer collapses (decision 27 lists the findings that do error a break; `NL.E1201` is not one). A break left with fewer than two pause keys is `NL.E1200` on its own and still errors.
54. **A list term no schedule reads is dropped when another remains.** `NL.W0711` (decision 8, BK7): `after:[a, sam]` drops `sam`; `breakStatus` returns the dropped ids per break (`ignored`) and `resolveBreakInputs` skips them. `after:sam` alone stays `NL.E1205 not-schedulable`, an error. Layout's `breakRefLookup` resolves the vocabulary ids (persons, teams, labels, sizes, statuses, footnotes) so it sees the same finding as the validator.
