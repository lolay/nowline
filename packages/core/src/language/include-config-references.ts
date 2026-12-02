// Config references across includes (specs/dsl.md rules 17k and 17r). A
// value in a `style` block or `default` line that names a config item, a
// `symbol` from `icon:` or a `color` from `bg:`, resolves against the file's
// own config and that of its `config:merge` includes. The validator reads
// only its own file, so it can decide an unknown name only for a file with no
// such include. For any other file it defers, and the include resolver calls
// `checkMergedReferences` once per root pipeline, after every include is
// resolved, against the root's merged config.

import type { ConfigEntry, EntityProperty, NowlineFile, StyleProperty } from '../generated/ast.js';
import { isDefaultDeclaration, isStyleDeclaration } from '../generated/ast.js';
import type { MessageArgs, MessageCode } from '../i18n/index.js';
import { tr } from '../i18n/index.js';
import { propKey } from '../util/props.js';
import type { ResolveDiagnostic, ResolvedConfig } from './include-resolver.js';
import { hasParseErrors, nodeLocation, type WaveIncludeEdge } from './include-waves.js';

/** A `style` or `default` property whose value names a config item. */
export interface ConfigReference {
    prop: EntityProperty | StyleProperty;
    key: string;
    value: string;
    /** Index in `file.configEntries` of the `style` or `default` entry that holds it. */
    entryIndex: number;
}

/**
 * Every property in the file's `style` blocks and `default` lines whose
 * single value `isReference` says names a config item.
 */
export function configReferences(
    file: NowlineFile,
    isReference: (key: string, value: string) => boolean,
): ConfigReference[] {
    const out: ConfigReference[] = [];
    file.configEntries.forEach((entry, entryIndex) => {
        const props: ReadonlyArray<EntityProperty | StyleProperty> | undefined =
            isStyleDeclaration(entry) || isDefaultDeclaration(entry) ? entry.properties : undefined;
        for (const prop of props ?? []) {
            const key = propKey(prop);
            const value = prop.value;
            if (value !== undefined && isReference(key, value)) {
                out.push({ prop, key, value, entryIndex });
            }
        }
    });
    return out;
}

/**
 * True when `file` has an include whose config items it can use: any include
 * not marked `config:ignore` or `config:isolate`. An invalid `config:` value
 * is NL.E0200 and resolves as `merge`, so it counts.
 */
export function configRuleNeedsIncludes(file: NowlineFile): boolean {
    return file.includes.some((inc) => {
        const mode = inc.options.find((o) => o.key === 'config')?.value;
        return mode !== 'ignore' && mode !== 'isolate';
    });
}

/** How one deferred reference rule reads the file and reports a miss. */
export interface MergedReferenceRule<K extends MessageCode> {
    references: (file: NowlineFile) => ConfigReference[];
    isDeclared: (config: ResolvedConfig, name: string) => boolean;
    code: K;
    /** The same arguments the validator passes for `code`. */
    args: (ref: ConfigReference) => MessageArgs<K>;
}

/**
 * `rule.code` at each reference of the root that names an item its merged
 * config does not hold, when the validator deferred the rule. Silent when
 * the root's merged config may be incomplete (a `config:merge` include, at
 * any depth, was not merged or failed to parse): that include may be the one
 * that declares the item.
 */
export function checkMergedReferences<K extends MessageCode>(
    rootFile: NowlineFile,
    rootAbs: string,
    rootConfig: ResolvedConfig,
    configIncomplete: boolean,
    rule: MergedReferenceRule<K>,
): ResolveDiagnostic[] {
    if (!configRuleNeedsIncludes(rootFile)) return [];
    if (configIncomplete) return [];
    const out: ResolveDiagnostic[] = [];
    for (const ref of rule.references(rootFile)) {
        if (rule.isDeclared(rootConfig, ref.value)) continue;
        const args = rule.args(ref);
        out.push({
            severity: 'error',
            message: tr('en-US', rule.code, ...args),
            sourcePath: rootAbs,
            // The validator reports the code on the property's value.
            ...nodeLocation(ref.prop, 'value'),
            code: rule.code,
            args,
        });
    }
    return out;
}

/** A reference whose name the file's own declarations do not settle. */
export interface ConfigReferenceProblem {
    ref: ConfigReference;
    /**
     * `forward`: the file declares the item, but after the entry that names
     * it. `unknown`: the file does not declare it (an error unless a
     * `config:merge` include does).
     */
    kind: 'forward' | 'unknown';
}

/**
 * Each of `references` whose name is not declared before the entry that holds
 * it, by the file's own declarations alone. `declaredName` says which name a
 * config entry declares (a `symbol`'s or a `color`'s own, undefined for any
 * other). The validator and the include resolver both read a file this way,
 * so an included file draws the same code as it does alone.
 */
export function configReferenceProblems(
    file: NowlineFile,
    references: ConfigReference[],
    declaredName: (entry: ConfigEntry) => string | undefined,
): ConfigReferenceProblem[] {
    const declaredAt = new Map<string, number>();
    file.configEntries.forEach((entry, i) => {
        const name = declaredName(entry);
        if (name && !declaredAt.has(name)) declaredAt.set(name, i);
    });
    const out: ConfigReferenceProblem[] = [];
    for (const ref of references) {
        const at = declaredAt.get(ref.value);
        if (at === undefined) out.push({ ref, kind: 'unknown' });
        else if (at > ref.entryIndex) out.push({ ref, kind: 'forward' });
    }
    return out;
}

/** How one reference rule reads an included file and reports a miss. */
export interface IncludedReferenceRule {
    problems: (file: NowlineFile) => ConfigReferenceProblem[];
    isDeclared: (config: ResolvedConfig, name: string) => boolean;
    /** The code and the validator's arguments for it. */
    diagnose: (problem: ConfigReferenceProblem) => { code: MessageCode; args: unknown[] };
}

/**
 * The rule's codes on each reference of every included file that its own
 * validation would report, in that file (Include rule 17). Each child is read
 * against its own merged config (`processed`), never the root's, and an
 * unknown name stays silent where the validator defers it: a file with a
 * `config:merge` include whose merged config may be incomplete. Every include
 * edge counts, `config:` and `roadmap:` modes alike, each file once; a child
 * that failed to parse is skipped. The root's own references are the
 * validator's and `checkMergedReferences`'s.
 */
export function checkIncludedConfigReferences(
    rule: IncludedReferenceRule,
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
                for (const problem of rule.problems(edge.childFile)) {
                    const { ref, kind } = problem;
                    if (
                        kind === 'unknown' &&
                        (deferUnknown || rule.isDeclared(config, ref.value))
                    ) {
                        continue;
                    }
                    const { code, args } = rule.diagnose(problem);
                    out.push({
                        severity: 'error',
                        message: tr('en-US', code as 'NL.E0801', ...(args as [never])),
                        sourcePath: edge.childAbs,
                        ...nodeLocation(ref.prop, 'value'),
                        code,
                        args: args as never,
                    });
                }
            }
            walk(edge.childAbs);
        }
    };
    walk(rootAbs);
    return out;
}
