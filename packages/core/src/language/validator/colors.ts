// `color` declarations and the color keys that name them (specs/dsl.md
// § Config Section, Colors; Validation Rules 17l to 17r).

import type { ValidationAcceptor } from 'langium';
import type { ColorDeclaration, NowlineFile } from '../../generated/ast.js';
import { isColorDeclaration } from '../../generated/ast.js';
import { propKey } from '../../util/props.js';
import { colorReferences } from '../include-colors.js';
import { configRuleNeedsIncludes } from '../include-config-references.js';
import { displayName } from '../validator-utils.js';
import {
    COLOR_DECLARATION_KEYS,
    COLOR_NAMES as COLOR_NAME_LIST,
    COLOR_THEME_KEY_ALIASES,
    COLOR_THEME_KEYS,
} from '../value-tables.js';
import { acceptTr, locationOf } from './support.js';
import { COLOR_NAMES, HEX_COLOR_RE } from './tables.js';

const THEME_KEYS: ReadonlySet<string> = new Set([
    ...COLOR_THEME_KEYS,
    ...Object.keys(COLOR_THEME_KEY_ALIASES),
]);
const DECLARATION_KEYS: ReadonlySet<string> = new Set(COLOR_DECLARATION_KEYS);

// --- Rules 17l to 17p: per-declaration checks ---
export function checkColorDeclaration(decl: ColorDeclaration, accept: ValidationAcceptor): void {
    if (!decl.name) {
        acceptTr(accept, 'error', { node: decl }, 'NL.E0813');
    } else if (COLOR_NAMES.has(decl.name)) {
        acceptTr(accept, 'error', { node: decl, property: 'name' }, 'NL.E0814', {
            name: decl.name,
            builtins: COLOR_NAME_LIST.join(', '),
        });
    }

    let themed = 0;
    for (const prop of decl.properties) {
        const key = propKey(prop);
        if (THEME_KEYS.has(key)) {
            themed++;
            // A list (`light:[#fff, #000]`) is not a color either.
            const value = prop.value ?? `[${(prop.values ?? []).join(', ')}]`;
            if (!COLOR_NAMES.has(value) && !HEX_COLOR_RE.test(value)) {
                acceptTr(accept, 'error', { node: prop, property: 'value' }, 'NL.E0816', {
                    name: displayName(decl),
                    key,
                    value,
                });
            }
        } else if (!DECLARATION_KEYS.has(key)) {
            acceptTr(accept, 'error', { node: prop, property: 'key' }, 'NL.E0817', { key });
        }
    }
    if (themed === 0) {
        acceptTr(accept, 'error', { node: decl }, 'NL.E0815', { name: displayName(decl) });
    }
}

// --- Rule 17q: duplicate color ids in the same file ---
export function checkDuplicateColorIds(file: NowlineFile, accept: ValidationAcceptor): void {
    const seen = new Map<string, ColorDeclaration>();
    for (const entry of file.configEntries) {
        if (!isColorDeclaration(entry) || !entry.name) continue;
        const existing = seen.get(entry.name);
        if (existing) {
            acceptTr(accept, 'error', { node: entry, property: 'name' }, 'NL.E0818', {
                name: entry.name,
                location: locationOf(existing),
            });
        } else {
            seen.set(entry.name, entry);
        }
    }
}

// --- Rule 17r: a color key that names a color resolves to an earlier
// declaration. In a file with a `config:merge` include an unknown name is
// left to resolveIncludes (include-colors.ts), which sees the merged colors;
// a later declaration in this file is still a forward reference.
export function checkColorReferences(file: NowlineFile, accept: ValidationAcceptor): void {
    const declaredAt = new Map<string, number>();
    file.configEntries.forEach((entry, i) => {
        if (isColorDeclaration(entry) && entry.name && !declaredAt.has(entry.name)) {
            declaredAt.set(entry.name, i);
        }
    });
    const deferUnknown = configRuleNeedsIncludes(file);
    for (const { prop, key, value, entryIndex } of colorReferences(file)) {
        const at = declaredAt.get(value);
        if (at === undefined) {
            if (!deferUnknown) {
                acceptTr(accept, 'error', { node: prop, property: 'value' }, 'NL.E0801', {
                    value,
                    key,
                });
            }
        } else if (at > entryIndex) {
            acceptTr(accept, 'error', { node: prop, property: 'value' }, 'NL.E0819', {
                key,
                value,
            });
        }
    }
}
