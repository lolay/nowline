// Breaks across includes (specs/break.md §5, §4.5). An included file is parsed
// with `validation:false`, so the validator never sees its breaks; the include
// resolver calls `checkIncludedBreaks` once per root pipeline to run BK2 to BK7
// on every participating child, as `runResolverWaveChecks` does for the wave
// rules. References resolve inside each file (NL.E0302 never crosses one), and
// the unresolved ones come from `checkIncludedReferences`.
//
// Each diagnostic is coded (`code` + `args`), so `isRoutedResolveDiagnostic`
// routes it like a validator diagnostic.

import type { NowlineFile } from '../generated/ast.js';
import { tr } from '../i18n/index.js';
import { evaluateBreaks } from './breaks.js';
import type { ResolveDiagnostic } from './include-resolver.js';
import { childStart } from './include-values.js';
import { nodeLocation, type WaveIncludeEdge } from './include-waves.js';
import { resolveLocalStart, type StartState } from './inline-date-pins.js';

/**
 * BK2 to BK7 for every participating child reachable from the root through
 * merge and isolate edges, each file once, in include order. A child that
 * failed include rule 12 (`failed`) is skipped: its waves are not the root's.
 * The root's own breaks are the validator's.
 */
export function checkIncludedBreaks(
    rootFile: NowlineFile,
    rootAbs: string,
    edges: ReadonlyMap<string, readonly WaveIncludeEdge[]>,
    failed: ReadonlySet<string>,
): ResolveDiagnostic[] {
    const out: ResolveDiagnostic[] = [];
    const seen = new Set<string>([rootAbs]);
    const check = (file: NowlineFile, abs: string, start: StartState): void => {
        for (const f of evaluateBreaks(file, start)) {
            const args = [f.args] as [never];
            out.push({
                severity: f.severity,
                message: tr('en-US', f.code as 'NL.E1200', ...args),
                sourcePath: abs,
                ...nodeLocation(f.node, f.property, f.index),
                code: f.code,
                args,
            });
        }
    };
    const walk = (abs: string, file: NowlineFile, start: StartState): void => {
        for (const edge of edges.get(abs) ?? []) {
            if (edge.mode === 'ignore' || !edge.participates || seen.has(edge.childAbs)) continue;
            seen.add(edge.childAbs);
            // The start the child is judged against: its own, else its parent's.
            const own = childStart(file, edge, start);
            if (!failed.has(edge.childAbs)) check(edge.childFile, edge.childAbs, own);
            walk(edge.childAbs, edge.childFile, own);
        }
    };
    walk(rootAbs, rootFile, resolveLocalStart(rootFile));
    return out;
}
