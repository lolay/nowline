// `default` line checks and the hidden timeline strip warning NL.W0704
// (specs/core-ast-utilities.md §3.6). Moved out of nowline-validator.ts as-is; the class
// forwards one method per check.

import type { AstNode, ValidationAcceptor } from 'langium';
import { AstUtils } from 'langium';
import type {
    DefaultDeclaration,
    DefaultEntityType,
    EntityProperty,
    NowlineFile,
    StyleDeclaration,
    StyleProperty,
} from '../../generated/ast.js';
import { isDefaultDeclaration, isStyleDeclaration } from '../../generated/ast.js';
import { propKey } from '../../util/props.js';
import { isUnsetProp } from '../default-props.js';
import { styleLayers } from '../style-chain.js';
import { defaultBannedMessage, describeNode, suggestKey } from '../validator-utils.js';
import { HIDE_PARTS_BY_ENTITY } from '../value-tables.js';
import { acceptTr } from './support.js';
import {
    DEFAULT_APPLIED_KEYS,
    DEFAULT_BANNED,
    DEFAULT_ENTITY_AST_TYPES,
    DEFAULT_ENTITY_TYPES,
    ENTITY_DRAWN_STYLE_KEYS,
    ENTITY_KNOWN_PROPS,
    ROADMAP_ONLY_STYLE_KEYS,
    STYLE_PROP_KEYS,
    UNIVERSAL_ENTITY_PROPS,
} from './tables.js';

// --- Defaults rules 21-23: entity-type whitelist, duplicate-per-entity, banned props ---
// Plus rule 20's style keys the entity does not draw (NL.W0703): the
// roadmap-only keys on another entity's default, every key outside
// `ENTITY_DRAWN_STYLE_KEYS` on `default anchor|milestone|footnote`, and the
// keys a `style:` there sets that the entity does not draw. Also keys the
// entity does not know (NL.W0700) and keys it knows that a default does not
// apply (NL.W0706, rule 16b).
export function checkDefaultDeclaration(
    decl: DefaultDeclaration,
    accept: ValidationAcceptor,
): void {
    if (!DEFAULT_ENTITY_TYPES.has(decl.entityType)) {
        accept(
            'error',
            `"${decl.entityType}" is not a supported entity type for default. Allowed: ${[...DEFAULT_ENTITY_TYPES].join(', ')}.`,
            { node: decl, property: 'entityType' },
        );
        return;
    }

    // Duplicate default <entity> within the same file.
    const file = decl.$container;
    let firstIdx = -1;
    for (let i = 0; i < file.configEntries.length; i++) {
        const other = file.configEntries[i];
        if (isDefaultDeclaration(other) && other.entityType === decl.entityType) {
            if (firstIdx < 0) {
                firstIdx = i;
            } else if (other === decl) {
                accept(
                    'error',
                    `Duplicate "default ${decl.entityType}" declaration. Only one is allowed per entity type per file.`,
                    { node: decl },
                );
                break;
            }
        }
    }

    const banned = DEFAULT_BANNED[decl.entityType];
    if (banned) {
        for (const prop of decl.properties) {
            const key = propKey(prop);
            if (banned.has(key)) {
                accept('warning', defaultBannedMessage(key, decl.entityType), { node: prop });
            }
        }
    }

    checkDefaultKeys(decl, banned, accept);

    // `hide:` draws nothing on an entity with no `hide:` parts. The parts
    // themselves are checked with the value (`checkHideValue`), and the
    // entities in `ENTITY_DRAWN_STYLE_KEYS` by the undrawn-key check below.
    if (
        !(decl.entityType in HIDE_PARTS_BY_ENTITY) &&
        ENTITY_DRAWN_STYLE_KEYS[decl.entityType] === undefined
    ) {
        for (const prop of decl.properties) {
            const key = propKey(prop);
            if (key === 'hide') {
                acceptTr(accept, 'warning', { node: prop, property: 'key' }, 'NL.W0703', {
                    key,
                    entityType: decl.entityType,
                });
            }
        }
    }

    if (decl.entityType !== 'roadmap') {
        const drawn = ENTITY_DRAWN_STYLE_KEYS[decl.entityType];
        for (const prop of decl.properties) {
            const key = propKey(prop);
            const roadmapOnly = ROADMAP_ONLY_STYLE_KEYS.has(key);
            const undrawn = drawn !== undefined && STYLE_PROP_KEYS.has(key) && !drawn.has(key);
            if (roadmapOnly || undrawn) {
                acceptTr(accept, 'warning', { node: prop, property: 'key' }, 'NL.W0703', {
                    key,
                    entityType: decl.entityType,
                    ...(roadmapOnly ? { roadmapOnly: true } : {}),
                });
            }
        }
        if (drawn !== undefined) {
            checkStyleReferenceDrawn(
                decl.properties,
                decl.entityType,
                `"default ${decl.entityType}"`,
                localStyles(decl.$container),
                accept,
            );
        }
    }
}

