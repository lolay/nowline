// References across includes (specs/dsl.md, Reference rule 1). A file's
// `after:`, `before:` and `on:` resolve against its own ids only, in every
// include mode, but an included file is parsed with `validation:false`, so
// the validator never sees it. The include resolver calls
// `checkIncludedReferences` once per root pipeline to report each included
// file's unresolved references in that file, as its own validation would,
// and `checkIncludedStatuses` for Validation Rule 15's status references.
// `checkIncludedReferences` also reports its `size:` references (NL.E0304).

import { AstUtils } from 'langium';
import type { NowlineFile } from '../generated/ast.js';
import type { E0303Args, E0304Args } from '../i18n/index.js';
import { tr } from '../i18n/index.js';
import type { ResolveDiagnostic, ResolvedConfig, ResolvedContent } from './include-resolver.js';
import { hasParseErrors, nodeLocation, type WaveIncludeEdge } from './include-waves.js';
import {
    crowdedFootnoteTargets,
    FOOTNOTE_NUMBERS_SHOWN_MAX,
    nonTargetReferences,
    undrawableFootnoteTargets,
    unresolvedReferences,
} from './references.js';
import { sizeProblems } from './size-references.js';
import { mergedDefaultStatusProblems, statusProblems } from './status-references.js';

/**
 * NL.E0302, NL.W0709, NL.E0304, NL.E0506 and NL.W0707 for every file reachable from the root through `merge` and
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
                // NL.W0709 (rule 24c): an after:/before: on a name nothing
                // schedules against, as the child's own validation would say.
                for (const { prop, key, value, owner, type } of nonTargetReferences(
                    edge.childFile,
                )) {
                    const args: [{ key: string; value: string; owner: string; type: string }] = [
                        { key, value, owner, type },
                    ];
                    out.push({
                        severity: 'warning',
                        message: tr('en-US', 'NL.W0709', ...args),
                        sourcePath: edge.childAbs,
                        ...nodeLocation(prop),
                        code: 'NL.W0709',
                        args,
                    });
                }
                // NL.E0304 (rule 15): a `size:` the child never declares, or
                // declares at or after the entry, as its own validation says.
                for (const { prop, value, kind } of sizeProblems(edge.childFile)) {
                    const args: [E0304Args] = [{ kind, value }];
                    out.push({
                        severity: 'error',
                        message: tr('en-US', 'NL.E0304', ...args),
                        sourcePath: edge.childAbs,
                        // The validator reports NL.E0304 on the property's value.
                        ...nodeLocation(prop, 'value'),
                        code: 'NL.E0304',
                        args,
                    });
                }
                // NL.E0506 (dsl.md rule 13a): a footnote on an entity the
                // chart can't mark, as the child's own validation would say.
                for (const { prop, value, type, othersRemain } of undrawableFootnoteTargets(
                    edge.childFile,
                )) {
                    const args: [{ value: string; type: string }] = [{ value, type }];
                    const code = othersRemain ? 'NL.W0710' : 'NL.E0506';
                    out.push({
                        severity: othersRemain ? 'warning' : 'error',
                        message: tr('en-US', code, ...args),
                        sourcePath: edge.childAbs,
                        ...nodeLocation(prop),
                        code,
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
 * - every `default` line a layout scope's config took from another file,
 *   checked against the statuses of the file that owns the scope, since it
 *   applies to that scope's entities. The scopes are the root and each
 *   `roadmap:isolate` region (nested ones included), which keeps its own
 *   config. The root scope is skipped when the root has no roadmap section
 *   (a shared config checked on its own); a scope whose file failed to
 *   parse is skipped. A position already reported is not reported again.
 */
export function checkIncludedStatuses(
    rootFile: NowlineFile,
    rootAbs: string,
    rootConfig: ResolvedConfig,
    rootContent: ResolvedContent,
    edges: ReadonlyMap<string, readonly WaveIncludeEdge[]>,
    files: ReadonlyMap<NowlineFile, string>,
    displayName: (abs: string) => string,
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

    const checkScope = (
        scopeFile: NowlineFile,
        scopeAbs: string,
        config: ResolvedConfig,
        content: ResolvedContent,
    ): void => {
        if (scopeFile.roadmapDecl && !hasParseErrors(scopeFile)) {
            for (const decl of config.defaults.values()) {
                const declFile = AstUtils.findRootNode(decl) as NowlineFile;
                if (declFile === scopeFile) continue;
                const declAbs = files.get(declFile);
                if (declAbs === undefined || hasParseErrors(declFile)) continue;
                for (const { prop, property, value } of mergedDefaultStatusProblems(
                    decl,
                    scopeFile,
                )) {
                    const at = nodeLocation(prop, property);
                    if (reported.has(key(declAbs, at))) continue;
                    push(declAbs, at, {
                        kind: 'merged',
                        value,
                        entity: decl.entityType,
                        root: displayName(scopeAbs),
                    });
                }
            }
        }
        for (const region of content.isolatedRegions) {
            const regionFile = region.content.roadmap
                ? (AstUtils.findRootNode(region.content.roadmap) as NowlineFile)
                : undefined;
            const regionAbs = regionFile && files.get(regionFile);
            if (regionFile && regionAbs !== undefined) {
                checkScope(regionFile, regionAbs, region.config, region.content);
            }
        }
    };
    checkScope(rootFile, rootAbs, rootConfig, rootContent);
    return out;
}
