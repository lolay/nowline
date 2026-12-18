import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
    CutoffBeforeStartError,
    StartBoundAfterCutoffError,
    StartBoundAfterEndError,
} from '@nowline/layout';
import { describe, expect, it } from 'vitest';
import {
    checkPageBreakIds,
    checkPageBreakPage,
    checkPageBreakPages,
    checkSplitPage,
    checkWindowDates,
    checkWindowFormat,
    describeWindowError,
    describeWindowViolation,
    FLAG_SOURCES,
    isSplitFormat,
    isWindowFormat,
    PAGE_BREAK_FORMATS,
    PAGE_FORMATS,
    PageBreakError,
    SPLIT_FORMATS,
    SplitError,
    takesWindowOption,
    WINDOW_FORMATS,
    type WindowViolation,
    windowViolationOf,
} from '../src/index.js';
import { describeWindowViolation as describeFromSubpath } from '../src/window-rules.js';

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

describe('the format lists', () => {
    it('lists the drawn formats, and the paged ones for split', () => {
        expect(WINDOW_FORMATS).toStrictEqual(['svg', 'png', 'pdf', 'pptx', 'html']);
        expect(SPLIT_FORMATS).toBe(PAGE_FORMATS);
    });

    it('answers by format', () => {
        for (const format of WINDOW_FORMATS) expect(isWindowFormat(format)).toBe(true);
        for (const format of ['xlsx', 'json', 'mermaid', 'msproj', 'nowline', '']) {
            expect(isWindowFormat(format)).toBe(false);
        }
        expect(isSplitFormat('pdf')).toBe(true);
        expect(isSplitFormat('pptx')).toBe(true);
        expect(isSplitFormat('svg')).toBe(false);
    });

    it('takesWindowOption sends from and until to the drawn formats and split to the paged ones', () => {
        expect(takesWindowOption('from', 'svg')).toBe(true);
        expect(takesWindowOption('until', 'html')).toBe(true);
        expect(takesWindowOption('split', 'svg')).toBe(false);
        expect(takesWindowOption('split', 'pdf')).toBe(true);
        expect(takesWindowOption('from', 'xlsx')).toBe(false);
    });

    it('is exported from the main entry and the subpath alike', () => {
        expect(describeFromSubpath).toBe(describeWindowViolation);
    });
});

describe('checkWindowFormat', () => {
    it('is undefined for a format that takes the option', () => {
        expect(checkWindowFormat('until', 'png')).toBeUndefined();
        expect(checkWindowFormat('split', 'pptx')).toBeUndefined();
    });

    it('returns the format violation otherwise', () => {
        expect(checkWindowFormat('from', 'xlsx')).toStrictEqual({
            rule: 'format',
            option: 'from',
            format: 'xlsx',
        });
        expect(checkWindowFormat('split', 'svg')).toStrictEqual({
            rule: 'format',
            option: 'split',
            format: 'svg',
        });
    });
});

