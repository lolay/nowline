// The break fixtures the scheduling tests share (specs/break.md §9, §12 m2.s3):
// engine C's dates (`schedule-breaks.test.ts`) and the agreement of engine A
// with it (`date-truth.test.ts`, `engine-divergence-register.test.ts`) read the
// same sources, so the two engines are held to one set of expectations.
//
// Every roadmap starts on Monday 2026-01-05 with `scale:1w calendar:full`;
// ends are exclusive.

export const FULL_HEADER = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full
`;

/** Spec Examples 1, 2 and 4 in one roadmap: the waves mockup. */
export const FILE_W = `${FULL_HEADER}
wave foundations "Foundations"
wave build "Build"
wave launch "Launch"
wave harden "Harden"

swimlane platform "Platform"
  item auth "Auth" duration:3w wave:foundations
  item payments "Payments" duration:6w wave:build
  item rate-limits "Rate limits" duration:2w wave:launch
  item failover "Failover" duration:3w wave:harden
swimlane web "Web"
  item search "Search rebuild" duration:6w wave:foundations
    break after:2w before:launch
    break after:2w before:harden
swimlane mobile "Mobile"
  item wallet "Wallet" duration:9w wave:foundations
    break after:5w before:build
  item store "App store release" duration:4w wave:launch
swimlane ops "Ops"
  item obs "Observability" duration:6w
    break after:3w before:launch
`;

/** File W without wallet's break: Foundations then runs to 03-09. */
export const FILE_W_NO_WALLET_BREAK = FILE_W.replace('    break after:5w before:build\n', '');

/** Spec Example 3: anchors. */
export const FILE_A = `${FULL_HEADER}
anchor legal date:2026-02-23
anchor freeze date:2026-04-13

swimlane data "Data"
  item warehouse "Warehouse" duration:5w
    break after:2w before:legal
    break after:2w before:freeze
  item dashboards "Dashboards" duration:2w
swimlane other "Other"
  item report "Report" duration:1w after:warehouse
`;

/** One pair per item, each alone in its own swimlane (spec Example 5). */
export const FILE_P = `${FULL_HEADER}
size l effort:4w

swimlane l1 "L1"
  item migrate duration:4w
    break after:2w duration:3w
swimlane l2 "L2"
  item vendor duration:6w
    break after:2026-02-02 duration:3w
swimlane l3 "L3"
  item audit duration:4w
    break duration:2w before:2026-01-26
swimlane l4 "L4"
  item reports size:l
    break after:50% duration:1w
swimlane l5 "L5"
  item tail duration:4w
    break before:1w duration:2w
swimlane l6 "L6"
  item never duration:4w
    break after:10w duration:1w
`;

/** A forward `before:` (lane `a` names work in the later lane `b`). */
export const FILE_F = `${FULL_HEADER}
swimlane a "A"
  item x duration:4w
    break after:1w before:p
swimlane b "B"
  item p duration:2w after:2026-02-02
`;

/** File F with the lanes swapped: the reference now points back. */
export const FILE_F_SWAPPED = `${FULL_HEADER}
swimlane b "B"
  item p duration:2w after:2026-02-02
swimlane a "A"
  item x duration:4w
    break after:1w before:p
`;

/** Every fixture above, by name. */
export const BREAK_ROADMAPS: Record<string, string> = {
    'file W': FILE_W,
    'file W without the wallet break': FILE_W_NO_WALLET_BREAK,
    'file A': FILE_A,
    'file P': FILE_P,
    'file F': FILE_F,
    'file F swapped': FILE_F_SWAPPED,
};

// --- Cases derived from the spec's rules (each justified in schedule-breaks.test.ts) ---

/** A pause counted in working days, and a resume date on a weekend. */
export const BUSINESS = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:business

swimlane a "A"
  item pause duration:1w
    break after:3d duration:3d
swimlane b "B"
  item weekend duration:2w
    break after:1w before:2026-01-17
`;

/** `capacity:2`: an offset is bar time, not effort. */
export const CAPACITY = `${FULL_HEADER}
size l effort:4w

swimlane a "A"
  item literal size:l capacity:2
    break after:1w duration:1w
swimlane b "B"
  item percent size:l capacity:2
    break after:50% duration:1w
`;

/** A break inside a group. */
export const IN_GROUP = `${FULL_HEADER}
swimlane a "A"
  group g "G"
    item first duration:2w
      break after:1w duration:1w
    item second duration:1w
swimlane b "B"
  item later duration:1w after:g
`;

/** A break inside a parallel track. */
export const IN_PARALLEL = `${FULL_HEADER}
swimlane a "A"
  parallel p "P"
    item x duration:3w
      break after:1w duration:2w
    item y duration:4w
  item z duration:1w
swimlane b "B"
  item w duration:1w after:p
`;

/** A pause that covers the item's start. */
export const WINDOW_OVER_START = `${FULL_HEADER}
swimlane a "A"
  item q duration:2w after:2026-01-19
    break duration:1w before:2026-01-26
`;

/** `after:<wave>` on an unwaved item. */
export const BACKGROUND_AFTER_WAVE = `${FULL_HEADER}
wave build "Build"
wave launch "Launch"

swimlane a "A"
  item b duration:2w wave:build
  item l duration:1w wave:launch
swimlane z "Z"
  item bg duration:4w
    break after:build duration:1w
`;