// The entity keyword of each declaration `ENTITY_DRAWN_STYLE_KEYS` covers.
const DRAWN_KEY_ENTITY: Readonly<Record<string, string>> = {
    PersonDeclaration: 'person',
    TeamDeclaration: 'team',
    SizeDeclaration: 'size',
    StatusDeclaration: 'status',
    AnchorDeclaration: 'anchor',
    MilestoneDeclaration: 'milestone',
    FootnoteDeclaration: 'footnote',
};

// --- Rule 20: a `style:` naming keys the entity does not draw (NL.W0703) ---
// On a person, team, size, status, anchor, milestone or footnote, the
// warning sits on the `style:` key and names every key the style sets that
// the entity does not draw (`ENTITY_DRAWN_STYLE_KEYS`). The style block
// itself is not checked: one block can serve entities that draw the key. A
// style this file does not declare (one from an include) stays silent.
export function checkStyleReferencesDrawn(file: NowlineFile, accept: ValidationAcceptor): void {
    const styles = localStyles(file);
    for (const node of AstUtils.streamAllContents(file)) {
        const entityType = DRAWN_KEY_ENTITY[node.$type];
        if (entityType === undefined) continue;
        const decl = node as AstNode & {
            properties: EntityProperty[];
            name?: string;
            title?: string;
        };
        checkStyleReferenceDrawn(decl.properties, entityType, describeNode(decl), styles, accept);
    }
}

function checkStyleReferenceDrawn(
    props: readonly EntityProperty[],
    entityType: string,
    entity: string,
    styles: ReadonlyMap<string, StyleDeclaration>,
    accept: ValidationAcceptor,
): void {
    const drawn = ENTITY_DRAWN_STYLE_KEYS[entityType];
    if (drawn === undefined) return;
    const prop = props.find((p) => propKey(p) === 'style');
    const styleId = prop?.value;
    if (!prop || !styleId) return;
    const style = styles.get(styleId);
    if (!style) return;
    const keys: string[] = [];
    for (const sp of style.properties) {
        const key = propKey(sp);
        if (STYLE_PROP_KEYS.has(key) && !drawn.has(key) && !keys.includes(key)) keys.push(key);
    }
    if (keys.length === 0) return;
    acceptTr(accept, 'warning', { node: prop, property: 'key' }, 'NL.W0703', {
        key: keys[0],
        entityType,
        style: styleId,
        keys,
        entity,
    });
}

// The file's own style declarations, the first of each id winning.
function localStyles(file: NowlineFile): Map<string, StyleDeclaration> {
    const styles = new Map<string, StyleDeclaration>();
    for (const entry of file.configEntries) {
        if (isStyleDeclaration(entry) && entry.name && !styles.has(entry.name)) {
            styles.set(entry.name, entry);
        }
    }
    return styles;
}

