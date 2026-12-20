// The fixed vocabularies the validator checks keys and values against and
// the editor offers as completions (specs/core-ast-utilities.md §3.5). One
// definition for core, layout and the LSP, so the accepted spellings cannot
// drift between them. Exported only through `@nowline/core/internal`. A leaf module: it
// imports only `calendar-declarations.ts`, for the weekday names.

/**
 * Built-in status vocabulary. `active` and `completed` are international-
 * friendly aliases for `in-progress` and `done` respectively: they
 * canonicalize at the layout boundary (see statusFromProp in layout.ts) so
 * downstream consumers see a single normalized form. Both spellings remain
 * valid input.
 */
export const BUILTIN_STATUSES: readonly string[] = [
    'planned',
    'in-progress',
    'active',
    'done',
    'completed',
    'at-risk',
    'blocked',
];

/**
 * Built-in `capacity-icon:` vocabulary. Renderer-curated SVG glyphs, plus
 * `multiplier` (drawn as the U+00D7 text character) and `none` (suppresses
 * the glyph).
 */
export const BUILTIN_CAPACITY_ICONS: readonly string[] = [
    'none',
    'multiplier',
    'person',
    'people',
    'points',
    'time',
];

/**
 * Built-in `icon:` vocabulary: the capacity-icon names plus the entity-
 * decoration glyphs the renderer ships. `calendar` is the glyph the inline-
 * date pin path (`after:DATE` / `before:DATE`) draws onto items, parallels
 * and groups; reserving it keeps a `symbol calendar` declaration from
 * shadowing it.
 */
export const BUILTIN_ICON_NAMES: readonly string[] = [
    ...BUILTIN_CAPACITY_ICONS,
    'shield',
    'warning',
    'lock',
    'calendar',
];

/**
 * Values of the `non-working:` display key on `default roadmap`
 * (specs/working-calendar.md §4.2), in documentation order.
 */
export const NON_WORKING_DISPLAYS = ['hide', 'show'] as const;

/** One of the `non-working:` display values. */
export type NonWorkingDisplay = (typeof NON_WORKING_DISPLAYS)[number];

/**
 * Values of each enumerated style key (specs/dsl.md rule 19), in
 * documentation order. `non-working:` is not here: it has its own table and
 * its own error code. Colour keys (`bg`, `fg`, `text`) take `COLOR_NAMES` or
 * a hex value instead.
 */
export const STYLE_PROP_ENUMS: Readonly<Record<string, readonly string[]>> = {
    border: ['solid', 'dashed', 'dotted'],
    shadow: ['none', 'subtle', 'soft', 'hard'],
    font: ['sans', 'serif', 'mono'],
    weight: ['thin', 'light', 'normal', 'bold'],
    italic: ['true', 'false'],
    'text-size': ['none', 'xs', 'sm', 'md', 'lg', 'xl'],
    padding: ['none', 'xs', 'sm', 'md', 'lg', 'xl'],
    spacing: ['none', 'xs', 'sm', 'md', 'lg', 'xl'],
    'header-height': ['none', 'xs', 'sm', 'md', 'lg', 'xl'],
    'corner-radius': ['none', 'xs', 'sm', 'md', 'lg', 'xl', 'full'],
    bracket: ['none', 'solid', 'dashed'],
    'header-position': ['beside', 'above'],
    'timeline-position': ['top', 'bottom', 'both'],
    'minor-grid': ['true', 'false'],
    'attribution-position': ['auto', 'swimlane', 'header', 'bottom'],
};

/**
 * Built-in colour vocabulary for `bg`, `fg` and `text`. `grey` and `violet`
 * are international-friendly aliases for `gray` and `purple`: they
 * canonicalize at the theme boundary (resolveColor in
 * packages/layout/src/themes/index.ts) so themes don't grow new fields. Both
 * spellings remain valid input.
 */
export const COLOR_NAMES: readonly string[] = [
    'red',
    'blue',
    'yellow',
    'green',
    'orange',
    'purple',
    'violet',
    'gray',
    'grey',
    'navy',
    'white',
    'none',
];

/**
 * The per-theme keys of a `color` declaration (specs/dsl.md rule 17n), one
 * per built-in theme. `@nowline/layout` keeps its own `THEME_NAMES` and a
 * test there holds the two lists equal.
 */
export const COLOR_THEME_KEYS: readonly string[] = ['light', 'dark', 'grayscale'];