describe('checkWindowDates', () => {
    it('accepts no dates, and from at or before until', () => {
        expect(checkWindowDates({})).toBeUndefined();
        expect(checkWindowDates({ from: day('2026-03-01') })).toBeUndefined();
        expect(
            checkWindowDates({ from: day('2026-03-01'), until: day('2026-03-02') }),
        ).toBeUndefined();
        // From equal to until draws one day.
        expect(
            checkWindowDates({ from: day('2026-03-01'), until: day('2026-03-01') }),
        ).toBeUndefined();
    });

    it('rejects from after until', () => {
        const from = day('2026-03-02');
        const until = day('2026-03-01');
        expect(checkWindowDates({ from, until })).toStrictEqual({
            rule: 'from-after-until',
            from,
            until,
        });
    });

    it('compares by UTC day, not by instant', () => {
        // Same UTC day at different times: not after.
        expect(
            checkWindowDates({
                from: new Date('2026-03-01T22:00:00Z'),
                until: new Date('2026-03-01T01:00:00Z'),
            }),
        ).toBeUndefined();
        expect(
            checkWindowDates({
                from: new Date('2026-03-02T00:00:00Z'),
                until: new Date('2026-03-01T23:59:59Z'),
            })?.rule,
        ).toBe('from-after-until');
    });

    it('rejects split dates that do not ascend, and names the pair', () => {
        const date = day('2026-02-10');
        const previous = day('2026-03-10');
        expect(checkWindowDates({ split: [previous, date] })).toStrictEqual({
            rule: 'split-order',
            date,
            previous,
        });
    });

    it('rejects a repeated split date, even at another time of day', () => {
        expect(
            checkWindowDates({
                split: [new Date('2026-03-10T00:00:00Z'), new Date('2026-03-10T18:00:00Z')],
            })?.rule,
        ).toBe('split-order');
    });

    it('needs from before the first split date', () => {
        const first = day('2026-03-10');
        expect(checkWindowDates({ from: day('2026-03-09'), split: [first] })).toBeUndefined();
        expect(checkWindowDates({ from: first, split: [first] })).toStrictEqual({
            rule: 'from-not-before-split',
            from: first,
            first,
        });
    });

    it('needs until on or after the last split date', () => {
        const last = day('2026-04-10');
        const split = [day('2026-03-10'), last];
        expect(checkWindowDates({ until: last, split })).toBeUndefined();
        expect(checkWindowDates({ until: day('2026-04-09'), split })).toStrictEqual({
            rule: 'until-before-split',
            until: day('2026-04-09'),
            last,
        });
    });

    it('reports in order: from after until, split order, from, until', () => {
        const split = [day('2026-03-10'), day('2026-03-01')];
        // Everything wrong at once: from-after-until wins.
        expect(
            checkWindowDates({ from: day('2026-05-01'), until: day('2026-04-01'), split })?.rule,
        ).toBe('from-after-until');
        // Without a from after until, split order wins over the bound checks.
        expect(
            checkWindowDates({ from: day('2026-03-20'), until: day('2026-03-25'), split })?.rule,
        ).toBe('split-order');
        // from-not-before-split is reported before until-before-split.
        expect(
            checkWindowDates({
                from: day('2026-03-10'),
                until: day('2026-03-11'),
                split: [day('2026-03-10'), day('2026-03-20')],
            })?.rule,
        ).toBe('from-not-before-split');
    });

    it('ignores an empty split', () => {
        expect(checkWindowDates({ from: day('2026-03-01'), split: [] })).toBeUndefined();
    });
});

describe('checkSplitPage', () => {
    it('refuses a split on a content-sized page', () => {
        expect(checkSplitPage([day('2026-03-10')], true)).toStrictEqual({
            rule: 'split-needs-fixed-page',
        });
    });

    it('accepts a fixed page, and no split', () => {
        expect(checkSplitPage([day('2026-03-10')], false)).toBeUndefined();
        expect(checkSplitPage(undefined, true)).toBeUndefined();
        expect(checkSplitPage([], true)).toBeUndefined();
    });
});