/** Breaks the validator marks errored: each resolves as collapsed. */
export const ERRORED = `${FULL_HEADER}
swimlane a "A"
  item toofew duration:3w
    break after:1w
swimlane b "B"
  item sized duration:3w
    break size:2w duration:1w
swimlane c "C"
  item splits duration:3w
    break after:1w before:1w
swimlane d "D"
  item zero duration:3w
    break after:1w duration:0w
`;

/**
 * A `duration:` that is not one valid literal (NL.E0400 for `wat`, NL.E1203
 * `duration-list` for a list) errors the break: it collapses and moves no wave.
 */
export const BAD_DURATION = `${FULL_HEADER}
wave foundations "Foundations"
wave launch "Launch"

swimlane a "A"
  item base duration:2w wave:foundations
  item next duration:2w wave:launch
swimlane b "B"
  item malformed duration:3w wave:foundations
    break duration:wat before:launch
swimlane c "C"
  item listed duration:3w
    break after:1w duration:[1w, 2w]
`;

/** A loop through a break's reference: y follows x, and x resumes at y's start. */
export const LOOP = `${FULL_HEADER}
swimlane a "A"
  item x duration:2w
    break after:1w before:y
  item y duration:1w
`;

/** A forward `after:` and `before:` into a later parallel track. */
export const FORWARD_IN_PARALLEL = `${FULL_HEADER}
swimlane a "A"
  parallel p "P"
    item x duration:4w
      break after:p2 before:p3
    item p2 duration:1w after:2026-01-12
    item p3 duration:2w after:2026-02-02
`;

/** Non-working days drawn at full width: engine A's stretch arithmetic differs. */
export const SHOW_WEEKENDS = `nowline v1

config

default roadmap non-working:show

roadmap r "R" start:2026-01-05 scale:1w calendar:business non-working:show

swimlane a "A"
  item pause duration:2w
    break after:3d duration:3d
  item after-pause duration:1w
swimlane b "B"
  item date duration:3w
    break after:1w before:2026-01-26
`;

/** A cascade of breaks on a waved item, in a lane followed by more waved work. */
export const WAVED_CHAIN = `${FULL_HEADER}
wave a "A"
wave b "B"
wave c "C"

swimlane one "One"
  item first duration:2w wave:a
    break after:1w before:b
  item second duration:2w wave:c
swimlane two "Two"
  item other duration:3w wave:b
    break after:1w duration:1w
`;

/** `before:<enclosing group>`: NL.E1205 `enclosing`, so the break collapses. */
export const BEFORE_ENCLOSING_GROUP = `${FULL_HEADER}
swimlane a "A"
  group g "G"
    item x duration:4w
      break after:1w before:g
    item y duration:1w
  item z duration:1w
`;

/** `before:<enclosing parallel>`: the same error, on a parallel's track. */
export const BEFORE_ENCLOSING_PARALLEL = `${FULL_HEADER}
swimlane a "A"
  parallel p "P"
    item x duration:4w
      break after:1w before:p
    item y duration:2w
  item z duration:1w
`;

/**
 * A swimlane id in a break's `after:`: the work stops when the lane's last work
 * ends (day 21), pauses a week, and resumes on day 28. The lane is declared
 * after the item, so the reference is a forward one.
 */
export const AFTER_SWIMLANE = `${FULL_HEADER}
swimlane s "S"
  item x "X" duration:4w
    break after:t duration:1w
swimlane t "T"
  item z "Z" duration:3w
`;

/**
 * A swimlane id in a break's `before:`: the work stops after a week and
 * resumes when the lane's first work starts (day 14, after `base`).
 */
export const BEFORE_SWIMLANE = `${FULL_HEADER}
swimlane u "U"
  item base duration:2w
swimlane s "S"
  item x "X" duration:4w
    break after:1w before:t
swimlane t "T" after:base
  item z "Z" duration:1w
`;

/** A swimlane's `after:` floors its first item; the item's offsets count from there. */
export const SWIMLANE_AFTER = `${FULL_HEADER}
swimlane a "A"
  item base duration:2w
swimlane b "B" after:base
  item x duration:4w
    break after:1w duration:1w
  item y duration:1w
`;

/** The extra cases, by name, with the acceptance files in `BREAK_ROADMAPS`. */
export const BREAK_EXTRAS: Record<string, string> = {
    business: BUSINESS,
    capacity: CAPACITY,
    'in a group': IN_GROUP,
    'in a parallel': IN_PARALLEL,
    'window over the start': WINDOW_OVER_START,
    'background after:<wave>': BACKGROUND_AFTER_WAVE,
    errored: ERRORED,
    'bad duration': BAD_DURATION,
    loop: LOOP,
    'forward in a parallel': FORWARD_IN_PARALLEL,
    'non-working:show': SHOW_WEEKENDS,
    'waved chain': WAVED_CHAIN,
    'before:<enclosing group>': BEFORE_ENCLOSING_GROUP,
    'before:<enclosing parallel>': BEFORE_ENCLOSING_PARALLEL,
    'after:<swimlane>': AFTER_SWIMLANE,
    'before:<swimlane>': BEFORE_SWIMLANE,
    'swimlane after:': SWIMLANE_AFTER,
};
