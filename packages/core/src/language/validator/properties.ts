// Property value, unknown key, raw style key and style enum checks
// (specs/core-ast-utilities.md §3.6). Moved out of nowline-validator.ts as-is; the class
// forwards one method per check.

import type { ValidationAcceptor } from 'langium';
import type { EntityProperty, RoadmapDeclaration } from '../../generated/ast.js';
import { propKey } from '../../util/props.js';

export { checkPropertyValues, checkStylePropertyEnum } from '../property-values.js';

import { isUnsetProp } from '../default-props.js';
import { describeNode, entityTypeLabel, suggestKey } from '../validator-utils.js';
import { isWaveBannedProperty } from '../waves.js';
import { acceptTr } from './support.js';
import {
    ENTITY_KNOWN_PROPS,
    isMetadataOnlyKey,
    STYLE_PROP_KEYS,
    suggestConcept,
    UNIVERSAL_ENTITY_PROPS,
} from './tables.js';

// --- Rule 20: Raw style properties banned on roadmap-section entities ---
export function checkNoRawStyleProperties(
    node: {
        $type: string;
        properties: EntityProperty[];
        name?: string;
        title?: string;
    },
    accept: ValidationAcceptor,
): void {
    for (const prop of node.properties) {
        const key = propKey(prop);
        if (STYLE_PROP_KEYS.has(key)) {
            acceptTr(accept, 'warning', { node: prop }, 'NL.E0804', {
                key,
                entity: describeNode(node),
            });
        }
    }
}

// Warn on property keys the runtime never reads. Severity is `warning` so a
// file that happened to render with a bogus key (e.g. `roadmap r now:2026-01-25`)
// keeps parsing — promoting to error would break files that work today even
// though the bogus key was a no-op all along.
//
// Skips:
//   - raw style keys (already an error from `checkNoRawStyleProperties`)
//   - `footnote` (already an error from `checkNoFootnoteProperty`)
//   - sizing keys on parallel/group (already an error from `checkNoComputedProperties`)
//   - `wave` on every entity (the wave rules own it: NL.W0702 with no waves,
//     NL.E1104 / NL.E1105 where it is not allowed)
//   - the keys a wave may not take (already NL.E1105)
//
// Suggests the closest known key within 2 edits when one exists; the
// `suggested` arg is also the diagnostic's structured suggestion (see
// `resolveDiagnosticSuggestion` in `packages/core/src/diagnostics/index.ts`).
export function checkUnknownEntityProperties(
    node: {
        $type: string;
        properties: EntityProperty[];
        name?: string;
        title?: string;
    },
    accept: ValidationAcceptor,
): void {
    const known = ENTITY_KNOWN_PROPS[node.$type];
    if (!known) return;
    const computedBanned =
        node.$type === 'ParallelBlock' || node.$type === 'GroupBlock'
            ? new Set(['size', 'duration', 'remaining', 'capacity'])
            : null;
    for (const prop of node.properties) {
        const key = propKey(prop);
        if (known.has(key)) continue;
        if (UNIVERSAL_ENTITY_PROPS.has(key)) continue;
        if (STYLE_PROP_KEYS.has(key)) continue;
        if (key === 'footnote') continue;
        if (computedBanned?.has(key)) continue;
        if (key === 'wave' || isWaveBannedProperty(prop)) continue;
        // `description` is the indented directive, not a property: point there
        // instead of offering a key to swap in.
        if (key === 'description') {
            acceptTr(accept, 'warning', { node: prop, property: 'key' }, 'NL.W0700', {
                key,
                entity: describeNode(node),
                suggested: '',
                directive: true,
            });
            continue;
        }
        const candidates: string[] = [...known, ...UNIVERSAL_ENTITY_PROPS];
        const suggested =
            suggestConcept(key, known, node.$type) ?? suggestKey(key, candidates) ?? '';
        acceptTr(accept, 'warning', { node: prop, property: 'key' }, 'NL.W0700', {
            key,
            entity: describeNode(node),
            suggested,
        });
    }
}

// A key the entity accepts but neither draws nor exports (`labels:` anywhere
// but an item) stays in the AST and JSON as metadata, so it warns (NL.W0706)
// without failing the file.
export function checkMetadataOnlyProperties(
    node: {
        $type: string;
        properties: EntityProperty[];
        name?: string;
        title?: string;
    },
    accept: ValidationAcceptor,
): void {
    const keyword = entityTypeLabel(node);
    for (const prop of node.properties) {
        const key = propKey(prop);
        if (!isMetadataOnlyKey(keyword, key)) continue;
        // `labels:none` keeps nothing to warn about.
        if (isUnsetProp(prop)) continue;
        acceptTr(accept, 'warning', { node: prop, property: 'key' }, 'NL.W0706', {
            key,
            entity: describeNode(node),
            isDefault: false,
        });
    }
}

// --- Roadmap declaration specific property checks ---
// Property-level validation of start:/date: lives in the generic EntityProperty check;
// this hook is kept for future roadmap-scoped rules (and to make registration symmetric).
export function checkRoadmapProperties(
    _roadmap: RoadmapDeclaration,
    _accept: ValidationAcceptor,
): void {
    // intentionally empty
}
