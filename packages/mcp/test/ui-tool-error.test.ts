// The line beside Download when an export fails: the tool's message, not the JSON it travels in
// (`ui/tool-error.ts`). The server's error texts are the two shapes in diagnostics.ts.

import { describe, expect, it } from 'vitest';
import { toolErrorMessage } from '../src/ui/tool-error.js';

describe('toolErrorMessage', () => {
    it('reads error.message from a tool error envelope', () => {
        const text = JSON.stringify(
            { ok: false, error: { code: 'NL.MCP.INPUT', message: 'from must be a date' } },
            null,
            2,
        );
        expect(toolErrorMessage(text)).toBe('from must be a date');
    });

    it('reads the first error diagnostic of a roadmap that does not validate', () => {
        const text = JSON.stringify(
            {
                ok: false,
                path: '/nowline/unnamed.nowline',
                diagnostics: [
                    { severity: 'warning', message: 'a warning first' },
                    { severity: 'error', message: 'Unknown dependency "nope".' },
                    { severity: 'error', message: 'a second error' },
                ],
            },
            null,
            2,
        );
        expect(toolErrorMessage(text)).toBe('Unknown dependency "nope".');
    });

    it('falls back to the text, whitespace collapsed, when it is not an envelope', () => {
        expect(toolErrorMessage('Export\n  failed:   out of memory')).toBe(
            'Export failed: out of memory',
        );
        expect(toolErrorMessage('{ "ok": false }')).toBe('{ "ok": false }');
        expect(toolErrorMessage('{ "ok": false, "diagnostics": [] }')).toBe(
            '{ "ok": false, "diagnostics": [] }',
        );
        expect(toolErrorMessage('42')).toBe('42');
        expect(toolErrorMessage('')).toBe('');
    });
});
