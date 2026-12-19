// English message bundle. The root locale — every key here MUST exist
// (CI enforces this in `messages-coverage.test.ts`). Other locales may
// omit keys; the loader falls through to en-US for any missing entry.
//
// Each entry is a plain function taking strongly-typed args. This keeps
// translation reviewable (no positional `{0}` / `{1}` indirection) and
// gives every placeholder a name. Authors translating to fr only have
// to swap the function body — the signature stays identical.
//
// We deliberately do NOT use `satisfies Record<MessageCode, ...>` here:
// the type of each entry is what `MessageArgs<K>` (in `index.ts`) reads
// to type-check call sites. A `satisfies` constraint would widen each
// entry to a uniform `(...args: never[]) => string` signature and break
// per-code argument inference. Coverage of `MessageCode` is enforced by
// the runtime test in `test/i18n/messages-coverage.test.ts`.

import type {
    BreakContainerKind,
    E1200Args,
    E1201Args,
    E1202Args,
    E1203Args,
    E1204Args,
    E1205Args,
} from './break-message-types.js';
import type {
    E0203Args,
    E0207Args,
    E0208Args,
    E0303Args,
    E0304Args,
} from './include-message-types.js';
import type { I1009Args, W0703Args } from './style-message-types.js';
import type {
    E0202Args,
    E1100Args,
    E1101Args,
    E1102Args,
    E1103Args,
    E1104Args,
    E1105Args,
    E1106Args,
    FlowRef,
    I1006Args,
    I1007Args,
    I1008Args,
    W0701Args,
    W0702Args,
    W1002Args,
    W1100Args,
    W1101Args,
    WaveContainerKind,
    WaveKind,
    WaveSuggestion,
} from './wave-message-types.js';

// Kind descriptors for wave messages arrive as structured values and are
// rendered here (with an article) so other bundles can translate the noun.
const KIND_WITH_ARTICLE: Record<WaveKind, string> = {
    item: 'an item',
    group: 'a group',
    parallel: 'a parallel block',
    swimlane: 'a swimlane',
    anchor: 'an anchor',
    milestone: 'a milestone',
    'floating-milestone': 'a milestone without a date',
    wave: 'a wave',
    label: 'a label',
    size: 'a size',
    status: 'a status',
    person: 'a person',
    team: 'a team',
    footnote: 'a footnote',
    roadmap: 'the roadmap',
    style: 'a style',
    symbol: 'a symbol',
};

const KIND_NOUN: Record<WaveKind, string> = {
    item: 'item',
    group: 'group',
    parallel: 'parallel block',
    swimlane: 'swimlane',
    anchor: 'anchor',
    milestone: 'milestone',
    'floating-milestone': 'milestone',
    wave: 'wave',
    label: 'label',
    size: 'size',
    status: 'status',
    person: 'person',
    team: 'team',
    footnote: 'footnote',
    roadmap: 'roadmap',
    style: 'style',
    symbol: 'symbol',
};

// `a`, `a or b`, `a, b or c`.
function orList(items: string[]): string {
    if (items.length <= 1) return items.join('');
    return `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}`;
}

const capitalize = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

// A flow (swimlane, group, parallel) by name, or by position when unnamed.
function flowText(f: FlowRef): string {
    if (f.kind === 'parallel-block') return `the parallel block on line ${f.line}`;
    if (f.kind === 'group-block') return `the group on line ${f.line}`;
    return `${f.kind} "${f.name}"`;
}

// The entity a W1100/W1101 is on: `"name"`, or by position when it is an
// unnamed group or parallel.
function ownerText(a: { name: string; kind?: WaveContainerKind; line?: number }): string {
    if (a.name || a.line === undefined) return `"${a.name}"`;
    return flowText({
        kind: a.kind === 'parallel' ? 'parallel-block' : 'group-block',
        line: a.line,
    });
}

// An entity or container that may be unnamed, identified by line then.
function entityText(
    e: {
        kind: 'item' | 'group' | 'parallel';
        name: string;
        line?: number;
    },
    withArticle = true,
): string {
    if (e.name) return `${e.kind} "${e.name}"`;
    const noun = e.kind === 'parallel' ? 'parallel block' : e.kind;
    const the = withArticle ? 'the ' : '';
    return e.line === undefined ? `${the}${noun}` : `${the}${noun} on line ${e.line}`;
}

// Sentence subject for a container that may be unnamed: `Group "g"` or
// `The group on line 4`.
function containerSubject(c: { kind: WaveContainerKind; name: string; line?: number }): string {
    return c.name ? `${capitalize(c.kind)} "${c.name}"` : capitalize(entityText(c));
}

function floorClause(floor: string | null): string {
    return floor === null ? 'has no start floor' : `opens no earlier than ${floor}`;
}

