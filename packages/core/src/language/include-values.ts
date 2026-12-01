// Property values in included content (specs/dsl.md, Include rule 17). An
// included file is parsed without validation, so the include resolver runs the
// validator's generic value checks (`property-values.ts`: NL.E0400 "Invalid
// duration" and its siblings) over each one, in that file, as checking it on
// its own would.

import { type AstNode, AstUtils, type ValidationAcceptor } from 'langium';
import {
    isEntityProperty,
    isNonWorkingDeclaration,
    isStyleProperty,
    isWorkingDeclaration,
} from '../generated/ast.js';
import type { ResolveDiagnostic } from './include-resolver.js';
import { hasParseErrors, nodeLocation, type WaveIncludeEdge } from './include-waves.js';
import { inlineDatePins, UNJUDGED_START } from './inline-date-pins.js';
import {
    calendarDateValues,
    checkPropertyValues,
    checkStylePropertyEnum,
} from './property-values.js';

/**
 * Every value error the validator reports on a property, for each file
 * reachable from the root through any include edge (`merge`, `isolate` and
 * `ignore` alike), each file once. An ignored child's config is still merged,
 * and a file the parent names must stay valid on its own, as for Include
 * rule 13. A child that failed to parse is skipped: a partial AST could
 * report a value the parser mangled. The root's own values are the
 * validator's.
 */
export function checkIncludedValues(
    rootAbs: string,
    edges: ReadonlyMap<string, readonly WaveIncludeEdge[]>,
): ResolveDiagnostic[] {
    const out: ResolveDiagnostic[] = [];
    const seen = new Set<string>([rootAbs]);
    const walk = (abs: string): void => {
        for (const edge of edges.get(abs) ?? []) {
            if (seen.has(edge.childAbs)) continue;
            seen.add(edge.childAbs);
            if (!hasParseErrors(edge.childFile)) {
                const accept: ValidationAcceptor = (severity, message, info) => {
                    if (severity !== 'error' && severity !== 'warning') return;
                    const data = info.data as { code?: string; args?: unknown[] } | undefined;
                    out.push({
                        severity,
                        message,
                        sourcePath: edge.childAbs,
                        ...nodeLocation(
                            info.node as AstNode,
                            info.property as string | undefined,
                            info.index,
                        ),
                        ...(data?.code === undefined
                            ? {}
                            : { code: data.code as never, args: data.args ?? [] }),
                        // Uncoded value messages (capacity, utilization) are routed too.
                        rule: 'value',
                    });
                };
                for (const node of AstUtils.streamAllContents(edge.childFile)) {
                    if (isEntityProperty(node)) checkPropertyValues(node, accept);
                    else if (isStyleProperty(node))
                        checkStylePropertyEnum(node, accept, { unknownKeys: false });
                    else if (isNonWorkingDeclaration(node) || isWorkingDeclaration(node)) {
                        calendarDateValues(node, accept);
                    }
                }
                // Inline dates on after:/before: (NL.E0405, NL.E0410, NL.E0411). The
                // start rules (NL.E0412, NL.E0413) are not run: a child without a
                // `roadmap` takes its start from its parent.
                inlineDatePins(edge.childFile, accept, UNJUDGED_START);
            }
            walk(edge.childAbs);
        }
    };
    walk(rootAbs);
    return out;
}
