// Property value checks (the NL.E04xx and NL.E08xx value errors, and the
// uncoded capacity and utilization ones). One definition for the validator, which
// runs it on the file it validates, and the include resolver, which runs it on
// every included file (an included file is parsed without validation). A leaf
// module: it imports no validator code, so the resolver can load it.

import type { AstNode, ValidationAcceptor } from 'langium';
import type {
    EntityProperty,
    NonWorkingDeclaration,
    StyleProperty,
    WorkingDeclaration,
} from '../generated/ast.js';
import {
    isBreakDeclaration,
    isDefaultDeclaration,
    isItemDeclaration,
    isSwimlaneDeclaration,
} from '../generated/ast.js';
import { isAllowedLink } from '../util/allowed-link.js';
import { isRealIsoDate, propKey } from '../util/props.js';
import { acceptTr } from './accept-tr.js';
import { isBreakKey } from './break-values.js';
import { classifyCalendarDeclaration } from './calendar-declarations.js';
import { isUnsetProp } from './default-props.js';
import { isColorReference } from './include-colors.js';
import { isIgnoredRawStyleProp } from './raw-style.js';
import { describeNode } from './validator-utils.js';
import {
    CALENDAR_MODES as CALENDAR_MODE_LIST,
    COLOR_NAMES as COLOR_NAME_LIST,
    DURATION_RE,
    HEX_COLOR_RE,
    HIDE_ENTITY_AST_TYPES,
    HIDE_PARTS as HIDE_PART_LIST,
    HIDE_PARTS_BY_ENTITY,
    NON_WORKING_DISPLAYS,
    PERCENTAGE_RE,
    POSITIVE_DECIMAL_FRACTION_RE,
    POSITIVE_INTEGER_RE,
    POSITIVE_NUMBER_RE,
    POSITIVE_PERCENT_RE,
    STYLE_PROP_ENUMS as STYLE_PROP_ENUM_LISTS,
    STYLE_PROP_KEYS as STYLE_PROP_KEY_LIST,
    UNSET_VALUE,
    UNSETTABLE_KEYS,
    UTILIZATION_NONE,
} from './value-tables.js';
import { isWaveBannedProperty } from './waves.js';

// The vocabularies come from value-tables.ts, held as sets for the membership
// checks below.
const STYLE_PROP_KEYS: ReadonlySet<string> = new Set(STYLE_PROP_KEY_LIST);
const NON_WORKING_VALUES: ReadonlySet<string> = new Set(NON_WORKING_DISPLAYS);
const COLOR_NAMES: ReadonlySet<string> = new Set(COLOR_NAME_LIST);
const CALENDAR_MODES: ReadonlySet<string> = new Set(CALENDAR_MODE_LIST);
const HIDE_PARTS: ReadonlySet<string> = new Set(HIDE_PART_LIST);
const HIDE_ALLOWED = [UNSET_VALUE, ...HIDE_PART_LIST].join(', ');
const STYLE_PROP_ENUMS: Record<string, ReadonlySet<string>> = Object.fromEntries(
    Object.entries(STYLE_PROP_ENUM_LISTS).map(([key, values]) => [key, new Set(values)]),
);

const isIdentifier = (val: string): boolean => /^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(val);

