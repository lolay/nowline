// The kernel's window and split wording comes from `@nowline/config`'s rules
// (window-rules.ts); these pin that the exports it has always had still say
// what they said, and that its SplitError is the rules' own class.

import { SplitError as RulesSplitError } from '@nowline/config/window-rules';
import { describe, expect, it } from 'vitest';
import {
    CutoffBeforeStartError,
    describeCutoffBeforeStart,
    describeStartBoundAfterCutoff,
    describeStartBoundAfterEnd,
    SPLIT_FORMATS,
    SplitError,
    StartBoundAfterCutoffError,
    StartBoundAfterEndError,
    splitFormatMessage,
    UNTIL_FORMATS,
    untilFormatMessage,
    WINDOW_FORMATS,
    windowFormatMessage,
} from '../src/index.js';

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

describe('the kernel window exports', () => {
    it('holds the lists the rules own', () => {
        expect(WINDOW_FORMATS).toStrictEqual(['svg', 'png', 'pdf', 'pptx', 'html']);
        expect(UNTIL_FORMATS).toBe(WINDOW_FORMATS);
        expect(SPLIT_FORMATS).toStrictEqual(['pdf', 'pptx']);
    });

    it('re-exports the rules SplitError', () => {
        expect(SplitError).toBe(RulesSplitError);
    });

    it('words the format errors as it always did', () => {
        expect(windowFormatMessage('from', 'xlsx')).toBe(
            '--from applies to svg, png, pdf, pptx and html, not xlsx.',
        );
        expect(untilFormatMessage('json')).toBe(
            '--until applies to svg, png, pdf, pptx and html, not json.',
        );
        expect(splitFormatMessage('svg')).toBe('--split applies to pdf and pptx, not svg.');
    });

    it('words the typed errors as it always did, and names the bounds it is told to', () => {
        const start = day('2026-03-02');
        const early = day('2026-01-01');
        expect(describeCutoffBeforeStart(new CutoffBeforeStartError(early, start))).toBe(
            "--until 2026-01-01 is before the roadmap's start, 2026-03-02",
        );
        expect(
            describeCutoffBeforeStart(new CutoffBeforeStartError(early, start), {
                until: 'config until',
            }),
        ).toBe("config until 2026-01-01 is before the roadmap's start, 2026-03-02");
        expect(describeStartBoundAfterEnd(new StartBoundAfterEndError(start, early))).toBe(
            "--from 2026-03-02 is after the roadmap's end, 2026-01-01",
        );
        expect(
            describeStartBoundAfterCutoff(new StartBoundAfterCutoffError(start, early), {
                from: 'config from',
            }),
        ).toBe('config from 2026-03-02 is after --until 2026-01-01');
    });
});
