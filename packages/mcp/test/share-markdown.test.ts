// The markdown link share_roadmap returns stays one link whatever the title holds.

import { describe, expect, it } from 'vitest';
import { shareMarkdownLink } from '../src/server.js';

const URL_ = 'https://app.example.test/open#text=abc';

describe('shareMarkdownLink', () => {
    it('wraps a plain title', () => {
        expect(shareMarkdownLink('Q1 Plan', URL_)).toBe(`[Open "Q1 Plan" in Nowline](${URL_})`);
    });

    it('collapses newlines and runs of whitespace so the text stays on one line', () => {
        expect(shareMarkdownLink('Q1\n\nPlan\t  2026 ', URL_)).toBe(
            `[Open "Q1 Plan 2026" in Nowline](${URL_})`,
        );
    });

    it('backslash-escapes characters that would end or reshape the link text', () => {
        expect(shareMarkdownLink('a `b] c` *d* _e_ <f> &g', URL_)).toBe(
            `[Open "a \\\`b\\] c\\\` \\*d\\* \\_e\\_ \\<f> \\&g" in Nowline](${URL_})`,
        );
    });

    it('percent-encodes parentheses, angle brackets and spaces in the URL', () => {
        expect(shareMarkdownLink('T', 'https://x.test/open?n=a b#a(b)<c>')).toBe(
            '[Open "T" in Nowline](https://x.test/open?n=a%20b#a%28b%29%3Cc%3E)',
        );
    });
});