// Every key on a default line that is not a style key and not banned:
// unknown to the entity is NL.W0700, as on the entity's own line; accepted
// by the entity but not applied from a default (DEFAULT_APPLIED_KEYS) is
// kept as metadata, NL.W0706. `none` (or `[]`) on an unsettable key sets
// nothing, NL.W0708.
function checkDefaultKeys(
    decl: DefaultDeclaration,
    banned: ReadonlySet<string> | undefined,
    accept: ValidationAcceptor,
): void {
    const entityType = decl.entityType as DefaultEntityType;
    const known = ENTITY_KNOWN_PROPS[DEFAULT_ENTITY_AST_TYPES[entityType]];
    const applied = DEFAULT_APPLIED_KEYS[entityType];
    if (!known || !applied) return;
    const where = `"default ${entityType}"`;
    for (const prop of decl.properties) {
        const key = propKey(prop);
        if (banned?.has(key)) continue;
        if (key === 'style' || STYLE_PROP_KEYS.has(key)) continue;
        // `wave` belongs to the wave rules (NL.W0702 or the ban), and
        // `utilization-*` off a swimlane default is already an error.
        if (key === 'wave') continue;
        if (UTILIZATION_KEYS.has(key) && entityType !== 'swimlane') continue;
        if (!known.has(key) && !UNIVERSAL_ENTITY_PROPS.has(key)) {
            // The entity's keys first, as on its own line; a style key only
            // for a one-letter slip, so `foo` doesn't suggest `fg`.
            const suggested =
                suggestKey(key, [...known, ...UNIVERSAL_ENTITY_PROPS]) ??
                suggestKey(key, STYLE_PROP_KEYS, 1) ??
                '';
            acceptTr(accept, 'warning', { node: prop, property: 'key' }, 'NL.W0700', {
                key,
                entity: where,
                suggested,
            });
            continue;
        }
        // A default that unsets applies nothing: the entity is unset anyway.
        if (isUnsetProp(prop)) {
            acceptTr(accept, 'warning', { node: prop, property: 'value' }, 'NL.W0708', {
                key,
                entityType,
            });
            continue;
        }
        if (applied.has(key)) continue;
        acceptTr(accept, 'warning', { node: prop, property: 'key' }, 'NL.W0706', {
            key,
            entity: entityType,
            isDefault: true,
        });
    }
}

const UTILIZATION_KEYS: ReadonlySet<string> = new Set([
    'utilization-warn-at',
    'utilization-over-at',
]);

// --- Rule 20: header-height:none hides the timeline-position strips (NL.W0704) ---
// `none` drops every date strip, so `timeline-position:bottom|both` draws
// nothing. Walks the roadmap's style chain (core's `styleLayers`, the one
// @nowline/layout's resolveStyle applies): `default roadmap` (its `style:`
// block, then its own keys), then the roadmap's own `style:`, a later key
// winning. Labels on the roadmap line do not style it. A style this file does
// not declare (one from an include) could reset either key, so the check
// stays silent then.
export function checkHiddenTimelineStrip(file: NowlineFile, accept: ValidationAcceptor): void {
    const roadmap = file.roadmapDecl;
    if (!roadmap) return;

    // File-local sources, first declaration of each id wins.
    const styles = new Map<string, StyleDeclaration>();
    const defaults = new Map<string, DefaultDeclaration>();
    for (const entry of file.configEntries) {
        if (isStyleDeclaration(entry) && entry.name && !styles.has(entry.name)) {
            styles.set(entry.name, entry);
        } else if (isDefaultDeclaration(entry) && entry.entityType === 'roadmap') {
            if (!defaults.has('roadmap')) defaults.set('roadmap', entry);
        }
    }

    let headerHeight: EntityProperty | StyleProperty | undefined;
    let position: EntityProperty | StyleProperty | undefined;
    const apply = (props: ReadonlyArray<EntityProperty | StyleProperty>): void => {
        for (const prop of props) {
            const key = propKey(prop);
            if (key === 'header-height') headerHeight = prop;
            else if (key === 'timeline-position') position = prop;
        }
    };
    for (const layer of styleLayers('roadmap', roadmap.properties, { styles, defaults })) {
        switch (layer.level) {
            case 'default':
                apply(layer.props);
                break;
            // A style this file does not declare (an include may): the
            // outcome is unknown, so stay silent.
            default:
                if (!layer.decl) return;
                apply(layer.decl.properties);
        }
    }

    if (headerHeight?.value !== 'none') return;
    if (position?.value !== 'bottom' && position?.value !== 'both') return;
    acceptTr(accept, 'warning', { node: position, property: 'value' }, 'NL.W0704', {
        position: position.value,
    });
}
