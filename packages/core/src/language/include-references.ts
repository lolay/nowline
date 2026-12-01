// References across includes (specs/dsl.md, Reference rule 1). A file's
// `after:`, `before:` and `on:` resolve against its own ids only, in every
// include mode, but an included file is parsed with `validation:false`, so
// the validator never sees it. The include resolver calls
// `checkIncludedReferences` once per root pipeline to report each included
// file's unresolved references in that file, as its own validation would,
// and `checkIncludedStatuses` for Validation Rule 15's status references.

import { AstUtils } from 'langium';
import type { NowlineFile } from '../generated/ast.js';
import type { E0303Args } from '../i18n/index.js';
import { tr } from '../i18n/index.js';
import type { ResolveDiagnostic, ResolvedConfig } from './include-resolver.js';
import { hasParseErrors, nodeLocation, type WaveIncludeEdge } from './include-waves.js';
import {
    crowdedFootnoteTargets,
    FOOTNOTE_NUMBERS_SHOWN_MAX,
    undrawableFootnoteTargets,
    unresolvedReferences,
} from './references.js';
import { mergedDefaultStatusProblems, statusProblems } from './status-references.js';

/**
 * NL.E0302, NL.E0506 and NL.W0707 for every file reachable from the root through `merge` and
 * `isolate` edges, each file once, at the reference's property in that file.
 * A `roadmap:ignore` child's content is dropped, so it is not checked
 * (unless another edge reaches it). A child that failed to parse is skipped:
 * a partial AST would report references to ids the parser lost.
 */
export function checkIncludedReferences(
    rootAbs: string,
    edges: ReadonlyMap<string, readonly WaveIncludeEdge[]>,
): ResolveDiagnostic[] {
    const out: ResolveDiagnostic[] = [];
    const seen = new Set<string>([rootAbs]);
    const walk = (abs: string): void => {
        for (const edge of edges.get(abs) ?? []) {
            if (edge.mode === 'ignore' || seen.has(edge.childAbs)) continue;
            seen.add(edge.childAbs);
            if (!hasParseErrors(edge.childFile)) {
                for (const { prop, key, value } of unresolvedReferences(edge.childFile)) {
                    const args: [{ key: string; value: string }] = [{ key, value }];
                    out.push({
                        severity: 'error',
                        message: tr('en-US', 'NL.E0302', ...args),
                        sourcePath: edge.childAbs,
                        // The validator reports NL.E0302 on the whole property.
                        ...nodeLocation(prop),
                        code: 'NL.E0302',
                        args,
                    });
                }
                // NL.E0506 (dsl.md rule 13a): a footnote on an entity the
                // chart can't mark, as the child's own validation would say.
                for (const { prop, value, type } of undrawableFootnoteTargets(edge.childFile)) {
                    const args: [{ value: string; type: string }] = [{ value, type }];
                    out.push({
                        severity: 'error',
                        message: tr('en-US', 'NL.E0506', ...args),
                        sourcePath: edge.childAbs,
                        ...nodeLocation(prop),
                        code: 'NL.E0506',
                        args,
                    });
                }
                // NL.W0707 (rule 13b): more footnotes on one entity than
                // the chart shows.
                for (const { prop, value, count } of crowdedFootnoteTargets(edge.childFile)) {
                    const args: [{ value: string; count: number; max: number }] = [
                        { value, count, max: FOOTNOTE_NUMBERS_SHOWN_MAX },
                    ];
                    out.push({
                        severity: 'warning',
                        message: tr('en-US', 'NL.W0707', ...args),
                        sourcePath: edge.childAbs,
                        ...nodeLocation(prop),
                        code: 'NL.W0707',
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

/**
 * NL.E0303 (Validation Rule 15) in included content, reported in the file
 * that holds the `status:`:
 *
 * - every file reachable from the root through `merge` and `isolate` edges,
 *   each once, checked against its own statuses, as its own validation
 *   would (a `roadmap:ignore` child, and one that failed to parse, are
 *   skipped, as in `checkIncludedReferences`);
 * - every `default` line the root's merged config took from an included
 *   file, checked against the root file's own statuses, since it applies to
 *   the root's entities. Skipped when the root has no roadmap section (a
 *   shared config checked on its own) or failed to parse. A property the
 *   first check already reported is not reported again.
 */
export function checkIncludedStatuses(
    rootFile: NowlineFile,
    rootAbs: string,
    rootName: string,
    rootConfig: ResolvedConfig,
    edges: ReadonlyMap<string, readonly WaveIncludeEdge[]>,
    files: ReadonlyMap<NowlineFile, string>,
): ResolveDiagnostic[] {
    const out: ResolveDiagnostic[] = [];
    // By file and position, not node: a file reached through two includes is
    // parsed once per include, so the walk and the merged config can hold
    // different copies of the same property.
    const reported = new Set<string>();
    const key = (sourcePath: string, at: ReturnType<typeof nodeLocation>): string =>
        `${sourcePath}:${at.range?.start.line}:${at.range?.start.character}`;
    const push = (sourcePath: string, at: ReturnType<typeof nodeLocation>, args: E0303Args) => {
        reported.add(key(sourcePath, at));
        out.push({
            severity: 'error',
            message: tr('en-US', 'NL.E0303', args),
            sourcePath,
            ...at,
            code: 'NL.E0303',
            args: [args],
        });
    };

    const seen = new Set<string>([rootAbs]);
    const walk = (abs: string): void => {
        for (const edge of edges.get(abs) ?? []) {
            if (edge.mode === 'ignore' || seen.has(edge.childAbs)) continue;
            seen.add(edge.childAbs);
            if (!hasParseErrors(edge.childFile)) {
                for (const { prop, property, value, kind } of statusProblems(edge.childFile)) {
                    push(edge.childAbs, nodeLocation(prop, property), { kind, value });
                }
            }
            walk(edge.childAbs);
        }
    };
    walk(rootAbs);

    if (!rootFile.roadmapDecl || hasParseErrors(rootFile)) return out;
    for (const decl of rootConfig.defaults.values()) {
        const declFile = AstUtils.findRootNode(decl) as NowlineFile;
        if (declFile === rootFile) continue;
        const declAbs = files.get(declFile);
        if (declAbs === undefined || hasParseErrors(declFile)) continue;
        for (const { prop, property, value } of mergedDefaultStatusProblems(decl, rootFile)) {
            const at = nodeLocation(prop, property);
            if (reported.has(key(declAbs, at))) continue;
            push(declAbs, at, {
                kind: 'merged',
                value,
                entity: decl.entityType,
                root: rootName,
            });
        }
    }
    return out;
}