// --- Property value validation (general) ---
export function checkPropertyValues(prop: EntityProperty, accept: ValidationAcceptor): void {
    // A key a wave may not take is NL.E1105 only (checkWaveDeclarations).
    if (isWaveBannedProperty(prop)) return;
    const key = propKey(prop);
    // A key a break may not take is NL.E1201 only (evaluateBreaks); `duration:`
    // keeps the duration-pattern check, and after:/before: need no value check here.
    if (isBreakDeclaration(prop.$container) && !isBreakKey(key)) return;
    const val = prop.value;
    const vals = prop.values;
    const allValues = val ? [val] : vals;

    // An empty list parses so `labels:[]` can unset `labels:`; on any key
    // `[]` doesn't unset it needs an element (NL.E0408).
    if (val === undefined && vals.length === 0 && !UNSETTABLE_KEYS.includes(key)) {
        acceptTr(accept, 'warning', { node: prop }, 'NL.E0408', { key });
        return;
    }

    // `none` (or `[]`) unsets the key (specs/dsl.md § Defaults, Unsetting a
    // key): valid wherever the key is. Inside a list it is NL.E0415.
    if (UNSETTABLE_KEYS.includes(key)) {
        if (isUnsetProp(prop)) return;
        if (vals.includes(UNSET_VALUE)) {
            acceptTr(accept, 'error', { node: prop, property: 'values' }, 'NL.E0415', { key });
            return;
        }
    }

    switch (key) {
        case 'status':
            // Forward/resolution validated at file scope (checkForwardReferences).
            break;

        case 'duration':
            // `duration:` is literal-only — no alias lookup. Authors who
            // want a named alias use `size:NAME` instead, which resolves
            // to the size's `effort:` (and divides by `capacity:` at
            // layout time, m5).
            if (val && !DURATION_RE.test(val)) {
                acceptTr(accept, 'error', { node: prop, property: 'value' }, 'NL.E0400', {
                    value: val,
                });
            }
            break;

        case 'size':
            if (val && !isIdentifier(val)) {
                acceptTr(accept, 'error', { node: prop, property: 'value' }, 'NL.E0401', {
                    value: val,
                });
            }
            break;

        case 'effort':
            if (val && !DURATION_RE.test(val)) {
                acceptTr(accept, 'error', { node: prop, property: 'value' }, 'NL.E0402', {
                    value: val,
                });
            }
            break;

        case 'remaining': {
            // Accepts either a percent (`30%`, validated 0-100) or a
            // single-engineer effort literal (`1w`, `0.5d`). The literal
            // form is normalized to a percent at layout time using the
            // item's resolved total effort (m5); overflow there emits a
            // soft warning and clamps the rendered bar to 100%.
            if (val) {
                if (PERCENTAGE_RE.test(val)) {
                    const pct = parseFloat(val);
                    if (pct < 0 || pct > 100) {
                        acceptTr(accept, 'error', { node: prop, property: 'value' }, 'NL.E0404', {
                            value: val,
                        });
                    }
                } else if (!DURATION_RE.test(val)) {
                    acceptTr(accept, 'error', { node: prop, property: 'value' }, 'NL.E0403', {
                        value: val,
                    });
                }
            }
            break;
        }

        case 'date':
        case 'start':
        case 'end':
            // A date must name a real calendar day: `Date` would roll `2026-02-30`
            // over to March 2, and layout reads an impossible day as no date.
            if (val && !isRealIsoDate(val)) {
                acceptTr(accept, 'error', { node: prop, property: 'value' }, 'NL.E0405', {
                    key,
                    value: val,
                });
            }
            break;

        case 'scale':
            if (val && !DURATION_RE.test(val)) {
                acceptTr(accept, 'error', { node: prop, property: 'value' }, 'NL.E0406', {
                    value: val,
                });
            }
            break;

        case 'link':
            if (val && !isAllowedLink(val)) {
                acceptTr(accept, 'error', { node: prop, property: 'value' }, 'NL.E0414', {
                    value: val,
                });
            }
            break;

        case 'calendar':
            if (val && !CALENDAR_MODES.has(val)) {
                acceptTr(accept, 'error', { node: prop, property: 'value' }, 'NL.E0407', {
                    value: val,
                });
            }
            break;

        case 'on':
        case 'after':
        case 'before':
            if (allValues.length === 0) {
                acceptTr(accept, 'error', { node: prop }, 'NL.E0408', { key });
            }
            break;

        case 'capacity': {
            if (!val) break;
            const parent = prop.$container;
            const parentKind = capacityParentKind(parent);
            // Parallel/group ban is reported by checkNoComputedProperties; skip here.
            if (parentKind === 'invalid') break;
            if (parentKind === 'lane') {
                if (!POSITIVE_NUMBER_RE.test(val) || parseFloat(val) <= 0) {
                    accept(
                        'error',
                        `Invalid swimlane capacity "${val}". Use a positive integer (e.g. capacity:5) or decimal (e.g. capacity:1.5). Percent literals are not allowed on swimlanes.`,
                        { node: prop, property: 'value' },
                    );
                }
            } else {
                if (POSITIVE_PERCENT_RE.test(val)) {
                    const pct = parseFloat(val);
                    if (pct <= 0) {
                        accept('error', `Item capacity "${val}" must be positive.`, {
                            node: prop,
                            property: 'value',
                        });
                    }
                } else if (POSITIVE_NUMBER_RE.test(val)) {
                    if (parseFloat(val) <= 0) {
                        accept('error', `Item capacity "${val}" must be positive.`, {
                            node: prop,
                            property: 'value',
                        });
                    }
                } else {
                    accept(
                        'error',
                        `Invalid item capacity "${val}". Use a positive integer (capacity:2), decimal (capacity:0.5), or percent literal (capacity:50%).`,
                        { node: prop, property: 'value' },
                    );
                }
            }
            break;
        }

        case 'overcapacity': {
            // Removed in m9. Suppression is now expressed via
            // `utilization-warn-at:none` / `utilization-over-at:none`
            // (see specs/dsl.md § Capacity → Utilization thresholds).
            accept(
                'error',
                `"overcapacity:" was removed. Use "utilization-over-at:none" (and/or "utilization-warn-at:none") to suppress the lane utilization underline.`,
                { node: prop },
            );
            break;
        }

        case 'utilization-warn-at':
        case 'utilization-over-at': {
            if (!val) break;
            if (!isUtilizationAllowedHere(prop.$container)) {
                accept('error', `"${key}:" is only valid on "swimlane" or "default swimlane".`, {
                    node: prop,
                });
                break;
            }
            if (val === UTILIZATION_NONE) break;
            if (POSITIVE_PERCENT_RE.test(val)) {
                if (parseFloat(val) <= 0) {
                    accept('error', `${key} value "${val}" must be positive.`, {
                        node: prop,
                        property: 'value',
                    });
                }
                break;
            }
            // Decimals must include the dot to read as fractions; bare
            // integers are ambiguous (`80` could mean 80% or 8000% as a
            // fraction) so we reject them with a hint to disambiguate.
            if (POSITIVE_DECIMAL_FRACTION_RE.test(val)) {
                if (parseFloat(val) <= 0) {
                    accept('error', `${key} value "${val}" must be positive.`, {
                        node: prop,
                        property: 'value',
                    });
                }
                break;
            }
            if (POSITIVE_INTEGER_RE.test(val)) {
                accept(
                    'error',
                    `Ambiguous ${key} value "${val}". Use the percent form ("${val}%") or the decimal-fraction form ("0.${val}") to make the intent explicit.`,
                    { node: prop, property: 'value' },
                );
                break;
            }
            accept(
                'error',
                `Invalid ${key} value "${val}". Use a positive percent (e.g. 80%), a positive decimal fraction (e.g. 0.8), or "none" to opt out.`,
                { node: prop, property: 'value' },
            );
            break;
        }

        case 'capacity-icon':
            // Value-form rule (built-in / symbol id / string literal) and
            // forward-reference rule are enforced together by
            // checkSymbolReferences at file scope so style blocks and
            // default-declaration property positions share one code path.
            break;

        case 'icon':
            // Same handling as capacity-icon.
            break;

        case 'hide':
            // Raw on a milestone, anchor or other non-hide entity the key is
            // Rule 20's warning alone; the value is checked where it is read.
            if (!isIgnoredRawStyleProp(prop)) checkHideValue(prop, accept);
            break;

        case 'non-working':
            // Raw on an entity line the key is Rule 20's warning alone
            // (NL.E0804, ignored); the value is checked where the key may be
            // set, on a `default` line.
            if (isDefaultDeclaration(prop.$container)) {
                checkNonWorkingValue(val, prop, accept);
            }
            break;

        default:
            // A raw style key is Rule 20's warning alone (NL.E0804, ignored):
            // an ignored key's value can't fail the run.
            if (STYLE_PROP_KEYS.has(key) && !isIgnoredRawStyleProp(prop)) {
                if (key === 'bg' || key === 'fg' || key === 'text') {
                    if (val && !isColorValue(val)) {
                        acceptTr(accept, 'error', { node: prop, property: 'value' }, 'NL.E0801', {
                            value: val,
                            key,
                        });
                    }
                } else if (key in STYLE_PROP_ENUMS) {
                    const allowed = STYLE_PROP_ENUMS[key];
                    if (val && !allowed.has(val)) {
                        acceptTr(accept, 'error', { node: prop, property: 'value' }, 'NL.E0802', {
                            value: val,
                            key,
                            allowed: [...allowed].join(', '),
                        });
                    } else {
                        checkSoftShadow(prop, accept);
                    }
                }
            }
            break;
    }
}

