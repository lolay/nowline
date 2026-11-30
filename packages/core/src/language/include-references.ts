// References across includes (specs/dsl.md, Reference rule 1). A file's
// `after:`, `before:` and `on:` resolve against its own ids only, in every
// include mode, but an included file is parsed with `validation:false`, so
// the validator never sees it. The include resolver calls
// `checkIncludedReferences` once per root pipeline to report each included
// file's unresolved references in that file, as its own validation would.

import { tr } from '../i18n/index.js';
import type { ResolveDiagnostic } from './include-resolver.js';
import { hasParseErrors, nodeLocation, type WaveIncludeEdge } from './include-waves.js';
import {
    crowdedFootnoteTargets,
    FOOTNOTE_NUMBERS_SHOWN_MAX,
    undrawableFootnoteTargets,
    unresolvedReferences,
} from './references.js';

/**
 * NL.E0302, NL.E0506 and NL.W0706 for every file reachable from the root through `merge` and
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
                // NL.W0706 (rule 13b): more footnotes on one entity than
                // the chart shows.
                for (const { prop, value, count } of crowdedFootnoteTargets(edge.childFile)) {
                    const args: [{ value: string; count: number; max: number }] = [
                        { value, count, max: FOOTNOTE_NUMBERS_SHOWN_MAX },
                    ];
                    out.push({
                        severity: 'warning',
                        message: tr('en-US', 'NL.W0706', ...args),
                        sourcePath: edge.childAbs,
                        ...nodeLocation(prop),
                        code: 'NL.W0706',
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
