// Symbol references across includes (specs/dsl.md rule 17k). An `icon:` or
// `capacity-icon:` that names a `symbol` resolves against the file's own
// symbols and those of its `config:merge` includes;
// include-config-references.ts has the deferral both this rule and rule 17r
// share.

import type { NowlineFile } from '../generated/ast.js';
import { isSymbolDeclaration } from '../generated/ast.js';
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
import { BUILTIN_CAPACITY_ICONS, BUILTIN_ICON_NAMES } from './value-tables.js';

const IDENTIFIER_RE = /^[a-zA-Z_][a-zA-Z0-9_-]*$/;

const BUILTINS: Readonly<Record<string, readonly string[]>> = {
    icon: BUILTIN_ICON_NAMES,
    'capacity-icon': BUILTIN_CAPACITY_ICONS,
};
const BUILTIN_SETS: ReadonlyMap<string, ReadonlySet<string>> = new Map(
    Object.entries(BUILTINS).map(([key, names]) => [key, new Set(names)]),
);

/**
 * True when an `icon:` or `capacity-icon:` value names a `symbol`: an
 * identifier that is not a built-in for that key. Anything else that is not
 * an identifier is an inline Unicode literal (`capacity-icon:"💰"` reaches
 * the AST unquoted) and is accepted as-is.
 */
export function isSymbolReference(key: string, value: string): boolean {
    const builtins = BUILTIN_SETS.get(key);
    return builtins !== undefined && IDENTIFIER_RE.test(value) && !builtins.has(value);
}

/** Every `icon:` and `capacity-icon:` in the file's `style` blocks and `default` lines that names a `symbol`. */
export function symbolReferences(file: NowlineFile): ConfigReference[] {
    return configReferences(file, isSymbolReference);
}

/** The built-in list NL.E0811 shows for `key`. */
export function builtinIconList(key: string): string {
    return [...(BUILTINS[key] ?? [])].sort().join(', ');
}

/**
 * NL.E0811 at each `icon:` or `capacity-icon:` of the root that names a
 * symbol its merged config does not hold, when the validator deferred the
 * rule.
 */
export function checkMergedSymbols(
    rootFile: NowlineFile,
    rootAbs: string,
    rootConfig: ResolvedConfig,
    configIncomplete: boolean,
): ResolveDiagnostic[] {
    return checkMergedReferences(rootFile, rootAbs, rootConfig, configIncomplete, {
        references: symbolReferences,
        isDeclared: (config, name) => config.symbols.has(name),
        code: 'NL.E0811',
        args: ({ key, value }) => [{ key, value, builtins: builtinIconList(key) }],
    });
}

/**
 * Each `icon:` or `capacity-icon:` in the file's `style` blocks and `default`
 * lines whose name is not declared before the entry that holds it, by the
 * file's own `symbol` declarations alone (NL.E0812 `forward`, NL.E0811
 * `unknown`).
 */
export function symbolReferenceProblems(file: NowlineFile): ConfigReferenceProblem[] {
    return configReferenceProblems(file, symbolReferences(file), (entry) =>
        isSymbolDeclaration(entry) ? entry.name : undefined,
    );
}

/**
 * NL.E0811 and NL.E0812 on each `icon:` and `capacity-icon:` of every
 * included file that its own validation would report, in that file (Include
 * rule 17), by the same walk and deferral as colors.
 */
export function checkIncludedSymbols(
    rootAbs: string,
    edges: ReadonlyMap<string, readonly WaveIncludeEdge[]>,
    processed: ReadonlyMap<string, { config: ResolvedConfig }>,
    incompleteConfig: ReadonlySet<string>,
): ResolveDiagnostic[] {
    return checkIncludedConfigReferences(
        {
            problems: symbolReferenceProblems,
            isDeclared: (config, name) => config.symbols.has(name),
            diagnose: ({ ref, kind }) => ({
                code: kind === 'forward' ? 'NL.E0812' : 'NL.E0811',
                args: [
                    kind === 'forward'
                        ? { key: ref.key, value: ref.value }
                        : { key: ref.key, value: ref.value, builtins: builtinIconList(ref.key) },
                ],
            }),
        },
        rootAbs,
        edges,
        processed,
        incompleteConfig,
    );
}