// --- `shadow:soft` draws as `subtle` (NL.W0712) ---
// `soft` stays a valid value, so no file breaks, but the renderer no longer
// draws its own shadow. Dropping the term is not the test here (S4): the shadow
// is still drawn, as `subtle`, which is what the warning says.
function checkSoftShadow(prop: EntityProperty | StyleProperty, accept: ValidationAcceptor): void {
    if (propKey(prop) === 'shadow' && prop.value === 'soft') {
        acceptTr(accept, 'warning', { node: prop, property: 'value' }, 'NL.W0712');
    }
}

// --- Rule 18: Style property enum values ---
// Value forms accepted by `icon:` and `capacity-icon:` (built-in identifier,
// symbol name, or inline string literal) plus forward-reference resolution are
// enforced by checkSymbolReferences at file scope so style blocks and
// `default <entity>` lines share a single code path.
export function checkStylePropertyEnum(
    prop: StyleProperty,
    accept: ValidationAcceptor,
    // The include resolver checks values only; an unknown key (NL.E0803) is the
    // validator's, as the unknown-key warnings are.
    { unknownKeys = true }: { unknownKeys?: boolean } = {},
): void {
    const key = propKey(prop);
    const val = prop.value;

    if (key === 'hide') {
        checkHideValue(prop, accept);
        return;
    }
    // Only `hide:` takes a list in a style block.
    if (val === undefined) {
        if (STYLE_PROP_KEYS.has(key)) {
            acceptTr(accept, 'error', { node: prop, property: 'values' }, 'NL.E0802', {
                value: `[${prop.values.join(', ')}]`,
                key,
                allowed: STYLE_PROP_ENUMS[key]
                    ? [...STYLE_PROP_ENUMS[key]].join(', ')
                    : 'one value',
            });
        } else if (unknownKeys) {
            acceptTr(accept, 'warning', { node: prop, property: 'key' }, 'NL.E0803', { key });
        }
        return;
    }

    if (key === 'bg' || key === 'fg' || key === 'text') {
        if (!isColorValue(val)) {
            acceptTr(accept, 'error', { node: prop, property: 'value' }, 'NL.E0801', {
                value: val,
                key,
            });
        }
    } else if (key === 'non-working') {
        checkNonWorkingValue(val, prop, accept);
    } else if (key in STYLE_PROP_ENUMS) {
        const allowed = STYLE_PROP_ENUMS[key];
        if (!allowed.has(val)) {
            acceptTr(accept, 'error', { node: prop, property: 'value' }, 'NL.E0802', {
                value: val,
                key,
                allowed: [...allowed].join(', '),
            });
        } else {
            checkSoftShadow(prop, accept);
        }
    } else if (unknownKeys && !STYLE_PROP_KEYS.has(key)) {
        acceptTr(accept, 'warning', { node: prop, property: 'key' }, 'NL.E0803', { key });
    }
}

