// Color references across includes (specs/dsl.md rule 17r). A color key
// (`bg`, `fg`, `text`) that names a `color` resolves against the file's own
// colors and those of its `config:merge` includes. The validator reads only
// its own file, so it can decide an unknown name only for a file with no
// such include. For any other file it defers, and the include resolver calls
// `checkMergedColors` once per root pipeline, after every include is
// resolved, against the colors the root's merged config holds.

import type { EntityProperty, NowlineFile, StyleProperty } from '../generated/ast.js';
import { isDefaultDeclaration, isStyleDeclaration } from '../generated/ast.js';
import { tr } from '../i18n/index.js';
import { propKey } from '../util/props.js';
import type { ResolveDiagnostic, ResolvedConfig } from './include-resolver.js';
import { nodeLocation } from './include-waves.js';
import { COLOR_NAMES } from './value-tables.js';

const COLOR_KEYS: ReadonlySet<string> = new Set(['bg', 'fg', 'text']);
const BUILTIN_COLORS: ReadonlySet<string> = new Set(COLOR_NAMES);
const IDENTIFIER_RE = /^[a-zA-Z_][a-zA-Z0-9_-]*$/;

/** A color key whose value names a `color` declaration. */
export interface ColorReference {
    prop: EntityProperty | StyleProperty;
    key: string;
    value: string;
    /** Index in `file.configEntries` of the `style` or `default` entry that holds it. */
    entryIndex: number;
}

/**
 * True when a color key's value names a `color`: an identifier that is not
 * a built-in color name, alias or `none`. A hex value or anything else that
 * is not an identifier is checked as a literal (NL.E0801) instead.
 */
export function isColorReference(value: string): boolean {
    return IDENTIFIER_RE.test(value) && !BUILTIN_COLORS.has(value);
}

/** Every color key in the file's `style` blocks and `default` lines that names a `color`. */
export function colorReferences(file: NowlineFile): ColorReference[] {
    const out: ColorReference[] = [];
    file.configEntries.forEach((entry, entryIndex) => {
        const props: ReadonlyArray<EntityProperty | StyleProperty> | undefined =
            isStyleDeclaration(entry) || isDefaultDeclaration(entry) ? entry.properties : undefined;
        for (const prop of props ?? []) {
            const key = propKey(prop);
            const value = prop.value;
            if (!COLOR_KEYS.has(key) || value === undefined) continue;
            if (isColorReference(value)) out.push({ prop, key, value, entryIndex });
        }
    });
    return out;
}

/**
 * True when `file` has an include whose colors it can use: any include not
 * marked `config:ignore` or `config:isolate`. An invalid `config:` value is
 * NL.E0200 and resolves as `merge`, so it counts.
 */
export function colorRuleNeedsIncludes(file: NowlineFile): boolean {
    return file.includes.some((inc) => {
        const mode = inc.options.find((o) => o.key === 'config')?.value;
        return mode !== 'ignore' && mode !== 'isolate';
    });
}

/**
 * NL.E0801 at each color key of the root that names a color its merged
 * config does not hold, when the validator deferred the rule. Silent when
 * the resolver already reported an error: an include that could not be read,
 * or one that failed to parse, may be the one that declares the color.
 */
export function checkMergedColors(
    rootFile: NowlineFile,
    rootAbs: string,
    rootConfig: ResolvedConfig,
    diagnostics: readonly ResolveDiagnostic[],
): ResolveDiagnostic[] {
    if (!colorRuleNeedsIncludes(rootFile)) return [];
    if (diagnostics.some((d) => d.severity === 'error')) return [];
    const out: ResolveDiagnostic[] = [];
    for (const { prop, key, value } of colorReferences(rootFile)) {
        if (rootConfig.colors.has(value)) continue;
        const args: [{ value: string; key: string }] = [{ value, key }];
        out.push({
            severity: 'error',
            message: tr('en-US', 'NL.E0801', ...args),
            sourcePath: rootAbs,
            // The validator reports NL.E0801 on the property's value.
            ...nodeLocation(prop, 'value'),
            code: 'NL.E0801',
            args,
        });
    }
    return out;
}