function suggestionText(s: WaveSuggestion | undefined): string {
    if (!s) return '';
    return s.title === undefined
        ? ` Did you mean wave:${s.id}?`
        : ` Did you mean wave:${s.id} ("${s.title}")?`;
}

// Up to five quoted names, then "and N more".
/** `"a", "b" and "c"`; past five, `"a", …, "e" and 3 more`. */
function namesAndText(names: string[]): string {
    const shown = names.slice(0, 5).map((n) => `"${n}"`);
    const rest = names.length - shown.length;
    if (rest > 0) return `${shown.join(', ')} and ${rest} more`;
    return `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`;
}

// `page 2`, `pages 2 and 5`, `pages 2, 5 and 7`.
function pagesText(pages: readonly number[]): string {
    const nums = pages.map(String);
    const list =
        nums.length <= 1
            ? nums.join('')
            : `${nums.slice(0, -1).join(', ')} and ${nums[nums.length - 1]}`;
    return `${nums.length === 1 ? 'page' : 'pages'} ${list}`;
}

// "a", "a and b", "a, b and c".
function listEn(items: readonly string[]): string {
    if (items.length <= 1) return items.join('');
    return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

function waveListText(ids: string[]): string {
    return `[${ids.join(', ')}]`;
}

export const messages = {
    // Structural
    'NL.E0001': () => 'Config section must appear before roadmap.',
    'NL.E0002': () => 'Include declarations must appear before the config section.',
    'NL.E0003': () => 'Include declarations must appear before the roadmap section.',
    'NL.E0004': () => 'At least one swimlane is required.',
    'NL.E0005': (a: { line: number }) =>
        `Line ${a.line}: mixed tabs and spaces in indentation. Use either tabs or spaces consistently.`,

    // Directive
    'NL.E0100': (a: { version: string }) =>
        `Invalid version format "${a.version}". Expected format: v1, v2, etc.`,
    'NL.E0101': (a: { version: string; supported: string }) =>
        `This file requires Nowline ${a.version}, but the parser only supports up to ${a.supported}.`,
    'NL.E0102': (a: { key: string; allowed: string }) =>
        `Unknown directive property "${a.key}". Allowed: ${a.allowed}.`,
    'NL.E0103': (a: { key: string }) => `Duplicate directive property "${a.key}".`,
    'NL.E0104': (a: { value: string }) =>
        `Invalid locale "${a.value}". Use a BCP-47 tag like "en-US", "fr", or "fr-CA". The locale is ignored.`,

    // Include
    'NL.E0200': (a: { value: string }) =>
        `Invalid include mode "${a.value}". Must be merge, ignore, or isolate.`,
    'NL.E0201': (a: { key: string }) => `Duplicate "${a.key}" option on include.`,
    'NL.E0202': (a: E0202Args) => {
        switch (a.reason) {
            case 'mismatch':
                return `Included "${a.path}" declares waves ${waveListText(a.child)}, but this file's waves are ${waveListText(a.parent)}. Every included roadmap must declare the same waves in the same order: copy this file's wave lines into "${a.path}".`;
            case 'child-none':
                return `Included "${a.path}" declares no waves, but this file's waves are ${waveListText(a.parent)}. Copy this file's wave lines into "${a.path}" so its work joins the waves.`;
            case 'parent-none':
                return `Included "${a.path}" declares waves ${waveListText(a.child)}, but this file declares none. Declare the same waves here so the barriers apply to the whole roadmap.`;
            case 'floor':
                return `Wave "${a.id}" in "${a.path}" ${floorClause(a.childFloor)}, but this file's wave "${a.id}" ${floorClause(a.parentFloor)}. A wave must have the same start floor in every included roadmap.`;
        }
    },
    'NL.E0203': (a: E0203Args) => {
        switch (a.reason) {
            case 'not-found':
                return `Cannot read include "${a.path}": file not found.`;
            case 'is-directory':
                return `Cannot read include "${a.path}": it is a directory.`;
            case 'permission-denied':
                return `Cannot read include "${a.path}": permission denied.`;
            case 'not-nowline':
                return `Cannot read include "${a.path}": only .nowline files can be included.`;
            case 'unreadable':
                return a.detail
                    ? `Cannot read include "${a.path}": ${a.detail}`
                    : `Cannot read include "${a.path}".`;
        }
    },
    'NL.E0204': (a: { path: string; chain: string }) =>
        `Circular include: "${a.path}" is already being included (${a.chain}).`,
    'NL.E0205': (a: { path: string }) =>
        `Duplicate include "${a.path}". Include each file once. The repeat is ignored.`,
    'NL.E0206': (a: { path: string }) =>
        `Cannot isolate "${a.path}": it has no roadmap declaration.`,
    'NL.E0207': (a: E0207Args) => {
        if (a.parentStart && a.childStart) {
            return `Included "${a.path}" declares start:${a.childStart}, which doesn't match this file's start:${a.parentStart}. Both files must declare the same start date, or neither should.`;
        }
        if (a.parentStart) {
            return `Included "${a.path}" has no start:, but this file declares start:${a.parentStart}. Both files must declare the same start date, or neither should.`;
        }
        return `Included "${a.path}" declares start:${a.childStart}, but this file has no start:. Both files must declare the same start date, or neither should.`;
    },
    'NL.E0208': (a: E0208Args) => {
        switch (a.reason) {
            case 'absolute':
                return `Include "${a.path}" is an absolute path. With an include root, an include must be a relative path inside it.`;
            case 'parent':
                return `Include "${a.path}" resolves outside the include root.`;
            case 'symlink':
                return `Include "${a.path}" resolves outside the include root through a symbolic link.`;
        }
    },
    'NL.E0209': (a: { path: string }) =>
        `Includes are not supported in this context: "${a.path}" was not read.`,
    'NL.E0210': (a: { path: string; max: number }) =>
        `Include "${a.path}" is more than ${a.max} includes deep. Flatten the include chain.`,

    // Identifier
    'NL.E0300': (a: { name: string; location: string }) =>
        `Duplicate identifier "${a.name}". First declared at ${a.location}.`,
    'NL.E0301': (a: { type: string }) => `${a.type} must have an identifier, a title, or both.`,
    'NL.E0302': (a: { key: string; value: string }) =>
        `${a.key}: reference "${a.value}" does not resolve to any declared entity in this file.`,
    'NL.E0303': (a: E0303Args) => {
        switch (a.kind) {
            case 'section':
                return `Status "${a.value}" is not a built-in and has no declaration. Add "status ${a.value}" to the roadmap section.`;
            case 'earlier':
                return `Status "${a.value}" is not a built-in and has no declaration. Add "status ${a.value}" earlier in the roadmap section.`;
            case 'before':
                return `Status "${a.value}" is referenced before its declaration. Move "status ${a.value}" above this entity.`;
            case 'merged':
                return `Status "${a.value}" on "default ${a.entity}" is not a built-in, and ${a.root}, the roadmap it applies to, does not declare it. Add "status ${a.value}" to the roadmap section of ${a.root}.`;
        }
    },
    'NL.E0304': (a: E0304Args) =>
        a.kind === 'before'
            ? `Size "${a.value}" is referenced before its declaration. Move "size ${a.value}" above this entity.`
            : `Size "${a.value}" is not declared. Add "size ${a.value} effort:<literal>" earlier in the roadmap section.`,
    'NL.E0305': (a: { name: string }) =>
        `Id "${a.name}" is reserved: none unsets a key (owner:none, status:none, labels:none). Pick another id.`,

    // Property values
    'NL.E0400': (a: { value: string }) =>
        `Invalid duration "${a.value}". Use a raw duration literal like 0.5d, 2w, 1m, 2q. Use "size:NAME" to reference a declared size.`,
    'NL.E0401': (a: { value: string }) =>
        `Invalid size "${a.value}". Use the id of a declared size (e.g. xs, m, lg).`,
    'NL.E0402': (a: { value: string }) =>
        `Invalid effort "${a.value}". Use a raw duration literal like 0.5d, 2w, 1m, 2q.`,
    'NL.E0403': (a: { value: string }) =>
        `Invalid remaining value "${a.value}". Use a percentage like 30% or a duration literal like 1w, 0.5d.`,
    'NL.E0404': (a: { value: string }) => `Remaining must be between 0% and 100%, got ${a.value}.`,
    'NL.E0405': (a: { key: string; value: string }) =>
        `Invalid ${a.key} "${a.value}". Use ISO 8601 format: YYYY-MM-DD.`,
    'NL.E0406': (a: { value: string }) =>
        `Invalid scale "${a.value}". Use a raw duration literal like 1w, 2w, 1q (no name lookup).`,
    'NL.E0407': (a: { value: string }) =>
        `Invalid calendar "${a.value}". Must be business, full, or custom.`,
    'NL.E0408': (a: { key: string }) =>
        `Property "${a.key}" has an empty list, which sets nothing. It is ignored.`,
    'NL.E0410': (a: { key: string }) =>
        `"${a.key}:" accepts at most one inline date per direction; collapse the multiple dates to a single binding date or use a declared anchor.`,
    'NL.E0411': (a: { key: string; type: string }) =>
        `Inline date in "${a.key}:" is not allowed on ${a.type}. Allowed only on item, parallel, and group, on a wave's after:, and on a break; for a milestone use "date:" instead.`,
    'NL.E0412': (a: { key: string; date: string }) =>
        `Inline date "${a.date}" in "${a.key}:" requires the roadmap to declare "start:". Add start:YYYY-MM-DD to the roadmap.`,
    'NL.E0413': (a: { key: string; date: string; start: string }) =>
        `Inline date "${a.date}" in "${a.key}:" is before roadmap start ${a.start}. The date is ignored.`,
    'NL.E0414': (a: { value: string }) =>
        `Invalid link "${a.value}". Use an absolute http:// or https:// URL, or a quoted "mailto:" URL.`,
    'NL.E0415': (a: { key: string }) =>
        `"none" unsets ${a.key}: and can't share a list. Write ${a.key}:none on its own.`,

    // Anchor / milestone / footnote
    'NL.E0500': (a: { name: string }) => `Anchor "${a.name}" requires a "date:" property.`,
    'NL.E0501': (a: { name: string }) =>
        `Anchor "${a.name}" has a date but the roadmap is missing "start:". Add start:YYYY-MM-DD to the roadmap.`,
    'NL.E0502': (a: { name: string; date: string; start: string }) =>
        `Anchor "${a.name}" date ${a.date} is before roadmap start ${a.start}.`,
    'NL.E0503': (a: { name: string }) =>
        `Milestone "${a.name}" requires at least one of "date:" or "after:".`,
    'NL.E0504': (a: { name: string; date: string; start: string }) =>
        `Milestone "${a.name}" date ${a.date} is before roadmap start ${a.start}.`,
    'NL.E0505': () => 'Footnote requires an "on:" property referencing one or more entities.',
    'NL.E0506': (a: { value: string; type: string }) =>
        `Footnote "on:" names ${a.type} "${a.value}", which has no place on the chart for the footnote number. Attach it to an item, swimlane, group, parallel, anchor, milestone or wave.`,

    // Item
    'NL.E0600': (a: { name: string }) =>
        `Item "${a.name}" requires a "size:" or "duration:" property.`,

    // Style
    'NL.E0800': (a: { value: string }) =>
        `Invalid non-working value "${a.value}". Use hide or show.`,
    'NL.E0801': (a: { value: string; key: string }) =>
        `Invalid color "${a.value}" for "${a.key}". Use a named color, hex value, "none", or the id of a color declared in config.`,
    'NL.E0802': (a: { value: string; key: string; allowed: string }) =>
        `Invalid value "${a.value}" for "${a.key}". Allowed: ${a.allowed}.`,
    'NL.E0803': (a: { key: string }) => `Unknown style property "${a.key}".`,
    'NL.E0804': (a: { key: string; entity: string }) =>
        `Raw style property "${a.key}" is not allowed on ${a.entity}. ` +
        `Declare a named style in config and reference it via "style:id".`,
    'NL.E0805': (a: { name: string; builtins: string }) =>
        `Symbol id "${a.name}" collides with a built-in icon name. Reserved built-ins: ${a.builtins}.`,
    'NL.E0806': (a: { name: string }) =>
        `Symbol "${a.name}" requires a "unicode:" property (e.g. unicode:"💰" or unicode:"\\u{1F464}").`,
    'NL.E0807': (a: { name: string }) => `Symbol "${a.name}" unicode: must be a non-empty value.`,
    'NL.E0808': (a: { name: string; length: number }) =>
        `Symbol "${a.name}" ascii: must be 1-3 ASCII characters (got ${a.length} character${a.length === 1 ? '' : 's'}).`,
    'NL.E0809': (a: { key: string }) =>
        `Unknown symbol property "${a.key}". Allowed: unicode, ascii, link.`,
    'NL.E0810': (a: { name: string; location: string }) =>
        `Duplicate symbol id "${a.name}". First declared at ${a.location}.`,
    'NL.E0811': (a: { key: string; value: string; builtins: string }) =>
        `${a.key}: "${a.value}" is neither a built-in (${a.builtins}) nor a declared symbol. Add "symbol ${a.value} unicode:..." earlier in config or use a quoted Unicode literal.`,
    'NL.E0812': (a: { key: string; value: string }) =>
        `${a.key}: symbol "${a.value}" is referenced before its declaration. Move "symbol ${a.value}" above this entry.`,
    'NL.E0813': () =>
        'A color needs an id so bg:, fg: and text: can name it, e.g. color brand "Brand" light:#2f855a dark:#48bb78.',
    'NL.E0814': (a: { name: string; builtins: string }) =>
        `Color id "${a.name}" collides with a built-in color name. Reserved: ${a.builtins}.`,
    'NL.E0815': (a: { name: string }) =>
        `Color "${a.name}" needs a value for at least one theme: light:, dark: or grayscale:.`,
    'NL.E0816': (a: { name: string; key: string; value: string }) =>
        `Color "${a.name}" ${a.key}: "${a.value}" is not a color. Use a hex value, a named color, or "none".`,
    'NL.E0817': (a: { key: string }) =>
        `Unknown color property "${a.key}". Allowed: light, dark, grayscale (or greyscale), link.`,
    'NL.E0818': (a: { name: string; location: string }) =>
        `Duplicate color id "${a.name}". First declared at ${a.location}.`,
    'NL.E0819': (a: { key: string; value: string }) =>
        `${a.key}: color "${a.value}" is referenced before its declaration. Move "color ${a.value}" above this entry.`,

    // Calendar declarations (non-working and working)
    'NL.E0900': (a: { kind: string }) =>
        `A ${a.kind} declaration takes date:, or start: and end:, or every: with optional start: and end:.`,
    'NL.E0901': (a: { kind: string; key: string }) =>
        `Unknown ${a.kind} property "${a.key}". Allowed: date, start, end, every.`,
    'NL.E0902': (a: { kind: string; key: string }) =>
        `${a.key}: on a ${a.kind} declaration takes one date, not a list.`,
    'NL.E0903': (a: { start: string; end: string }) => `end: ${a.end} is before start: ${a.start}.`,
    'NL.E0904': (a: { value: string }) =>
        `Invalid weekday "${a.value}". Use sun, mon, tue, wed, thu, fri or sat.`,
    'NL.E0905': (a: { value: string }) => `Weekday "${a.value}" is listed more than once.`,
    'NL.E0906': () =>
        'This leaves no working day in the week with no end date. Keep at least one weekday working.',
    'NL.E0907': (a: { kind: string; name: string }) => `Duplicate ${a.kind} id "${a.name}".`,

    // Warnings
    'NL.W0700': (a: { key: string; entity: string; suggested: string; directive?: boolean }) =>
        `Unknown property "${a.key}" on ${a.entity}. The renderer ignores it.${
            a.directive
                ? ` "${a.key}" is a directive: indent it under the declaration as ${a.key} "text".`
                : a.suggested
                  ? ` Did you mean "${a.suggested}"?`
                  : ''
        }`,

    'NL.W0701': (a: W0701Args) =>
        `Wave "${a.id}" in "${a.path}" differs from this file's definition (${a.fields
            .map(
                (f) =>
                    `${f.field} ${f.there === '' ? 'none' : `"${f.there}"`} there, ${f.here === '' ? 'none' : `"${f.here}"`} here`,
            )
            .join('; ')}); this file's definition is used.`,
    'NL.W0702': (a: W0702Args) =>
        `"wave:" on ${
            a.target.kind === 'default'
                ? `"default ${a.target.entityType}"`
                : !a.target.name && a.target.line !== undefined
                  ? `the ${a.target.kind === 'parallel' ? 'parallel block' : a.target.kind} on line ${a.target.line}`
                  : `${a.target.kind} "${a.target.name}"`
        } is ignored: this roadmap declares no waves. Declare waves with "wave <id>" to use it, or remove the property.`,
    'NL.W0703': (a: W0703Args) => {
        if (a.part !== undefined) {
            return `"${a.part}" in "hide:" on ${a.entity ?? a.entityType} is ignored: ${a.entityType}s draw no ${a.part}. They can hide ${listEn(a.parts ?? [])}.`;
        }
        if (a.style !== undefined) {
            const keys = a.keys ?? [a.key];
            return `Style "${a.style}" sets ${listEn(keys.map((k) => `"${k}"`))}, which ${a.entity ?? a.entityType} does not draw. ${keys.length > 1 ? 'They are' : 'It is'} ignored here.`;
        }
        if (a.roadmapOnly) {
            return `"${a.key}" on "default ${a.entityType}" is ignored: it is a roadmap-only style key. Set it on "default roadmap" instead.`;
        }
        return `"${a.key}" on "default ${a.entityType}" is ignored: ${a.entityType}s do not draw it.`;
    },
    'NL.W0704': (a: { position: string }) =>
        `"timeline-position:${a.position}" draws no dates: "header-height:none" removes every timeline date strip. Set header-height to xs, sm, md, lg or xl to show them.`,
    'NL.W0705': (a: { daysPerWeek: number; working: number }) =>
        `days-per-week is ${a.daysPerWeek}, but the week leaves ${a.working} working days.`,
    'NL.W0706': (a: { key: string; entity: string; isDefault: boolean }) =>
        a.isDefault && a.key !== 'labels'
            ? `"${a.key}" on "default ${a.entity}" is not applied: set it on ${a.entity === 'roadmap' ? 'the roadmap line' : `each ${a.entity}`}. It is kept as metadata.`
            : `"${a.key}" on ${a.isDefault ? `"default ${a.entity}"` : a.entity} is not drawn or exported${a.key === 'labels' ? ': only items show label chips' : ''}. It is kept as metadata.`,
    'NL.W0707': (a: { value: string; count: number; max: number }) =>
        `"${a.value}" has ${a.count} footnotes, but the chart shows at most ${a.max} numbers on one entity: it draws the first two and "+", and only the footnote panel lists the rest. Merge some of them.`,
    'NL.W0708': (a: { key: string; entityType: string }) =>
        `"${a.key}:none" on "default ${a.entityType}" sets nothing: an entity without ${a.key}: already has none. Remove it.`,
    'NL.W0709': (a: { key: string; value: string; owner: string; type: string }) =>
        `${a.key}:${a.value} on ${a.owner} names ${a.type} "${a.value}", which nothing schedules against, so the ${a.key}: has no effect and the exports leave it out. Name an item, group, parallel, swimlane, milestone, anchor or wave, or a date.`,

    'NL.W0710': (a: { value: string; type: string }) =>
        `Footnote "on:" names ${a.type} "${a.value}", which has no place on the chart for the footnote number, so the footnote is not attached to it. The footnote's other targets stand.`,
    'NL.W0711': (a: { key: 'after' | 'before'; ref: string; name: string; type: string }) =>
        `${a.key}:${a.ref} on a break of "${a.name}" names ${a.type} "${a.ref}", which nothing schedules against, so that term has no effect and the break reads its other terms.`,

    'NL.W0712': () =>
        'shadow:soft now draws as subtle: the soft shadow is gone, and the rest of the style stands. Write shadow:subtle to say so.',

    // Waves
    'NL.E1100': (a: E1100Args) =>
        `Wave ${
            a.title === undefined ? `on line ${a.line}` : `"${a.title}"`
        } needs an explicit identifier so work can reference it with wave:<id>, e.g. wave build "Build".`,
    'NL.E1101': (a: E1101Args) => {
        switch (a.reason) {
            case 'list':
                return `"wave:" takes exactly one wave id; an item belongs to at most one wave. Got "${a.value}".`;
            case 'unknown':
                return `Wave "${a.value}" is not declared. Declared waves: ${
                    a.declared.length > 0 ? a.declared.join(', ') : 'none'
                }. Add "wave ${a.value}" above the first swimlane that uses it.${suggestionText(a.suggestion)}`;
            case 'forward':
                return `Wave "${a.value}" is used before its declaration on line ${a.line}. Declare waves above the swimlanes that use them.`;
            case 'not-a-wave':
                return `"wave:" must name a wave, but "${a.value}" is ${KIND_WITH_ARTICLE[a.kind]}.${suggestionText(a.suggestion)}`;
        }
    },
    'NL.E1102': (a: E1102Args) =>
        `${capitalize(entityText(a.entity))} has wave:${a.wave}, but its enclosing ${entityText(a.container, false)} has wave:${a.containerWave}. A container's wave applies to everything inside it; remove one of the two wave: properties.`,
    'NL.E1103': (a: E1103Args) => {
        switch (a.reason) {
            case 'sequence': {
                const many = a.items.length > 1;
                const items = `${many ? 'Items' : 'Item'} ${a.items.map((n) => `"${n}"`).join(', ')} (wave "${a.itemWave}")`;
                const ref = typeof a.ref === 'string' ? `"${a.ref}"` : flowText(a.ref);
                return `${items} ${many ? 'come' : 'comes'} after ${ref} (wave "${a.refWave}") in ${flowText(a.flow)}. Work in a lane or group runs in order, so it must also be ordered by wave: move ${ref} below "${a.last}", or change their waves.`;
            }
            case 'join':
                return `Item "${a.name}" (wave "${a.wave}") comes after ${flowText(a.block)} in ${flowText(a.flow)}, and that block cannot end before its track "${a.track}" (wave "${a.trackWave}") does. Move "${a.name}" above the block or into a track of its own, or change one of their waves.`;
            case 'after-item':
                return a.container
                    ? `${containerSubject(a.container)} has after:${a.refId}, but ${a.refLastWork === undefined ? `"${a.ref}" is` : `swimlane "${a.ref}" ends with "${a.refLastWork}", which is`} in later wave "${a.refWave}". Wave "${a.refWave}" cannot start until wave "${a.wave}" ends, so "${a.name}" (wave "${a.wave}") inside it could never start: move "${a.name}" to wave "${a.refWave}" or later, or remove the after:.`
                    : `Item "${a.name}" (wave "${a.wave}") has after:${a.refId}, but ${a.refLastWork === undefined ? `"${a.ref}" is` : `swimlane "${a.ref}" ends with "${a.refLastWork}", which is`} in later wave "${a.refWave}". Wave "${a.refWave}" cannot start until wave "${a.wave}" ends, so "${a.name}" could never start: move it to wave "${a.refWave}" or later, or remove the after:.`;
            case 'after-wave':
                return a.container
                    ? `${containerSubject(a.container)} (wave "${a.wave}") has after:${a.refId}, but work cannot wait for the end of its own wave or a later one. Use an earlier wave, or move the ${a.container.kind} to a later wave.`
                    : `Item "${a.name}" (wave "${a.wave}") has after:${a.refId}, but work cannot wait for the end of its own wave or a later one. Use an earlier wave, or move "${a.name}" to a later wave.`;
            case 'chain':
                return `Item "${a.name}" (wave "${a.wave}") could never start: through ${a.chain.join(' → ')}, it waits for work that cannot start until wave "${a.wave}" has ended. Move "${a.name}" to a later wave, or break the chain.`;
        }
    },
    'NL.E1104': (a: E1104Args) => {
        switch (a.reason) {
            case 'swimlane':
                return `"wave:" is not allowed on swimlane "${a.name}": a swimlane spans every wave. Put wave: on its items, or wrap them in "group wave:${a.value}".`;
            case 'milestone':
                return `"wave:" is not allowed on milestone "${a.name}". To place a milestone at the end of a wave, use after:${a.value}.`;
            case 'other':
                return `"wave:" is not allowed on ${KIND_NOUN[a.type]} "${a.name}"; only item, group, and parallel can belong to a wave.`;
        }
    },
    'NL.E1105': (a: E1105Args) =>
        a.reason === 'before'
            ? `"before:" is not allowed on wave "${a.name}". A wave's end comes from its items; to give a wave a deadline, add a dated milestone: milestone ${a.name}-due date:<YYYY-MM-DD> after:${a.name}.`
            : `"${a.key}:" is not allowed on wave "${a.name}". A wave's span comes from its items; only after: (an anchor, a dated milestone, or one ISO date) can hold back a wave's start.`,
    'NL.E1106': (a: E1106Args) =>
        `Wave "${a.name}" has after:${a.ref}, but "${a.ref}" is ${KIND_WITH_ARTICLE[a.kind]}. A wave's after: accepts only anchors, dated milestones, or one ISO date; to make a wave wait for work, put that work in an earlier wave.`,

    // Breaks
    'NL.E1200': (a: E1200Args) => {
        switch (a.reason) {
            case 'too-few':
                return `A break needs exactly two of after:, before: and duration: to fix its window; this one has ${a.count}. Add ${
                    a.count === 0 ? 'two' : 'one'
                } of ${orList(a.missing.map((k) => `${k}:`))}.`;
            case 'too-many':
                return 'A break takes exactly two of after:, before: and duration:; this one has all three. Remove one: two already fix the window.';
            case 'repeated':
                return `A break takes each of after:, before: and duration: at most once; this one repeats ${a.key}:. Remove the extra ${a.key}:.`;
        }
    },
    'NL.E1201': (a: E1201Args) => {
        switch (a.reason) {
            case 'size':
                return '"size:" is not allowed on a break: a pause has no effort. Keep the work on the item and give the pause a length with duration:.';
            case 'wave':
                return '"wave:" is not allowed on a break. To resume in a later wave, use before:<wave>: the pause ends when that wave opens.';
            case 'other':
                return `"${a.key}:" is not allowed on a break; only after:, before: and duration: describe a pause.`;
        }
    },
    'NL.E1202': (a: E1202Args) =>
        a.reason === 'two-splits'
            ? `after:${a.a} and before:${a.b} are both offsets into the item's work, so they name two split points. Give one a date, an anchor, a milestone or a wave, or use duration:.`
            : `before:${a.a} and after:${a.b} both say when the pause starts. Pair before:<offset> with duration:, or after:<reference> with before:<reference>.`,
    'NL.E1203': (a: E1203Args) => {
        const reason = {
            zero: 'a pause or offset must be longer than zero',
            percent: 'a percent must be above 0% and at most 100%',
            list: 'an offset cannot be one element of a list',
            'duration-list': 'a duration is a single value, not a list',
        }[a.reason];
        return `${a.value} is not a valid break ${a.key}: ${reason}.`;
    },
    'NL.E1204': (a: E1204Args) => {
        switch (a.reason) {
            case 'not-later':
                return `Break on "${a.name}" names wave "${a.value}", but the work before it is in wave "${a.current}". Name a later wave, or remove the wave from before:.`;
            case 'after-wave':
                return `after:${a.value} on a break of "${a.name}" is not allowed because "${a.name}" is in wave "${a.wave}". Use an offset such as after:2w.`;
            case 'container-wave': {
                const container: Record<BreakContainerKind, string> = {
                    group: 'group',
                    parallel: 'parallel block',
                };
                return `Break on "${a.name}" names wave "${a.value}", but "${a.name}" takes wave "${a.wave}" from its enclosing ${container[a.container]}. Put wave: on the item instead of the ${container[a.container]}.`;
            }
        }
    },
    'NL.E1205': (a: E1205Args) =>
        a.reason === 'floating-milestone'
            ? `${a.key}:${a.ref} on a break of "${a.name}" refers to milestone "${a.ref}", which has no date. Floating milestones are placed after all work, so a break cannot read when it happens. Use a dated milestone, an anchor, a date or a wave.`
            : a.reason === 'not-schedulable'
              ? `${a.key}:${a.ref} on a break of "${a.name}" names ${a.type} "${a.ref}", which nothing schedules against, so the break cannot read when it happens. Use an item, group, parallel, swimlane, milestone, anchor or wave, or a date.`
              : `before:${a.ref} on a break of "${a.name}" refers to "${a.ref}", which contains "${a.name}". It starts no later than "${a.name}", so the pause would end before it began. Use a date, an anchor, a milestone, a wave or work outside "${a.ref}".`,

    // Layout warnings
    'NL.W1000': (a: { date: string; start: string; end: string }) =>
        `Now-line date ${a.date} is outside the roadmap window (${a.start} – ${a.end}); it will not be drawn.`,

    'NL.W1002': (a: W1002Args) =>
        `Wave barriers did not settle after ${a.passes} layout passes, so the drawn schedule may not respect the wave order. The roadmap probably has an ordering conflict that validation did not catch.`,

    // Wave warnings
    'NL.W1100': (a: W1100Args) => {
        const owner = ownerText(a);
        return a.reason === 'item'
            ? `before:${a.ref} on ${owner} can never be met: ${owner} is in wave "${a.wave}", which cannot start until "${a.ref}" (wave "${a.refWave}") has finished. The overrun will be painted.`
            : `before:${a.ref} on ${owner} can never be met: ${owner} is in wave "${a.wave}", which cannot finish before wave "${a.ref}" starts. The overrun will be painted.`;
    },
    'NL.W1101': (a: W1101Args) =>
        a.reason === 'milestone-declared-later'
            ? `after:${a.ref} on milestone "${a.name}" refers to milestone "${a.ref}", which has no date and is declared after it. Layout resolves milestones in declaration order, so it ignores this after:. Declare "${a.ref}" before "${a.name}".`
            : `${a.key}:${a.ref} on ${ownerText(a)} refers to milestone "${a.ref}", which has no date. Floating milestones are placed after all work, so layout ignores this ${a.key}:. Reference the milestone's predecessors or a wave instead.`,

    // Layout insights (informational)
    'NL.I1000': (a: { name: string }) =>
        `Title on item "${a.name}" is wider than its bar at this scale; it rendered to the right of the bar.`,
    'NL.I1001': (a: { name: string }) =>
        `Label chips on item "${a.name}" did not fit inside the bar; they rendered in a spill column to the right.`,
    'NL.I1002': (a: { name: string }) =>
        `Item "${a.name}" is too narrow to show its marker at this scale; decorations spilled beside the bar.`,
    'NL.I1003': (a: {
        name: string;
        anchor?: string;
        kind?: 'group' | 'parallel' | 'swimlane';
    }) => {
        const noun =
            a.kind === 'group'
                ? 'Group'
                : a.kind === 'parallel'
                  ? 'Parallel'
                  : a.kind === 'swimlane'
                    ? 'Swimlane'
                    : 'Item';
        return a.anchor
            ? `${noun} "${a.name}" extends past its "before:" anchor "${a.anchor}".`
            : `${noun} "${a.name}" extends past its "before:" anchor.`;
    },
    'NL.I1004': (a: { lane: string; rows: number }) =>
        `Swimlane "${a.lane}" packed into ${a.rows} rows to avoid overlap.`,
    'NL.I1005': (a: { lane: string }) =>
        `Swimlane "${a.lane}" is over capacity in one or more periods (red utilization band).`,
    'NL.I1006': (a: I1006Args) =>
        a.names.length === 1
            ? `Wave "${a.names[0]}" won't be displayed: it has no items assigned.`
            : `Waves ${namesAndText(a.names)} won't be displayed: they have no items assigned.`,
    'NL.I1007': (a: I1007Args) =>
        `Milestone "${a.name}" (${a.date}) is overrun: wave "${a.wave}" ends ${a.end}.`,
    'NL.I1008': (a: I1008Args) =>
        `Item "${a.name}" is pinned to ${a.pin} (${a.key}:), a non-working day; it starts on ${a.start}.`,
    'NL.I1009': (a: I1009Args) =>
        a.slot === 'header'
            ? `attribution-position: header has no room: the roadmap has no header card and the top-left corner is too small; the "Powered by nowline" mark draws at the bottom instead.`
            : a.pages
              ? `attribution-position: swimlane has no room in the last swimlane on ${pagesText(a.pages)}; the "Powered by nowline" mark draws at the bottom of every page.`
              : `attribution-position: swimlane has no room under the last swimlane's tab; the "Powered by nowline" mark draws at the bottom instead.`,
};
