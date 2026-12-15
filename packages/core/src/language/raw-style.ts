// Rule 20: a raw style key on a roadmap-section entity is NL.E0804, a warning,
// and is ignored. Shared by the validator and the include resolver (an included
// file is parsed without validation), so it lives outside `validator/`.

import type { ValidationAcceptor } from 'langium';
import type { EntityProperty } from '../generated/ast.js';
import { propKey } from '../util/props.js';
import { acceptTr } from './accept-tr.js';
import { describeNode } from './validator-utils.js';
import { HIDE_ENTITY_AST_TYPES, STYLE_PROP_KEYS as STYLE_PROP_KEY_LIST } from './value-tables.js';

const STYLE_PROP_KEYS: ReadonlySet<string> = new Set(STYLE_PROP_KEY_LIST);

/**
 * The declarations that take `checkNoRawStyleProperties` (Validation Rule 20);
 * the include resolver runs it over the same ones in an included file.
 */
export const RAW_STYLE_CHECKED_TYPES: ReadonlySet<string> = new Set([
    'RoadmapDeclaration',
    'AnchorDeclaration',
    'SwimlaneDeclaration',
    'ItemDeclaration',
    'ParallelBlock',
    'GroupBlock',
    'MilestoneDeclaration',
    'FootnoteDeclaration',
    'PersonDeclaration',
    'TeamDeclaration',
    'LabelDeclaration',
    'SizeDeclaration',
    'StatusDeclaration',
    'WaveDeclaration',
]);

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
        // `hide:` is the one style key an entity that draws hidable parts
        // (an item, swimlane, group or parallel) may set on its own line.
        if (key === 'hide' && node.$type in HIDE_ENTITY_AST_TYPES) continue;
        if (STYLE_PROP_KEYS.has(key)) {
            acceptTr(accept, 'warning', { node: prop }, 'NL.E0804', {
                key,
                entity: describeNode(node),
            });
        }
    }
}