/**
 * Spellings a `color` line accepts for a per-theme key, mapped to the key
 * (specs/dsl.md rule 17p). The US `grayscale` is canonical and the UK
 * `greyscale` is accepted, as for `--theme` and the `grey` color.
 */
export const COLOR_THEME_KEY_ALIASES: Readonly<Record<string, string>> = {
    greyscale: 'grayscale',
};

/** The style keys whose value is a color: a built-in name, a hex value or a declared `color`. */
export const COLOR_VALUE_KEYS: readonly string[] = ['bg', 'fg', 'text'];

/** Every key a `color` line takes (specs/dsl.md rule 17p). */
export const COLOR_DECLARATION_KEYS: readonly string[] = [
    ...COLOR_THEME_KEYS,
    ...Object.keys(COLOR_THEME_KEY_ALIASES),
    'link',
];

/** Values of `calendar:` on the `roadmap` line. */
export const CALENDAR_MODES: readonly string[] = ['business', 'full', 'custom'];

/** Values of `config:` and `roadmap:` on an `include` line. */
export const INCLUDE_MODES: readonly string[] = ['merge', 'ignore', 'isolate'];

/**
 * Keys a style block or `default` line may set (specs/dsl.md style table).
 * The enumerated ones take `STYLE_PROP_ENUMS`; `bg`, `fg` and `text` take a
 * colour.
 */
export const STYLE_PROP_KEYS: readonly string[] = [
    'bg',
    'fg',
    'text',
    'border',
    'icon',
    'shadow',
    'font',
    'weight',
    'italic',
    'text-size',
    'padding',
    'spacing',
    'header-height',
    'corner-radius',
    'bracket',
    'header-position',
    'capacity-icon',
    'timeline-position',
    'minor-grid',
    'non-working',
    'attribution-position',
    'hide',
];

/**
 * Values `hide:` takes (specs/dsl.md style table): each names a property
 * whose text it hides from the entity. The property keeps its effect (bar
 * width, progress strip, capacity math, utilization, exports). `none` alone
 * (`hide:none`) hides nothing, so an entity can opt back out of a
 * `default <entity> hide:` list.
 */
export const HIDE_PARTS: readonly string[] = [
    'remaining',
    'duration',
    'size',
    'owner',
    'capacity',
    'status',
];

/**
 * The `hide:` parts each entity draws: an item's meta line, a swimlane's frame
 * tab (owner badge, capacity badge), a group's or parallel's header (owner).
 * Only these entities read `hide:`, and only they may set it on their own line
 * (specs/dsl.md rule 20). A part an entity does not draw warns (NL.W0703), as
 * `hide:` on any other entity's `default` line does.
 */
export const HIDE_PARTS_BY_ENTITY: Readonly<Record<string, readonly string[]>> = {
    item: HIDE_PARTS,
    swimlane: ['owner', 'capacity'],
    group: ['owner'],
    parallel: ['owner'],
};

/** The AST type of each entity that reads `hide:`, keyed to its `default` keyword. */
export const HIDE_ENTITY_AST_TYPES: Readonly<Record<string, string>> = {
    ItemDeclaration: 'item',
    SwimlaneDeclaration: 'swimlane',
    GroupBlock: 'group',
    ParallelBlock: 'parallel',
};

/**
 * Style keys only the roadmap reads (specs/dsl.md style table). On another
 * entity's `default` line they are a silent no-op, so they warn (NL.W0703,
 * which also covers the keys `ENTITY_DRAWN_STYLE_KEYS` leaves out).
 * Style blocks are not checked: one block can be referenced by the roadmap
 * and by other entities alike, so the key there is not necessarily wrong.
 */
export const ROADMAP_ONLY_STYLE_KEYS: readonly string[] = [
    'header-height',
    'header-position',
    'timeline-position',
    'minor-grid',
    'non-working',
    'attribution-position',
];

/**
 * The style keys each of these entities draws, and where (specs/dsl.md
 * "Styles on vocabulary and markers"): a person's or team's owner name and
 * its icon, a size's token and its icon in the item meta line, a status's
 * bar tint, border colour, dot (or the icon in its place) and caption
 * colour, an anchor's or milestone's diamond, label, label icon and cut
 * line, a footnote's panel entry, its icon and superscript numbers. Every
 * other style key set on one of them, through its `style:` or on its
 * `default` line, draws nothing and warns (NL.W0703). Entities missing
 * here are checked for the roadmap-only keys alone; every entity that
 * takes `style:` draws `icon` (specs/rendering.md "Entity icons").
 */
