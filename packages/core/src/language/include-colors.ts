// Color references across includes (specs/dsl.md rule 17r). A color key
// (`bg`, `fg`, `text`) that names a `color` resolves against the file's own
// colors and those of its `config:merge` includes; include-config-references.ts
// has the deferral both this rule and rule 17k share.

import type { NowlineFile } from '../generated/ast.js';
import {
    type ConfigReference,
    checkMergedReferences,
    configReferences,
} from './include-config-references.js';
import type { ResolveDiagnostic, ResolvedConfig } from './include-resolver.js';
import { COLOR_NAMES } from './value-tables.js';

const COLOR_KEYS: ReadonlySet<string> = new Set(['bg', 'fg', 'text']);
const BUILTIN_COLORS: ReadonlySet<string> = new Set(COLOR_NAMES);
const IDENTIFIER_RE = /^[a-zA-Z_][a-zA-Z0-9_-]*$/;

/**
 * True when a color key's value names a `color`: an identifier that is not
 * a built-in color name, alias or `none`. A hex value or anything else that
 * is not an identifier is checked as a literal (NL.E0801) instead.
 */
export function isColorReference(value: string): boolean {
    return IDENTIFIER_RE.test(value) && !BUILTIN_COLORS.has(value);
}

/** Every color key in the file's `style` blocks and `default` lines that names a `color`. */
export function colorReferences(file: NowlineFile): ConfigReference[] {
    return configReferences(file, (key, value) => COLOR_KEYS.has(key) && isColorReference(value));
}

/**
 * NL.E0801 at each color key of the root that names a color its merged
 * config does not hold, when the validator deferred the rule.
 */
export function checkMergedColors(
    rootFile: NowlineFile,
    rootAbs: string,
    rootConfig: ResolvedConfig,
    diagnostics: readonly ResolveDiagnostic[],
): ResolveDiagnostic[] {
    return checkMergedReferences(rootFile, rootAbs, rootConfig, diagnostics, {
        references: colorReferences,
        isDeclared: (config, name) => config.colors.has(name),
        code: 'NL.E0801',
        args: ({ value, key }) => [{ value, key }],
    });
}
