// The MCP Apps preview page as Claude's Connectors Directory scans it. The scan
// reads every page a connector shows in the chat and refuses one it can't read:
// over 2048 KB, with scrambled code, or with payment code or card fields. The
// view has none, but Zod's credit card validator can ride in unused
// (scripts/bundle-ui.mjs, `trimZod`). These checks are on the built page, so a
// dependency bump that brings any of it back fails here first.

import { describe, expect, it } from 'vitest';
import { previewHtml } from '../src/preview-html.js';

const html = previewHtml();

/** Each match with the text around it, so a failure says where it came from. */
function matches(pattern: RegExp): string[] {
    return [...html.matchAll(pattern)].map((m) =>
        html.slice(Math.max(0, m.index - 40), m.index + m[0].length + 40),
    );
}

describe('the preview page a directory scan reads', () => {
    it('is well under the 2048 KB limit', () => {
        expect(Buffer.byteLength(html, 'utf8') / 1024).toBeLessThan(1536);
    });

    it('has no payment code or card fields', () => {
        expect(
            matches(
                /credit[-_ ]?card|card[-_ ]?number|\bcc-(?:number|exp|csc)\b|\bcv[vc]\b|\bstripe\b|paypal|PaymentRequest/gi,
            ),
        ).toEqual([]);
    });

    it('writes its text as UTF-8, not as escapes', () => {
        // A few dozen are real: ranges in regular expressions, such as surrogates.
        expect(matches(/\\u[0-9a-f]{4}/gi).length).toBeLessThan(200);
    });
});