export const ENTITY_DRAWN_STYLE_KEYS: Readonly<Record<string, readonly string[]>> = {
    person: ['text', 'font', 'weight', 'italic', 'icon'],
    team: ['text', 'font', 'weight', 'italic', 'icon'],
    size: ['text', 'font', 'weight', 'italic', 'icon'],
    status: ['bg', 'fg', 'text', 'icon'],
    anchor: ['bg', 'fg', 'text', 'border', 'icon', 'shadow', 'font', 'weight', 'italic'],
    milestone: ['bg', 'fg', 'text', 'border', 'icon', 'shadow', 'font', 'weight', 'italic'],
    footnote: ['fg', 'text', 'icon', 'font', 'weight', 'italic'],
};

/**
 * `utilization-warn-at:` / `utilization-over-at:` accept the literal `none`
 * to opt out of that color band (per specs/dsl.md rule 17d). Numeric forms
 * (positive percent, decimal, integer) are validated separately.
 */
export const UTILIZATION_NONE = 'none';

/** Keys of a `calendar` block. */
export const CALENDAR_FIELDS: readonly string[] = [
    'days-per-week',
    'days-per-month',
    'days-per-quarter',
    'days-per-year',
];

/** Keys of a `scale` block. */
export const SCALE_FIELDS: readonly string[] = ['label-every'];

/** Entity types a `default <entity>` line may name. */
export const DEFAULT_ENTITY_TYPES: readonly string[] = [
    'item',
    'label',
    'swimlane',
    'roadmap',
    'milestone',
    'footnote',
    'anchor',
    'parallel',
    'group',
];

/**
 * Non-style keys a `default <entity>` line applies to every entity of that
 * type that does not set the key itself (`specs/dsl.md` § Defaults): the
 * keys the entity draws or exports. `style:` and the raw style keys apply
 * through the style chain instead (`style-chain.ts`). Any other key the
 * entity accepts is kept as metadata on the default line (NL.W0706); the
 * keys no default may set are `DEFAULT_BANNED` in the validator's tables.
 */
export const DEFAULT_APPLIED_KEYS: Readonly<Record<string, readonly string[]>> = {
    item: ['status', 'labels', 'capacity'],
    swimlane: ['owner', 'status', 'utilization-warn-at', 'utilization-over-at'],
    parallel: ['owner', 'status'],
    group: ['owner', 'status'],
    milestone: ['owner', 'status'],
    anchor: ['owner', 'status'],
    footnote: ['owner'],
    label: [],
    roadmap: [],
};

/**
 * The value that unsets a key on one entity (`specs/dsl.md` § Defaults,
 * Unsetting a key): `owner:none` cancels `default group owner:sam` for that
 * group, and reads as if the entity never wrote `owner:`. The same bareword
 * means "no value" on the style and utilization keys. Reserved as an id
 * (NL.E0305), so it can't also name a person, team, status or label.
 */
export const UNSET_VALUE = 'none';

/**
 * Keys `none` unsets (`UNSET_VALUE`): every key a default applies except the
 * utilization thresholds, where `none` already means "no colour band" and
 * the built-in level is written as a number. `labels:[]` unsets `labels:`
 * too. On any other key `none` is an ordinary value.
 */
export const UNSETTABLE_KEYS: readonly string[] = ['owner', 'status', 'capacity', 'labels'];

/**
 * Properties every entity declaration may carry (`specs/dsl.md` § Universal
 * Properties). `description` is not one: it is a sub-directive (`description
 * "text"` indented under the entity), and nothing reads a `description:`
 * property, so it draws `NL.W0700` with a hint to the directive form.
 */
export const UNIVERSAL_ENTITY_PROPS: readonly string[] = ['labels', 'link', 'style'];

/**
 * Properties each entity declaration's `properties: EntityProperty[]` bag
 * actually consumes downstream, keyed by the declaration's AST `$type`.
 * Sourced from (a) the property tables in `specs/dsl.md` and (b) every
 * `propValue(...)`/`propValues(...)` call site in `packages/layout/`. Keys
 * outside this table + `UNIVERSAL_ENTITY_PROPS` are silently dropped by the
 * layout — `checkUnknownEntityProperties` warns on them so authors notice
 * typos like `now:2026-01-25` on a `roadmap` line.
 *
 * Raw style props (`bg`, `fg`, ...) intentionally stay OUT of this map — they
 * are NL.E0804 (a warning, ignored) from `checkNoRawStyleProperties` and the
 * unknown-property check short-circuits on them so authors don't see a
 * duplicate diagnostic.
 */
