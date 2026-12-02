// Property values in included content (specs/dsl.md, Include rule 17). An
// included file is parsed without validation, so the include resolver runs the
// validator's generic value checks (`property-values.ts`: NL.E0400 "Invalid
// duration" and its siblings) over each one, in that file, as checking it on
// its own would.

import { type AstNode, AstUtils, type ValidationAcceptor } from 'langium';
import type { NowlineFile } from '../generated/ast.js';
import {
    isEntityProperty,
    isNonWorkingDeclaration,
    isStyleProperty,
    isWorkingDeclaration,
} from '../generated/ast.js';
import type { ResolveDiagnostic } from './include-resolver.js';
import { hasParseErrors, nodeLocation, type WaveIncludeEdge } from './include-waves.js';
import {
    declaresStart,
    inlineDatePins,
    readStartProp,
    resolveLocalStart,
    type StartState,
    UNJUDGED_START,
} from './inline-date-pins.js';
import {
    calendarDateValues,
    checkPropertyValues,
    checkStylePropertyEnum,
} from './property-values.js';
import { checkNoRawStyleProperties, RAW_STYLE_CHECKED_TYPES } from './raw-style.js';

/**
 * The start an included file's inline dates are judged against (NL.E0412,
 * NL.E0413; Include rule 17). A file that declares a `start:` on its own
 * `roadmap` is judged by it; any other takes its start from its parent, as it
 * does when rendered. In `merge` and `isolate` the two cannot differ, since a
 * child that declares a `roadmap` must agree with its parent's `start:`
 * (rule 11); where they do, NL.E0207 is the error and the dates go
 * unjudged, as do those of a child that failed to parse and of what it
 * includes. A `roadmap:ignore` child is exempt from rule 11 and its content is
 * dropped, so a `start:` of its own, when it declares one, judges it in place of its
 * parent's; with none it takes its parent's, as any other child does.
 */
export function childStart(
    parent: NowlineFile,
    edge: WaveIncludeEdge,
    inherited: StartState,
): StartState {
    const child = edge.childFile;
    // A partial AST could hold a `start:` the parser mangled or lost (rule 13).
    if (hasParseErrors(child)) return UNJUDGED_START;
    if (
        edge.mode !== 'ignore' &&
        child.roadmapDecl &&
        readStartProp(parent.roadmapDecl) !== readStartProp(child.roadmapDecl)
    ) {
        return UNJUDGED_START;
    }
    return declaresStart(child) ? resolveLocalStart(child) : inherited;
}

/**
 * Every value error the validator reports on a property, for each file
 * reachable from the root through any include edge (`merge`, `isolate` and
 * `ignore` alike), each file once. An ignored child's config is still merged,
 * and a file the parent names must stay valid on its own, as for Include
 * rule 13. A child that failed to parse is skipped: a partial AST could
 * report a value the parser mangled. The root's own values are the
 * validator's.
 *
 * Files that render are walked first, so a file reached through both a
 * merged and an ignored include is judged by the start it renders under, not
 * by whichever include comes first. A file reachable only through `ignore`
 * edges is judged by the first of them reached.
 */
export function checkIncludedValues(
    rootFile: NowlineFile,
    rootAbs: string,
    edges: ReadonlyMap<string, readonly WaveIncludeEdge[]>,
): ResolveDiagnostic[] {
    const out: ResolveDiagnostic[] = [];
    const seen = new Set<string>([rootAbs]);
    const ignored: Array<{ parent: NowlineFile; edge: WaveIncludeEdge; start: StartState }> = [];

    const check = (edge: WaveIncludeEdge, start: StartState): void => {
        if (hasParseErrors(edge.childFile)) return;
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
            if (RAW_STYLE_CHECKED_TYPES.has(node.$type)) {
                // A raw style key is ignored; say so in the file it is in (NL.E0804).
                checkNoRawStyleProperties(
                    node as unknown as Parameters<typeof checkNoRawStyleProperties>[0],
                    accept,
                );
            }
            if (isEntityProperty(node)) checkPropertyValues(node, accept);
            else if (isStyleProperty(node)) {
                checkStylePropertyEnum(node, accept, { unknownKeys: false });
            } else if (isNonWorkingDeclaration(node) || isWorkingDeclaration(node)) {
                calendarDateValues(node, accept);
            }
        }
        // Inline dates on after:/before: (NL.E0405, NL.E0410, NL.E0411, and
        // NL.E0412 and NL.E0413 against `start`).
        inlineDatePins(edge.childFile, accept, start);
    };

    const walk = (
        abs: string,
        file: NowlineFile,
        start: StartState,
        deferIgnored: boolean,
    ): void => {
        for (const edge of edges.get(abs) ?? []) {
            if (seen.has(edge.childAbs)) continue;
            if (deferIgnored && edge.mode === 'ignore') {
                ignored.push({ parent: file, edge, start });
                continue;
            }
            seen.add(edge.childAbs);
            const own = childStart(file, edge, start);
            check(edge, own);
            walk(edge.childAbs, edge.childFile, own, deferIgnored);
        }
    };

    walk(rootAbs, rootFile, resolveLocalStart(rootFile), true);
    // Below an ignored file nothing renders, so the walk no longer defers.
    for (const { parent, edge, start } of ignored) {
        if (seen.has(edge.childAbs)) continue;
        seen.add(edge.childAbs);
        const own = childStart(parent, edge, start);
        check(edge, own);
        walk(edge.childAbs, edge.childFile, own, false);
    }
    return out;
}
