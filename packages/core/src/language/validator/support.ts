// Support code the validator's checks share: diagnostic emission and the
// roadmap start lookup (specs/core-ast-utilities.md §3.6). Moved out of
// nowline-validator.ts as-is.

import type { AstNode, Properties, ValidationAcceptor } from 'langium';
import type { EntityProperty } from '../../generated/ast.js';
import { acceptTr, type DiagnosticInfo } from '../accept-tr.js';
import type { BreakFinding } from '../breaks.js';
import { describeNode } from '../validator-utils.js';
import type { WaveFinding } from '../waves.js';

export { acceptTr, type DiagnosticInfo } from '../accept-tr.js';
export { resolveLocalStart, type StartState } from '../inline-date-pins.js';

// Translate a wave-rule finding (`waves.ts`) into a diagnostic. Coded
// findings go through `acceptTr`; the one uncoded rule (WV8) keeps its
// fixed English text, like the rest of rule 23.
export function acceptWaveFinding(accept: ValidationAcceptor, finding: WaveFinding): void {
    const info: DiagnosticInfo = {
        node: finding.node,
        ...(finding.property === undefined
            ? {}
            : { property: finding.property as Properties<AstNode> }),
    };
    if ('message' in finding) {
        accept(finding.severity, finding.message, info);
        return;
    }
    // The finding's `args` is the code's argument object; the union of codes
    // does not narrow through the generic, so widen it to one code here.
    acceptTr(accept, finding.severity, info, finding.code as 'NL.E1100', finding.args as never);
}

// Translate a break-rule finding (`breaks.ts`) into a diagnostic.
export function acceptBreakFinding(accept: ValidationAcceptor, finding: BreakFinding): void {
    const info: DiagnosticInfo = {
        node: finding.node,
        ...(finding.property === undefined
            ? {}
            : { property: finding.property as Properties<AstNode> }),
        ...(finding.index === undefined ? {} : { index: finding.index }),
    };
    acceptTr(accept, finding.severity, info, finding.code as 'NL.E1200', finding.args as never);
}

export function locationOf(node: AstNode): string {
    const cst = node.$cstNode;
    if (cst) {
        return `line ${cst.range.start.line + 1}`;
    }
    return 'unknown location';
}

/**
 * `description:` written as a property on a `symbol` or `color` line: the
 * indented `description "text"` directive is the only form anything reads, so
 * the key draws NL.W0700 with the directive hint, as on every other entity.
 */
export function warnDescriptionProperty(
    node: { $type: string; name?: string; title?: string },
    prop: EntityProperty,
    accept: ValidationAcceptor,
): void {
    acceptTr(accept, 'warning', { node: prop, property: 'key' }, 'NL.W0700', {
        key: 'description',
        entity: describeNode(node),
        suggested: '',
        directive: true,
    });
}
