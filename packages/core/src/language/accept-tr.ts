// Localized diagnostic emission shared by the validator and the leaf checks the
// include resolver also runs (property-values.ts). A leaf module: the validator
// re-exports it from validator/support.ts.

import type { AstNode, Properties, ValidationAcceptor, ValidationSeverity } from 'langium';
import type { MessageArgs, MessageCode } from '../i18n/index.js';
import { tr } from '../i18n/index.js';

/**
 * Emit a localized validator diagnostic.
 *
 * Validator runs at parse time when only the file's locale is in scope.
 * The CLI re-formats with the operator's locale before printing —
 * see `specs/localization.md` for the two-chain model. We always
 * format the en-US text now so non-CLI consumers (LSP, tests) still
 * see usable copy, and stash `{ code, args }` in `data` so the CLI
 * can swap in the operator-locale text downstream.
 */
export type DiagnosticInfo = {
    node: AstNode;
    property?: Properties<AstNode>;
    keyword?: string;
    index?: number;
};

export function acceptTr<K extends MessageCode>(
    accept: ValidationAcceptor,
    severity: ValidationSeverity,
    info: DiagnosticInfo,
    code: K,
    ...args: MessageArgs<K>
): void {
    accept(severity, tr('en-US', code, ...args), {
        ...info,
        data: { code, args },
    });
}
