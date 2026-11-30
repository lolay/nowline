// Config references across includes (specs/dsl.md rules 17k and 17r). A
// value in a `style` block or `default` line that names a config item, a
// `symbol` from `icon:` or a `color` from `bg:`, resolves against the file's
// own config and that of its `config:merge` includes. The validator reads
// only its own file, so it can decide an unknown name only for a file with no
// such include. For any other file it defers, and the include resolver calls
// `checkMergedReferences` once per root pipeline, after every include is
// resolved, against the root's merged config.

import type { EntityProperty, NowlineFile, StyleProperty } from '../generated/ast.js';
import { isDefaultDeclaration, isStyleDeclaration } from '../generated/ast.js';
import type { MessageArgs, MessageCode } from '../i18n/index.js';
import { tr } from '../i18n/index.js';
import { propKey } from '../util/props.js';
import type { ResolveDiagnostic, ResolvedConfig } from './include-resolver.js';
import { nodeLocation } from './include-waves.js';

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

// An include the resolver never merged: unreadable, circular, outside the
// include root, includes disabled, or too deep. Any config item it would
// have brought is missing from the merged config.
const UNMERGED_INCLUDE_CODES: ReadonlySet<string> = new Set([
    'NL.E0203',
    'NL.E0204',
    'NL.E0208',
    'NL.E0209',
    'NL.E0210',
]);

/**
 * True when an include was not merged, or was merged from a file that failed
 * to parse, so the merged config may lack an item one of them declares.
 * Other resolver errors (a wave rule, an included file's unresolved
 * reference, another rule's miss) leave the merged config whole.
 */
export function anIncludeFailed(diagnostics: readonly ResolveDiagnostic[]): boolean {
    return diagnostics.some(
        (d) =>
            d.severity === 'error' &&
            (d.syntax !== undefined ||
                (d.code !== undefined && UNMERGED_INCLUDE_CODES.has(d.code))),
    );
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
 * an include failed (`anIncludeFailed`): it may be the one that declares the
 * item.
 */
export function checkMergedReferences<K extends MessageCode>(
    rootFile: NowlineFile,
    rootAbs: string,
    rootConfig: ResolvedConfig,
    diagnostics: readonly ResolveDiagnostic[],
    rule: MergedReferenceRule<K>,
): ResolveDiagnostic[] {
    if (!configRuleNeedsIncludes(rootFile)) return [];
    if (anIncludeFailed(diagnostics)) return [];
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