export const ENTITY_KNOWN_PROPS: Readonly<Record<string, readonly string[]>> = {
    // `owner:` and `status:` on the roadmap, a team, a wave, an anchor, a
    // milestone or a footnote are not drawn but are exported (XLSX, and MS
    // Project where it writes the entity); see `specs/dsl.md`.
    RoadmapDeclaration: [
        'author',
        'start',
        'length',
        'scale',
        'calendar',
        'logo',
        'logo-size',
        'owner',
        'status',
    ],
    AnchorDeclaration: ['date', 'owner', 'status'],
    SwimlaneDeclaration: [
        'owner',
        'capacity',
        'utilization-warn-at',
        'utilization-over-at',
        'status',
        'after',
        'before',
    ],
    // An item has no `date:` or `start:`: it cannot be pinned to a fixed start
    // date (`specs/dsl.md` § Item Properties, "Pinning is not supported"), so
    // both keys draw the unknown-property warning with an `after:<date>` hint.
    ItemDeclaration: [
        'size',
        'duration',
        'status',
        'owner',
        'after',
        'before',
        'remaining',
        'capacity',
    ],
    // size/duration/remaining/capacity on parallel/group are already errors via
    // `checkNoComputedProperties`, so we don't list them here.
    ParallelBlock: ['owner', 'after', 'before', 'status'],
    GroupBlock: ['owner', 'after', 'before', 'status'],
    MilestoneDeclaration: ['date', 'after', 'owner', 'status'],
    FootnoteDeclaration: ['on', 'owner'],
    PersonDeclaration: [],
    TeamDeclaration: ['owner'],
    LabelDeclaration: [],
    SizeDeclaration: ['effort'],
    StatusDeclaration: [],
    // The other keys a wave takes are universal; the keys it may not take
    // are NL.E1105 (`isWaveBannedProperty`), owned by the wave rules.
    WaveDeclaration: ['after', 'owner', 'status'],
};

/**
 * Allow-listed property keys on the `nowline` directive line. The directive
 * existed historically as `nowline v1` only; properties are a forward-
 * extension point but stay restrictive so authors get an early error instead
 * of typos rendering silently.
 */
export const DIRECTIVE_FIELDS: readonly string[] = ['locale'];

export { WEEKDAYS } from './calendar-declarations.js';

// Matches duration literals including decimals, e.g. `2w`, `0.5d`, `1.5m`.
export const DURATION_RE = /^\d+(?:\.\d+)?[dwmqy]$/;
export const PERCENTAGE_RE = /^\d+%$/;
export const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;
// Capacity numeric forms — the grammar already separates DECIMAL/INTEGER/PERCENTAGE
// terminals, but the validator needs to enforce the spec's "positive number" rule
// and to differentiate where percent is allowed (item) vs. banned (swimlane).
export const POSITIVE_NUMBER_RE = /^\d+(\.\d+)?$/;
export const POSITIVE_PERCENT_RE = /^\d+(\.\d+)?%$/;
// Disambiguated forms used by `utilization-warn-at:` / `utilization-over-at:`.
// A decimal-fraction MUST include the dot so its meaning is unambiguous; a
// bare integer matches the integer regex and is rejected by the validator
// with a hint to switch to either the percent or decimal-fraction form.
export const POSITIVE_DECIMAL_FRACTION_RE = /^\d+\.\d+$/;
export const POSITIVE_INTEGER_RE = /^\d+$/;

// BCP-47 language tag, simplified to the subset Nowline cares about: a 2- or 3-letter
// primary language subtag followed by an optional region subtag (2 letters or 3 digits).
// Permissive enough for `fr`, `fr-CA`, `zh-CN`, `es-419` while rejecting obvious typos.
// The runtime resolver does the actual fallback work; this regex just gates input shape.
export const BCP47_RE = /^[a-zA-Z]{2,3}(-[a-zA-Z]{2}|-\d{3})?$/;

/**
 * The `locale:` a file declares, when it is a usable tag. An invalid one is
 * NL.E0104, a warning: the file is read as if it had no `locale:`, so the
 * operator's locale and then `en-US` apply.
 */
export function usableLocale(raw: string | undefined): string | undefined {
    return raw !== undefined && BCP47_RE.test(raw) ? raw : undefined;
}