/**
 * `hide:` on a `default` line, an entity line or in a style block: `none`
 * alone, or one or more of `HIDE_PARTS` (NL.E0802 for any other name,
 * NL.E0415 for `none` in a list, NL.E0408 for an empty list). On an entity's
 * line or its `default` line, a part that entity does not draw warns
 * (NL.W0703); a style block may be shared by entities that draw different
 * parts, so its parts are not checked against one.
 */
function checkHideValue(prop: EntityProperty | StyleProperty, accept: ValidationAcceptor): void {
    const key = propKey(prop);
    const val = prop.value;
    const drawn = hideEntity(prop);
    const checkPart = (part: string, index?: number): void => {
        if (!drawn || drawn.parts.includes(part)) return;
        acceptTr(
            accept,
            'warning',
            { node: prop, property: index === undefined ? 'value' : 'values', index },
            'NL.W0703',
            {
                key,
                entityType: drawn.entityType,
                entity: drawn.entity,
                part,
                parts: drawn.parts,
            },
        );
    };
    if (val !== undefined) {
        if (val !== UNSET_VALUE && !HIDE_PARTS.has(val)) {
            acceptTr(accept, 'error', { node: prop, property: 'value' }, 'NL.E0802', {
                value: val,
                key,
                allowed: HIDE_ALLOWED,
            });
        } else if (val !== UNSET_VALUE) {
            checkPart(val);
        }
        return;
    }
    if (prop.values.length === 0) {
        acceptTr(accept, 'warning', { node: prop }, 'NL.E0408', { key });
        return;
    }
    prop.values.forEach((value, index) => {
        if (value === UNSET_VALUE) {
            acceptTr(accept, 'error', { node: prop, property: 'values', index }, 'NL.E0415', {
                key,
            });
        } else if (!HIDE_PARTS.has(value)) {
            acceptTr(accept, 'error', { node: prop, property: 'values', index }, 'NL.E0802', {
                value,
                key,
                allowed: HIDE_ALLOWED,
            });
        } else {
            checkPart(value, index);
        }
    });
}

