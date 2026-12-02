// Symbol declaration, duplicate symbol id and symbol reference checks
// (specs/core-ast-utilities.md §3.6). Moved out of nowline-validator.ts as-is; the class
// forwards one method per check.

import type { ValidationAcceptor } from 'langium';
import type { NowlineFile, SymbolDeclaration } from '../../generated/ast.js';
import { isSymbolDeclaration } from '../../generated/ast.js';
import { propKey } from '../../util/props.js';
import { configRuleNeedsIncludes } from '../include-config-references.js';
import { builtinIconList, symbolReferences } from '../include-symbols.js';
import { displayName } from '../validator-utils.js';
import { BUILTIN_ICON_NAMES } from '../value-tables.js';
import { acceptTr, locationOf } from './support.js';
import { ASCII_FALLBACK_RE, BUILTIN_ICON_NAME_SET } from './tables.js';

// --- Rules 17f / 17g / 17h / 17i: per-declaration symbol checks ---
// Note: Langium's default ValueConverter strips surrounding quotes from STRING
// tokens before they reach the AST, so unicode:"💰" arrives here as just "💰"
// — we validate the *content* (length / ASCII range) rather than presence of
// quotes. The grammar already restricts `unicode:` and `ascii:` to PropertyAtom,
// so the only quoteless form an author can pass is a bare identifier like
// `unicode:foo`, which we treat permissively (it's a single-grapheme literal).
export function checkSymbolDeclaration(decl: SymbolDeclaration, accept: ValidationAcceptor): void {
    if (decl.name && BUILTIN_ICON_NAME_SET.has(decl.name)) {
        acceptTr(accept, 'error', { node: decl, property: 'name' }, 'NL.E0805', {
            name: decl.name,
            builtins: [...BUILTIN_ICON_NAMES].sort().join(', '),
        });
    }

    const unicodeProp = decl.properties.find((p) => propKey(p) === 'unicode');
    if (!unicodeProp) {
        acceptTr(accept, 'error', { node: decl }, 'NL.E0806', { name: displayName(decl) });
    } else if (!unicodeProp.value || unicodeProp.value.length === 0) {
        acceptTr(accept, 'error', { node: unicodeProp, property: 'value' }, 'NL.E0807', {
            name: displayName(decl),
        });
    }

    const asciiProp = decl.properties.find((p) => propKey(p) === 'ascii');
    if (asciiProp) {
        const raw = asciiProp.value ?? '';
        if (!ASCII_FALLBACK_RE.test(raw)) {
            acceptTr(accept, 'error', { node: asciiProp, property: 'value' }, 'NL.E0808', {
                name: displayName(decl),
                length: raw.length,
            });
        }
    }

    for (const prop of decl.properties) {
        const key = propKey(prop);
        if (key !== 'unicode' && key !== 'ascii' && key !== 'link' && key !== 'description') {
            acceptTr(accept, 'warning', { node: prop, property: 'key' }, 'NL.E0809', { key });
        }
    }
}

// --- Rule 17j: duplicate symbol ids in the same file ---
export function checkDuplicateSymbolIds(file: NowlineFile, accept: ValidationAcceptor): void {
    const seen = new Map<string, SymbolDeclaration>();
    for (const entry of file.configEntries) {
        if (isSymbolDeclaration(entry) && entry.name) {
            const existing = seen.get(entry.name);
            if (existing) {
                acceptTr(accept, 'error', { node: entry, property: 'name' }, 'NL.E0810', {
                    name: entry.name,
                    location: locationOf(existing),
                });
            } else {
                seen.set(entry.name, entry);
            }
        }
    }
}

// --- Rule 17k: icon: / capacity-icon: references resolve to a built-in,
// a quoted Unicode literal, or an earlier symbol declaration, in style
// blocks and default lines alike. In a file with a `config:merge` include an
// unknown name is left to resolveIncludes (include-symbols.ts), which sees
// the merged symbols; a later declaration in this file is still a forward
// reference.
export function checkSymbolReferences(file: NowlineFile, accept: ValidationAcceptor): void {
    const declaredAt = new Map<string, number>();
    file.configEntries.forEach((entry, i) => {
        if (isSymbolDeclaration(entry) && entry.name && !declaredAt.has(entry.name)) {
            declaredAt.set(entry.name, i);
        }
    });
    const deferUnknown = configRuleNeedsIncludes(file);
    for (const { prop, key, value, entryIndex } of symbolReferences(file)) {
        const at = declaredAt.get(value);
        if (at === undefined) {
            if (!deferUnknown) {
                acceptTr(accept, 'error', { node: prop, property: 'value' }, 'NL.E0811', {
                    key,
                    value,
                    builtins: builtinIconList(key),
                });
            }
        } else if (at > entryIndex) {
            acceptTr(accept, 'error', { node: prop, property: 'value' }, 'NL.E0812', {
                key,
                value,
            });
        }
    }
}