describe('describeWindowViolation', () => {
    const a = day('2026-03-02');
    const b = day('2026-01-01');
    const cases: [WindowViolation, string][] = [
        [
            { rule: 'format', option: 'until', format: 'xlsx' },
            '--until applies to svg, png, pdf, pptx and html, not xlsx.',
        ],
        [
            { rule: 'format', option: 'from', format: 'json' },
            '--from applies to svg, png, pdf, pptx and html, not json.',
        ],
        [
            { rule: 'format', option: 'split', format: 'svg' },
            '--split applies to pdf and pptx, not svg.',
        ],
        [
            { rule: 'from-after-until', from: a, until: b },
            '--from 2026-03-02 is after --until 2026-01-01',
        ],
        [
            { rule: 'until-before-start', until: b, start: a },
            "--until 2026-01-01 is before the roadmap's start, 2026-03-02",
        ],
        [
            { rule: 'from-after-end', from: a, end: b },
            "--from 2026-03-02 is after the roadmap's end, 2026-01-01",
        ],
        [
            { rule: 'split-order', date: b, previous: a },
            '--split dates must be ascending with no repeats; 2026-01-01 follows 2026-03-02',
        ],
        [
            { rule: 'from-not-before-split', from: a, first: b },
            '--from 2026-03-02 must be before the first --split date, 2026-01-01',
        ],
        [
            { rule: 'until-before-split', until: b, last: a },
            '--until 2026-01-01 must be on or after the last --split date, 2026-03-02',
        ],
        [
            { rule: 'split-after-end', date: a, end: b },
            "--split 2026-03-02 is after the roadmap's end, 2026-01-01",
        ],
        [
            { rule: 'split-not-after-start', date: b, start: a },
            "--split 2026-01-01 is on or before the roadmap's start, 2026-03-02",
        ],
        [
            { rule: 'split-needs-fixed-page' },
            '--split needs a fixed page size, not --page-size content.',
        ],
    ];

    it.each(cases)('words %j as the flags do with no sources', (violation, sentence) => {
        expect(describeWindowViolation(violation)).toBe(sentence);
        expect(describeWindowViolation(violation, {})).toBe(sentence);
        expect(describeWindowViolation(violation, FLAG_SOURCES)).toBe(sentence);
    });

    it('names a config value by its key', () => {
        const rc = {
            from: { kind: 'rc', key: 'from' },
            until: { kind: 'rc', key: 'until' },
        } as const;
        expect(describeWindowViolation({ rule: 'from-after-until', from: a, until: b }, rc)).toBe(
            'config from 2026-03-02 is after config until 2026-01-01',
        );
        expect(
            describeWindowViolation({ rule: 'until-before-start', until: b, start: a }, rc),
        ).toBe("config until 2026-01-01 is before the roadmap's start, 2026-03-02");
    });

    it('names each value by its own source, and the rest by their flags', () => {
        expect(
            describeWindowViolation(
                { rule: 'from-not-before-split', from: a, first: b },
                { split: { kind: 'rc', key: 'split' } },
            ),
        ).toBe('--from 2026-03-02 must be before the first config split date, 2026-01-01');
        expect(
            describeWindowViolation(
                { rule: 'until-before-split', until: b, last: a },
                {
                    until: { kind: 'rc', key: 'until' },
                    split: { kind: 'flag', name: '--split' },
                },
            ),
        ).toBe('config until 2026-01-01 must be on or after the last --split date, 2026-03-02');
    });

    it('names the page size by the format block that set it', () => {
        expect(
            describeWindowViolation(
                { rule: 'split-needs-fixed-page' },
                { pageSize: { kind: 'rc', key: 'pdf.page-size' } },
            ),
        ).toBe('--split needs a fixed page size, not config pdf.page-size content.');
        expect(
            describeWindowViolation(
                { rule: 'split-needs-fixed-page' },
                {
                    split: { kind: 'rc', key: 'split' },
                    pageSize: { kind: 'argument', name: 'pdf.pageSize' },
                },
            ),
        ).toBe('config split needs a fixed page size, not pdf.pageSize content.');
    });

    it('names an argument, a setting and an input as they are called', () => {
        const violation = { rule: 'from-after-until', from: a, until: b } as const;
        expect(
            describeWindowViolation(violation, {
                from: { kind: 'argument', name: 'from' },
                until: { kind: 'setting', name: 'nowline.preview.until' },
            }),
        ).toBe('from 2026-03-02 is after nowline.preview.until 2026-01-01');
        expect(
            describeWindowViolation(
                { rule: 'format', option: 'until', format: 'xlsx' },
                { until: { kind: 'input', name: 'until' } },
            ),
        ).toBe('until applies to svg, png, pdf, pptx and html, not xlsx.');
    });
});

