// Color references across includes (specs/dsl.md rule 17r). A color key
// (`bg`, `fg`, `text`) that names a `color` resolves against the file's own
// colors and those of its `config:merge` includes; include-config-references.ts
// has the deferral both this rule and rule 17k share.

import type { NowlineFile } from '../generated/ast.js';
import { isColorDeclaration } from '../generated/ast.js';
import { tr } from '../i18n/index.js';
import {
    type ConfigReference,
    checkMergedReferences,
    configReferences,
    configRuleNeedsIncludes,
} from './include-config-references.js';
import type { ResolveDiagnostic, ResolvedConfig } from './include-resolver.js';
import { hasParseErrors, nodeLocation, type WaveIncludeEdge } from './include-waves.js';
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
export interface ColorReferenceProblem {
    ref: ConfigReference;
    /**
     * `forward`: the file declares the color, but after the entry that names
     * it (NL.E0819). `unknown`: the file does not declare it (NL.E0801 unless
     * a `config:merge` include does).
     */
    kind: 'forward' | 'unknown';
}

/**
 * Each color key in the file's `style` blocks and `default` lines whose name
 * is not declared before the entry that holds it, by the file's own `color`
 * declarations alone. The validator and the include resolver both read the
 * file this way, so an included file draws the same code as it does alone.
 */
export function colorReferenceProblems(file: NowlineFile): ColorReferenceProblem[] {
    const declaredAt = new Map<string, number>();
    file.configEntries.forEach((entry, i) => {
        if (isColorDeclaration(entry) && entry.name && !declaredAt.has(entry.name)) {
            declaredAt.set(entry.name, i);
        }
    });
    const out: ColorReferenceProblem[] = [];
    for (const ref of colorReferences(file)) {
        const at = declaredAt.get(ref.value);
        if (at === undefined) out.push({ ref, kind: 'unknown' });
        else if (at > ref.entryIndex) out.push({ ref, kind: 'forward' });
    }
    return out;
}

/**
 * NL.E0801 and NL.E0819 on each color key of every included file that its own
 * validation would report, in that file (Include rule 17). Each child is read
 * against its own merged config (`processed`), never the root's, and an
 * unknown name stays silent where the validator defers it: a file with a
 * `config:merge` include whose merged config may be incomplete. Every include
 * edge counts, `config:` and `roadmap:` modes alike, each file once; a child
 * that failed to parse is skipped. The root's own colors are the validator's
 * and `checkMergedColors`'s.
 */
export function checkIncludedColors(
    rootAbs: string,
    edges: ReadonlyMap<string, readonly WaveIncludeEdge[]>,
    processed: ReadonlyMap<string, { config: ResolvedConfig }>,
    incompleteConfig: ReadonlySet<string>,
): ResolveDiagnostic[] {
    const out: ResolveDiagnostic[] = [];
    const seen = new Set<string>([rootAbs]);
    const walk = (abs: string): void => {
        for (const edge of edges.get(abs) ?? []) {
            if (seen.has(edge.childAbs)) continue;
            seen.add(edge.childAbs);
            const config = processed.get(edge.childAbs)?.config;
            if (config && !hasParseErrors(edge.childFile)) {
                const deferUnknown =
                    configRuleNeedsIncludes(edge.childFile) && incompleteConfig.has(edge.childAbs);
                for (const { ref, kind } of colorReferenceProblems(edge.childFile)) {
                    if (kind === 'unknown' && (deferUnknown || config.colors.has(ref.value))) {
                        continue;
                    }
                    const code = kind === 'forward' ? 'NL.E0819' : 'NL.E0801';
                    const args: [{ key: string; value: string }] = [
                        { key: ref.key, value: ref.value },
                    ];
                    out.push({
                        severity: 'error',
                        message: tr('en-US', code, ...args),
                        sourcePath: edge.childAbs,
                        ...nodeLocation(ref.prop, 'value'),
                        code,
                        args,
                    });
                }
            }
            walk(edge.childAbs);
        }
    };
    walk(rootAbs);
    return out;
}
