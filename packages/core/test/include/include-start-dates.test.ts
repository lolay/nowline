// Inline dates against the roadmap `start:` in included files (specs/dsl.md,
// Include rule 17; Validation Rules 27 and 28, NL.E0412 and NL.E0413). A file
// that declares a `start:` on its own `roadmap` is judged by it; any other
// takes its start from its parent, as it does when rendered. A `roadmap:ignore`
// child is exempt from rule 11 and its content is dropped, so a `start:` of its
// own, when it declares one, judges it in place of its parent's; with none it
// takes its parent's.

import * as path from 'node:path';
import { URI } from 'langium';
import { describe, expect, it } from 'vitest';
import type { NowlineFile } from '../../src/generated/ast.js';
import { tr } from '../../src/i18n/index.js';
import { type ResolveResult, resolveIncludes } from '../../src/language/include-resolver.js';
import { getServices, parse } from '../helpers.js';

const abs = (rel: string): string => path.resolve('/root', rel);

async function resolveAt(files: Record<string, string>): Promise<ResolveResult> {
    const { Nowline, shared } = getServices();
    const doc = shared.workspace.LangiumDocumentFactory.fromString<NowlineFile>(
        files['host.nowline'],
        URI.file(abs('host.nowline')),
    );
    await shared.workspace.DocumentBuilder.build([doc], { validation: false });
    return resolveIncludes(doc.parseResult.value, abs('host.nowline'), {
        services: Nowline,
        readFile: async (p) => {
            const rel = path.relative('/root', p).split(path.sep).join('/');
            if (!(rel in files)) throw new Error(`File not found: ${rel}`);
            return files[rel];
        },
    });
}

/** `[file, 0-based line, code]` of each start-dependent date diagnostic. */
function startDates(r: ResolveResult): Array<[string, number | undefined, string | undefined]> {
    return r.diagnostics
        .filter((d) => d.code === 'NL.E0412' || d.code === 'NL.E0413')
        .map((d) => [path.basename(d.sourcePath), d.line, d.code]);
}

/** A root with the given includes and, when `start` is set, a roadmap start. */
const host = (includes: string[], start?: string): string =>
    [
        'nowline v1',
        '',
        ...includes.map((i) => `include ${i}`),
        '',
        `roadmap host "Host"${start ? ` start:${start}` : ''}`,
        '',
        'swimlane core "Core"',
        '  item api "API" duration:3w',
        '',
    ].join('\n');

/** A child with no `roadmap`: line 3 holds the dated item. */
const dated = (date: string): string =>
    ['nowline v1', '', 'swimlane s "S"', `  item x "X" duration:1w after:${date}`, ''].join('\n');

/** A child with its own `roadmap`: line 5 holds the dated item. */
const roadmapped = (start: string | undefined, date: string): string =>
    [
        'nowline v1',
        '',
        `roadmap c "C"${start ? ` start:${start}` : ''}`,
        '',
        'swimlane s "S"',
        `  item x "X" duration:1w after:${date}`,
        '',
    ].join('\n');