describe('describeWindowError and windowViolationOf', () => {
    const start = day('2026-03-02');
    const early = day('2026-01-01');

    it('maps each layout error to its sentence', () => {
        expect(describeWindowError(new CutoffBeforeStartError(early, start))).toBe(
            "--until 2026-01-01 is before the roadmap's start, 2026-03-02",
        );
        expect(describeWindowError(new StartBoundAfterEndError(start, early))).toBe(
            "--from 2026-03-02 is after the roadmap's end, 2026-01-01",
        );
        expect(describeWindowError(new StartBoundAfterCutoffError(start, early))).toBe(
            '--from 2026-03-02 is after --until 2026-01-01',
        );
    });

    it('names the sources it is given', () => {
        const sources = {
            from: { kind: 'rc', key: 'from' },
            until: { kind: 'rc', key: 'until' },
        } as const;
        expect(describeWindowError(new CutoffBeforeStartError(early, start), sources)).toBe(
            "config until 2026-01-01 is before the roadmap's start, 2026-03-02",
        );
        expect(describeWindowError(new StartBoundAfterEndError(start, early), sources)).toBe(
            "config from 2026-03-02 is after the roadmap's end, 2026-01-01",
        );
    });

    it('words a SplitError from its violation, not its flag sentence', () => {
        const err = new SplitError({ rule: 'split-after-end', date: start, end: early });
        expect(describeWindowError(err)).toBe(
            "--split 2026-03-02 is after the roadmap's end, 2026-01-01",
        );
        expect(describeWindowError(err, { split: { kind: 'rc', key: 'split' } })).toBe(
            "config split 2026-03-02 is after the roadmap's end, 2026-01-01",
        );
    });

    it('returns undefined for any other error', () => {
        expect(describeWindowError(new Error('boom'))).toBeUndefined();
        expect(describeWindowError('boom')).toBeUndefined();
        expect(describeWindowError(undefined)).toBeUndefined();
        expect(windowViolationOf(new TypeError('x'))).toBeUndefined();
    });

    it('carries the violation of each typed error', () => {
        expect(windowViolationOf(new CutoffBeforeStartError(early, start))).toStrictEqual({
            rule: 'until-before-start',
            until: early,
            start,
        });
        const violation = { rule: 'split-order', date: early, previous: start } as const;
        expect(windowViolationOf(new SplitError(violation))).toBe(violation);
    });
});

describe('SplitError', () => {
    const violation = {
        rule: 'split-not-after-start',
        date: day('2020-05-01'),
        start: day('2026-03-02'),
    } as const;

    it('words the sentence in the flags and leads the message with the package', () => {
        const err = new SplitError(violation);
        expect(err.sentence).toBe(
            "--split 2020-05-01 is on or before the roadmap's start, 2026-03-02",
        );
        expect(err.message).toBe(`@nowline/export: ${err.sentence}`);
        expect(err.name).toBe('SplitError');
        expect(err.violation).toBe(violation);
        expect(err).toBeInstanceOf(Error);
    });
});

