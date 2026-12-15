// Structured key vocabulary for the MCP `get_schema` discovery tool.
//
// This is the one place whose whole job is to give agents ACCURATE DSL
// keys so they stop hallucinating. Every key below is a real DSL token
// (verified against specs/dsl.md and the man page) — render/CLI options
// like `theme` or `now` are deliberately excluded because they are not
// part of the `.nowline` source language.

export const SCHEMA_VOCABULARY = {
    // Keys valid on the `nowline` directive line (`locale`) and the
    // `roadmap` declaration line. NOT render/CLI options (`theme`, `now`).
    directiveKeys: [
        'locale',
        'author',
        'start',
        'scale',
        'length',
        'calendar',
        'logo',
        'logo-size',
        'owner',
        'status',
    ],
    // Roadmap-section keywords — the declarable entity types.
    entityTypes: [
        'swimlane',
        'item',
        'parallel',
        'group',
        'person',
        'team',
        'anchor',
        'label',
        'size',
        'status',
        'wave',
        'milestone',
        'footnote',
        'break',
    ],
    // Keywords of the `config` section. `non-working` and `working` declare
    // calendar days (specs/working-calendar.md); the others configure the
    // chart's scale, calendar, styles, symbols, named colors and per-entity
    // defaults.
    configKeywords: [
        'scale',
        'calendar',
        'style',
        'symbol',
        'color',
        'default',
        'non-working',
        'working',
    ],
    // Properties of a `non-working` / `working` declaration: one day (`date`),
    // a range (`start`, `end`), or a recurring weekday (`every`).
    calendarDeclarationKeys: ['date', 'start', 'end', 'every'],
    // Properties valid on `item` declarations: item-specific keys plus the
    // universal properties (`labels`, `link`, `style`). `description` is
    // deliberately absent: it is the indented `description "text"` directive,
    // and written as a `description:` property the validator warns on it.
    // Visual treatment is a single `style:` reference — raw color/style
    // props (`bg`, `fg`, `text`, ...) live in `style`/`default` config blocks.
    // `hide` is the one style key an item (or a swimlane, group or parallel)
    // may also set on its own line.
    itemPropertyKeys: [
        'status',
        'owner',
        'wave',
        'after',
        'before',
        'size',
        'duration',
        'remaining',
        'capacity',
        'labels',
        'link',
        'style',
        'hide',
    ],
    // Properties valid on a `break` line, nested under an `item` after its
    // optional description (specs/break.md): exactly two of the three.
    breakPropertyKeys: ['after', 'before', 'duration'],
} as const;
