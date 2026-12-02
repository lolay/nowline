// Color references across includes (specs/dsl.md rule 17r). A color key
// (`bg`, `fg`, `text`) that names a `color` resolves against the file's own
// colors and those of its `config:merge` includes; include-config-references.ts
// has the deferral both this rule and rule 17k share.

import type { NowlineFile } from '../generated/ast.js';
import { isColorDeclaration } from '../generated/ast.js';
import {
    type ConfigReference,
    type ConfigReferenceProblem,
    checkIncludedConfigReferences,
    checkMergedReferences,
    configReferenceProblems,
    configReferences,
} from './include-config-references.js';
import type { ResolveDiagnostic, ResolvedConfig } from './include-resolver.js';
import type { WaveIncludeEdge } from './include-waves.js';
import { COLOR_NAMES, COLOR_VALUE_KEYS } from './value-tables.js';

const COLOR_KEYS: ReadonlySet<string> = new Set(COLOR_VALUE_KEYS);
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
    configIncomplete: boolean,
): ResolveDiagnostic[] {
    return checkMergedReferences(rootFile, rootAbs, rootConfig, configIncomplete, {
        references: colorReferences,
        isDeclared: (config, name) => config.colors.has(name),
        code: 'NL.E0801',
        args: ({ value, key }) => [{ value, key }],
    });
}

/** A color key whose name the file's own `color` declarations do not settle. */
export type ColorReferenceProblem = ConfigReferenceProblem;

/**
 * Each color key in the file's `style` blocks and `default` lines whose name
 * is not declared before the entry that holds it, by the file's own `color`
 * declarations alone (NL.E0819 `forward`, NL.E0801 `unknown`).
 */
export function colorReferenceProblems(file: NowlineFile): ColorReferenceProblem[] {
    return configReferenceProblems(file, colorReferences(file), (entry) =>
        isColorDeclaration(entry) ? entry.name : undefined,
    );
}

/**
 * NL.E0801 and NL.E0819 on each color key of every included file that its own
 * validation would report, in that file (Include rule 17), by the walk and
 * deferral `checkIncludedConfigReferences` gives symbols too.
 */
export function checkIncludedColors(
    rootAbs: string,
    edges: ReadonlyMap<string, readonly WaveIncludeEdge[]>,
    processed: ReadonlyMap<string, { config: ResolvedConfig }>,
    incompleteConfig: ReadonlySet<string>,
): ResolveDiagnostic[] {
    return checkIncludedConfigReferences(
        {
            problems: colorReferenceProblems,
            isDeclared: (config, name) => config.colors.has(name),
            diagnose: ({ ref, kind }) => ({
                code: kind === 'forward' ? 'NL.E0819' : 'NL.E0801',
                args: [{ key: ref.key, value: ref.value }],
            }),
        },
        rootAbs,
        edges,
        processed,
        incompleteConfig,
    );
}