describe('page-break', () => {
    it('applies to the paged formats, as split does', () => {
        expect(PAGE_BREAK_FORMATS).toBe(PAGE_FORMATS);
        for (const format of PAGE_FORMATS) {
            expect(takesWindowOption('pageBreak', format)).toBe(true);
            expect(checkWindowFormat('pageBreak', format)).toBeUndefined();
        }
        for (const format of ['svg', 'png', 'html', 'xlsx', 'json', 'mermaid', 'msproj']) {
            const violation = checkWindowFormat('pageBreak', format);
            expect(violation).toEqual({ rule: 'format', option: 'pageBreak', format });
            expect(describeWindowViolation(violation as WindowViolation)).toBe(
                `--page-break applies to pdf and pptx, not ${format}.`,
            );
        }
    });

    it('needs a fixed page size', () => {
        expect(checkPageBreakPage(['docs'], false)).toBeUndefined();
        expect(checkPageBreakPage(undefined, true)).toBeUndefined();
        expect(checkPageBreakPage([], true)).toBeUndefined();
        const violation = checkPageBreakPage(['docs'], true);
        expect(violation).toEqual({ rule: 'page-break-needs-fixed-page' });
        expect(describeWindowViolation(violation as WindowViolation)).toBe(
            '--page-break needs a fixed page size, not --page-size content.',
        );
        expect(
            describeWindowViolation(violation as WindowViolation, {
                pageBreak: { kind: 'rc', key: 'page-break' },
                pageSize: { kind: 'rc', key: 'pdf.page-size' },
            }),
        ).toBe('config page-break needs a fixed page size, not config pdf.page-size content.');
    });

    it('needs a pdf that pages: pages 1 always fails, unset only for an explicit value', () => {
        expect(checkPageBreakPages(['docs'], 'auto', true)).toBeUndefined();
        expect(checkPageBreakPages(undefined, 1, true)).toBeUndefined();
        expect(checkPageBreakPages([], 1, true)).toBeUndefined();
        const violation = { rule: 'page-break-needs-auto-pages' };
        expect(checkPageBreakPages(['docs'], 1, false)).toEqual(violation);
        expect(checkPageBreakPages(['docs'], 1, true)).toEqual(violation);
        expect(checkPageBreakPages(['docs'], undefined, true)).toEqual(violation);
        // A config file's ids with no page count are a stored preference.
        expect(checkPageBreakPages(['docs'], undefined, false)).toBeUndefined();
        expect(describeWindowViolation(violation as WindowViolation)).toBe(
            '--page-break needs --pages auto for pdf.',
        );
        expect(
            describeWindowViolation(violation as WindowViolation, {
                pages: { kind: 'rc', key: 'pdf.pages' },
            }),
        ).toBe('--page-break needs config pdf.pages auto for pdf.');
    });

    describe('the ids', () => {
        const valid = ['plugin', 'docs', 'support'];

        it('accepts any lane of the roadmap, the first included, in any order, repeated', () => {
            expect(checkPageBreakIds(['docs', 'support'], valid)).toBeUndefined();
            expect(checkPageBreakIds(['plugin'], valid)).toBeUndefined();
            expect(checkPageBreakIds(['support', 'docs', 'docs'], valid)).toBeUndefined();
            expect(checkPageBreakIds(undefined, valid)).toBeUndefined();
            expect(checkPageBreakIds([], valid)).toBeUndefined();
        });

        it('lists the unknown ids and the valid ones', () => {
            const violation = checkPageBreakIds(['docs', 'docz', 'docz', 'sup'], valid);
            expect(violation).toEqual({
                rule: 'page-break-unknown',
                unknown: ['docz', 'sup'],
                valid,
            });
            expect(describeWindowViolation(violation as WindowViolation)).toBe(
                '--page-break names swimlanes the roadmap does not have: "docz", "sup"; the swimlane ids are: plugin, docs, support',
            );
            expect(
                describeWindowViolation(checkPageBreakIds(['docz'], valid) as WindowViolation),
            ).toBe(
                '--page-break names a swimlane the roadmap does not have: "docz"; the swimlane ids are: plugin, docs, support',
            );
        });

        it('names each value by where it came from', () => {
            const violation = checkPageBreakIds(['docz'], valid) as WindowViolation;
            expect(
                describeWindowViolation(violation, {
                    pageBreak: { kind: 'rc', key: 'page-break' },
                }),
            ).toBe(
                'config page-break names a swimlane the roadmap does not have: "docz"; the swimlane ids are: plugin, docs, support',
            );
            expect(
                describeWindowViolation(violation, {
                    pageBreak: { kind: 'setting', name: 'nowline.export.pageBreak' },
                }),
            ).toMatch(/^nowline\.export\.pageBreak names a swimlane/);
        });

        it('says so when no swimlane has an id', () => {
            const violation = checkPageBreakIds(['docs'], []) as WindowViolation;
            expect(describeWindowViolation(violation)).toBe(
                '--page-break names a swimlane the roadmap does not have: "docs"; the swimlane ids are: none: no swimlane has an id',
            );
        });
    });

    it('PageBreakError carries the violation and is read by describeWindowError', () => {
        const violation = checkPageBreakIds(['docz'], ['docs']);
        if (!violation) throw new Error('expected a violation');
        const err = new PageBreakError(violation);
        expect(err.name).toBe('PageBreakError');
        expect(err.violation).toBe(violation);
        expect(err.message).toBe(`@nowline/export: ${err.sentence}`);
        expect(windowViolationOf(err)).toBe(violation);
        expect(describeWindowError(err, { pageBreak: { kind: 'rc', key: 'page-break' } })).toMatch(
            /^config page-break names a swimlane/,
        );
    });
});

describe('the browser-safe modules', () => {
    // The kernel reaches window-rules.ts through a subpath so its entry stays
    // free of node:fs; these three files must not import anything from node:.
    it.each(['window-rules.ts', 'export-options.ts', 'surface-options.ts'])(
        '%s imports nothing from node:',
        (file) => {
            const source = readFileSync(
                fileURLToPath(new URL(`../src/${file}`, import.meta.url)),
                'utf8',
            );
            expect(source).not.toMatch(/from\s+['"]node:/);
            expect(source).not.toMatch(/require\(\s*['"]node:/);
        },
    );
});