describe('inline dates against the start, in included files', () => {
    it.each(['', ' config:ignore', ' config:isolate'])(
        "a child with no roadmap is judged by its parent's start: NL.E0413 (include%s)",
        async (opts) => {
            const r = await resolveAt({
                'host.nowline': host([`"./child.nowline"${opts}`], '2026-09-07'),
                'child.nowline': dated('2026-01-05'),
            });
            expect(startDates(r)).toEqual([['child.nowline', 3, 'NL.E0413']]);
            const d = r.diagnostics.find((x) => x.code === 'NL.E0413');
            expect(d?.sourcePath).toBe(abs('child.nowline'));
            expect(d?.message).toBe(
                tr('en-US', 'NL.E0413', {
                    key: 'after',
                    date: '2026-01-05',
                    start: '2026-09-07',
                }),
            );
        },
    );

    it('accepts a date on or after the start', async () => {
        const r = await resolveAt({
            'host.nowline': host(['"./child.nowline"'], '2026-09-07'),
            'child.nowline': dated('2026-09-07'),
        });
        expect(startDates(r)).toEqual([]);
    });

    it('reports NL.E0412 when no file gives the start', async () => {
        const r = await resolveAt({
            'host.nowline': host(['"./child.nowline"']),
            'child.nowline': dated('2026-09-07'),
        });
        expect(startDates(r)).toEqual([['child.nowline', 3, 'NL.E0412']]);
    });

    it('checks the child as the child alone does, when it declares the same start', async () => {
        const child = roadmapped('2026-09-07', '2026-01-05');
        const alone = await parse(child);
        const codes = alone.diagnostics
            .map((d) => (d.data as { code?: string })?.code)
            .filter((c) => c === 'NL.E0412' || c === 'NL.E0413');
        for (const opts of ['', ' roadmap:isolate']) {
            const r = await resolveAt({
                'host.nowline': host([`"./child.nowline"${opts}`], '2026-09-07'),
                'child.nowline': child,
            });
            expect(startDates(r).map(([, , code]) => code)).toEqual(codes);
            expect(startDates(r)).toEqual([['child.nowline', 5, 'NL.E0413']]);
        }
    });

    it('reaches a grandchild, which takes the start through its parent', async () => {
        const r = await resolveAt({
            'host.nowline': host(['"./mid.nowline"'], '2026-09-07'),
            'mid.nowline': 'nowline v1\n\ninclude "./leaf.nowline"\n',
            'leaf.nowline': dated('2026-01-05'),
        });
        expect(startDates(r)).toEqual([['leaf.nowline', 3, 'NL.E0413']]);
    });

    it('leaves a start that disagrees with the parent to NL.E0207', async () => {
        const r = await resolveAt({
            'host.nowline': host(['"./child.nowline"'], '2026-09-07'),
            'child.nowline': roadmapped('2026-06-01', '2026-01-05'),
        });
        expect(r.diagnostics.map((d) => d.code)).toEqual(['NL.E0207']);
        expect(startDates(r)).toEqual([]);
    });

    it('does not judge what a child that failed to parse includes', async () => {
        // The syntax error is the child's to report, and NL.E0207 is skipped for
        // it (rule 13): its partial `start:` must not judge the leaf.
        const r = await resolveAt({
            'host.nowline': host(['"./mid.nowline"'], '2026-01-05'),
            'mid.nowline':
                'nowline v1\n\ninclude "./leaf.nowline"\n\nroadmap m "M" start:2026-09-07\n\nswimlane s "S"\n  item x "X" duration:1w ???\n',
            'leaf.nowline': dated('2026-03-02'),
        });
        expect(r.diagnostics.some((d) => d.syntax !== undefined)).toBe(true);
        expect(startDates(r)).toEqual([]);
    });

    describe('roadmap:ignore', () => {
        const ignored = '"./child.nowline" roadmap:ignore';

        it("judges the child by its own start, not the parent's", async () => {
            // Valid alone, and its content is dropped: not an error under the parent's start.
            const r = await resolveAt({
                'host.nowline': host([ignored], '2026-09-07'),
                'child.nowline': roadmapped('2026-06-01', '2026-07-06'),
            });
            expect(startDates(r)).toEqual([]);
        });

        it("reports a date before the child's own start, with that start", async () => {
            const r = await resolveAt({
                'host.nowline': host([ignored], '2026-01-05'),
                'child.nowline': roadmapped('2026-06-01', '2026-03-02'),
            });
            expect(startDates(r)).toEqual([['child.nowline', 5, 'NL.E0413']]);
            expect(r.diagnostics.find((d) => d.code === 'NL.E0413')?.args).toEqual([
                { key: 'after', date: '2026-03-02', start: '2026-06-01' },
            ]);
        });

        it("takes the parent's start when the child declares none", async () => {
            const r = await resolveAt({
                'host.nowline': host([ignored], '2026-09-07'),
                'child.nowline': dated('2026-01-05'),
            });
            expect(startDates(r)).toEqual([['child.nowline', 3, 'NL.E0413']]);
        });

        it("stays silent when the child's own start is not a real day", async () => {
            const r = await resolveAt({
                'host.nowline': host([ignored], '2026-09-07'),
                'child.nowline': roadmapped('2026-02-30', '2026-01-05'),
            });
            expect(startDates(r)).toEqual([]);
            expect(r.diagnostics.some((d) => d.code === 'NL.E0405')).toBe(true);
        });
    });

    describe('a file reached through a merged and an ignored include', () => {
        // The ignored include declares an earlier start; the merged one renders
        // the leaf, so the root's start judges it, whichever include comes first.
        const files = (order: string[]) => ({
            'host.nowline': host(order, '2026-09-07'),
            'merged.nowline': 'nowline v1\n\ninclude "./leaf.nowline"\n',
            'ignored.nowline': [
                'nowline v1',
                '',
                'include "./leaf.nowline"',
                '',
                'roadmap i "I" start:2026-06-01',
                '',
            ].join('\n'),
            'leaf.nowline': dated('2026-07-06'),
        });
        const merged = '"./merged.nowline"';
        const ignored = '"./ignored.nowline" roadmap:ignore';

        it.each([[[merged, ignored]], [[ignored, merged]]])(
            'is judged by the start it renders under (%j)',
            async (order) => {
                const r = await resolveAt(files(order));
                expect(startDates(r)).toEqual([['leaf.nowline', 3, 'NL.E0413']]);
                expect(r.diagnostics.find((d) => d.code === 'NL.E0413')?.args).toEqual([
                    { key: 'after', date: '2026-07-06', start: '2026-09-07' },
                ]);
            },
        );
    });
});