// The entity a `hide:` property sits on and the parts it draws, or undefined
// in a style block or on an entity that reads no `hide:` (rule 20 and
// `checkDefaultDeclaration` report those).
function hideEntity(
    prop: EntityProperty | StyleProperty,
): { entityType: string; entity: string; parts: readonly string[] } | undefined {
    const parent = prop.$container as AstNode & { name?: string; title?: string };
    const entityType = isDefaultDeclaration(parent)
        ? parent.entityType
        : HIDE_ENTITY_AST_TYPES[parent.$type];
    const parts = entityType === undefined ? undefined : HIDE_PARTS_BY_ENTITY[entityType];
    if (entityType === undefined || parts === undefined) return undefined;
    const entity = isDefaultDeclaration(parent) ? `"default ${entityType}"` : describeNode(parent);
    return { entityType, entity, parts };
}

// A color key's value: a built-in name, alias or `none`, a hex value, or the
// name of a `color` declaration. Whether a name resolves (NL.E0801 /
// NL.E0819) is checkColorReferences' job at file scope, where the file's
// colors and its includes are known.
function isColorValue(val: string): boolean {
    return COLOR_NAMES.has(val) || HEX_COLOR_RE.test(val) || isColorReference(val);
}

/** NL.E0800 unless `value` is a `non-working:` value (`hide` or `show`). */
function checkNonWorkingValue(
    value: string | undefined,
    node: EntityProperty | StyleProperty,
    accept: ValidationAcceptor,
): void {
    if (value === undefined || NON_WORKING_VALUES.has(value)) return;
    acceptTr(accept, 'error', { node, property: 'value' }, 'NL.E0800', { value });
}

type CapacityParentKind = 'lane' | 'item' | 'invalid';

function capacityParentKind(parent: AstNode | undefined): CapacityParentKind {
    if (!parent) return 'invalid';
    if (isSwimlaneDeclaration(parent)) return 'lane';
    if (isItemDeclaration(parent)) return 'item';
    if (isDefaultDeclaration(parent)) {
        return parent.entityType === 'swimlane' ? 'lane' : 'item';
    }
    return 'invalid';
}

function isUtilizationAllowedHere(parent: AstNode | undefined): boolean {
    if (!parent) return false;
    if (isSwimlaneDeclaration(parent)) return true;
    if (isDefaultDeclaration(parent) && parent.entityType === 'swimlane') return true;
    return false;
}

/**
 * NL.E0405 on each element of a `non-working` / `working` declaration's
 * `date:` list, and on a one-element `start:` / `end:` bracket:
 * `checkPropertyValues` reads a scalar `value` only, so these elements are
 * checked here. The declaration's shape rules (NL.E0900 to NL.E0905) are the
 * validator's alone.
 */
export function calendarDateValues(
    decl: NonWorkingDeclaration | WorkingDeclaration,
    accept: ValidationAcceptor,
): void {
    const { own } = classifyCalendarDeclaration(decl);

    const dateProp = own.get('date');
    if (dateProp && dateProp.values.length > 0) {
        dateProp.values.forEach((value, index) => {
            if (!isRealIsoDate(value)) {
                acceptTr(
                    accept,
                    'error',
                    { node: dateProp, property: 'values', index },
                    'NL.E0405',
                    { key: 'date', value },
                );
            }
        });
    }

    for (const key of ['start', 'end'] as const) {
        const prop = own.get(key);
        if (prop && prop.values.length === 1 && !isRealIsoDate(prop.values[0])) {
            acceptTr(accept, 'error', { node: prop, property: 'values', index: 0 }, 'NL.E0405', {
                key,
                value: prop.values[0],
            });
        }
    }
}
