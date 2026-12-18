// Property value errors in included content (specs/dsl.md, Include rule 17).
// An included file is parsed without validation, so the include resolver runs
// the validator's generic value checks over it and reports each error in that
// file, at the property's line and column.

import * as path from 'node:path';
import { URI } from 'langium';
import { describe, expect, it } from 'vitest';
import type { NowlineFile } from '../../src/generated/ast.js';
import { tr } from '../../src/i18n/index.js';
import {
    isRoutedResolveDiagnostic,
    type ResolveResult,
    resolveIncludes,
} from '../../src/language/include-resolver.js';
import { localizeResolveDiagnostic } from '../../src/language/waves-plan.js';
import { getServices, parse } from '../helpers.js';

const abs = (rel: string): string => path.resolve('/root', rel);

async function resolveAt(
    files: Record<string, string>,
    main = 'host.nowline',
): Promise<ResolveResult> {
    const { Nowline, shared } = getServices();
    const doc = shared.workspace.LangiumDocumentFactory.fromString<NowlineFile>(
        files[main],
        URI.file(abs(main)),
    );
    await shared.workspace.DocumentBuilder.build([doc], { validation: false });
    return resolveIncludes(doc.parseResult.value, abs(main), {
        services: Nowline,
        readFile: async (p) => {
            const rel = path.relative('/root', p).split(path.sep).join('/');
            if (!(rel in files)) throw new Error(`File not found: ${rel}`);
            return files[rel];
        },
    });
}

/** `[file, 0-based line, code]` of every value diagnostic the resolver reports. */
function values(result: ResolveResult): Array<[string, number | undefined, string | undefined]> {
    return result.diagnostics
        .filter((d) => d.rule === 'value')
        .map((d) => [path.basename(d.sourcePath), d.line, d.code]);
}

const host = (include: string) =>
    [
        'nowline v1',
        '',
        `include "./child.nowline"${include}`,
        '',
        'roadmap host "Host" start:2026-01-05',
        '',
        'swimlane core "Core"',
        '  item api "API" duration:3w',
        '',
    ].join('\n');

// The issue's repro.
const child = [
    'nowline v1',
    '',
    'roadmap c "c" start:2026-01-05',
    '',
    'swimlane s "S"',
    '  item x "X" duration:wat',
    '',
].join('\n');

describe('property values in included files', () => {
    it.each(['', ' roadmap:isolate', ' roadmap:ignore', ' config:ignore', ' config:isolate'])(
        'reports an invalid duration in the child, at its line (include%s)',
        async (include) => {
            const r = await resolveAt({ 'host.nowline': host(include), 'child.nowline': child });
            expect(values(r)).toEqual([['child.nowline', 5, 'NL.E0400']]);
            const d = r.diagnostics.find((x) => x.rule === 'value');
            expect(d?.severity).toBe('error');
            expect(d?.sourcePath).toBe(abs('child.nowline'));
            expect(d?.range?.start).toEqual({ line: 5, character: 22 });
            expect(d?.message).toBe(tr('en-US', 'NL.E0400', { value: 'wat' }));
            expect(d && isRoutedResolveDiagnostic(d)).toBe(true);
            expect(d && localizeResolveDiagnostic('fr', d)).toBe(
                tr('fr', 'NL.E0400', { value: 'wat' }),
            );
        },
    );

    it('checks the child as the child alone does', async () => {
        const alone = await parse(child);
        const codes = alone.diagnostics.map((d) => (d.data as { code?: string })?.code);
        const r = await resolveAt({ 'host.nowline': host(''), 'child.nowline': child });
        expect(values(r).map(([, , code]) => code)).toEqual(codes);
    });

    it('reports a bad date, effort, scale, link, calendar and style enum', async () => {
        const bad = [
            'nowline v1',
            '',
            'config',
            '',
            'style chip',
            '  border: wavy',
            '',
            'roadmap c "c" start:2026-02-30',
            '',
            'swimlane s "S"',
            '  item a "A" duration:1w remaining:bogus',
            '  item b "B" duration:1w link:"javascript:alert(1)"',
            '',
        ].join('\n');
        const r = await resolveAt({
            'host.nowline': host(' roadmap:ignore'),
            'child.nowline': bad,
        });
        expect(values(r).map(([, line, code]) => [line, code])).toEqual([
            [5, 'NL.E0802'],
            [7, 'NL.E0405'],
            [10, 'NL.E0403'],
            [11, 'NL.E0414'],
        ]);
    });

    it('routes the uncoded capacity messages too', async () => {
        const bad = child.replace('duration:wat', 'duration:1w capacity:0');
        const r = await resolveAt({ 'host.nowline': host(''), 'child.nowline': bad });
        const d = r.diagnostics.find((x) => x.rule === 'value');
        expect(d?.code).toBeUndefined();
        expect(d?.message).toContain('capacity');
        expect(d && isRoutedResolveDiagnostic(d)).toBe(true);
    });

    it('lets none unset a key, and rejects it inside a list, as the child alone does', async () => {
        const unset = child.replace('duration:wat', 'duration:1w capacity:none labels:[none]');
        const r = await resolveAt({ 'host.nowline': host(''), 'child.nowline': unset });
        expect(values(r)).toEqual([['child.nowline', 5, 'NL.E0415']]);
    });

    it('reports a malformed duration on a break in an included file', async () => {
        const withBreak = child.replace(
            'duration:wat',
            'duration:1w\n    break after:1w duration:oops',
        );
        const r = await resolveAt({ 'host.nowline': host(''), 'child.nowline': withBreak });
        expect(values(r)).toEqual([['child.nowline', 6, 'NL.E0400']]);
    });

    it('reports an impossible, doubled, misplaced or too early inline date', async () => {
        const dated = [
            'nowline v1',
            '',
            'swimlane s "S"',
            '  item a "A" duration:1w after:2026-02-30',
            '  item b "B" duration:1w after:[2026-03-02, 2026-03-09]',
            '  item c "C" duration:1w after:2020-01-01',
            '',
            'milestone m "M" after:2026-03-01',
            '',
        ].join('\n');
        // The child declares no roadmap, so the parent's start applies: the
        // date before it is NL.E0413 (see include-start-dates.test.ts).
        const r = await resolveAt({ 'host.nowline': host(''), 'child.nowline': dated });
        expect(values(r).map(([, line, code]) => [line, code])).toEqual([
            [3, 'NL.E0405'],
            [4, 'NL.E0410'],
            [5, 'NL.E0413'],
            [7, 'NL.E0411'],
        ]);
    });

    it('points at the offending list element and checks calendar date lists, as the child alone does', async () => {
        const listed = [
            'nowline v1',
            '',
            'config',
            '',
            'non-working date:[2026-01-01, 2026-02-30]',
            'non-working start:[2026-03-32] end:2026-04-01',
            '',
            'roadmap c "c" start:2026-01-05',
            '',
            'swimlane s "S"',
            '  item a "A" duration:1w after:[2026-02-30]',
            '',
        ].join('\n');
        const alone = await parse(listed);
        const r = await resolveAt({ 'host.nowline': host(''), 'child.nowline': listed });
        const got = r.diagnostics.filter((d) => d.rule === 'value').map((d) => [d.code, d.range]);
        // The resolver reports in source order; the validator in the order it checks.
        const want = alone.diagnostics
            .map((d) => [(d.data as { code?: string })?.code, d.range] as const)
            .sort((a, b) => a[1].start.line - b[1].start.line);
        expect(got).toEqual(want);
        expect(got.map(([code]) => code)).toEqual(['NL.E0405', 'NL.E0405', 'NL.E0405']);
        // The element, not the whole list: `2026-02-30` in the calendar `date:` list.
        expect(got[0][1]?.start).toEqual({ line: 4, character: 30 });
    });

    it('leaves an unknown style key to the root, as the unknown-key warnings are', async () => {
        const unknownKey = [
            'nowline v1',
            '',
            'config',
            '',
            'style chip',
            '  sparkle: lots',
            '  border: wavy',
            '',
            'roadmap c "c" start:2026-01-05',
            '',
            'swimlane s "S"',
            '  item a "A" duration:1w',
            '',
        ].join('\n');
        const r = await resolveAt({ 'host.nowline': host(''), 'child.nowline': unknownKey });
        expect(values(r)).toEqual([['child.nowline', 6, 'NL.E0802']]);
    });

    it('skips the value of a raw style key the child ignores (NL.E0804 alone)', async () => {
        const raw = [
            'nowline v1',
            '',
            'config',
            '',
            'default item border:wavy',
            '',
            'roadmap c "c" start:2026-01-05',
            '',
            'milestone m date:2026-02-02 hide:bogus',
            '',
            'swimlane s "S"',
            '  item a "A" duration:1w border:wavy bg:nope',
            '  item b "B" duration:1w hide:bogus',
            '',
        ].join('\n');
        const r = await resolveAt({ 'host.nowline': host(''), 'child.nowline': raw });
        // The `default` line and the item's own `hide:` are read, so they stay checked.
        expect(values(r)).toEqual([
            ['child.nowline', 4, 'NL.E0802'],
            ['child.nowline', 8, 'NL.E0804'],
            ['child.nowline', 11, 'NL.E0804'],
            ['child.nowline', 11, 'NL.E0804'],
            ['child.nowline', 12, 'NL.E0802'],
        ]);
    });

    it('reports a grandchild, and a file reached twice only once', async () => {
        const mid = (inc: string) =>
            [
                'nowline v1',
                '',
                `include "${inc}"`,
                '',
                'swimlane m "M"',
                '  item mm duration:1w',
                '',
            ].join('\n');
        const leaf = ['nowline v1', '', 'swimlane l "L"', '  item ll duration:nope', ''].join('\n');
        const hostFile = [
            'nowline v1',
            '',
            'include "./a.nowline"',
            'include "./b.nowline"',
            '',
            'roadmap host "Host" start:2026-01-05',
            '',
            'swimlane core "Core"',
            '  item api duration:3w',
            '',
        ].join('\n');
        const r = await resolveAt({
            'host.nowline': hostFile,
            'a.nowline': mid('./leaf.nowline'),
            'b.nowline': mid('./leaf.nowline'),
            'leaf.nowline': leaf,
        });
        expect(values(r)).toEqual([['leaf.nowline', 3, 'NL.E0400']]);
    });

    it('leaves the root to the validator', async () => {
        const bad = host('').replace('duration:3w', 'duration:oops');
        const r = await resolveAt({
            'host.nowline': bad,
            'child.nowline': child.replace('wat', '1w'),
        });
        expect(values(r)).toEqual([]);
    });

    it('reports nothing for a valid child', async () => {
        const r = await resolveAt({
            'host.nowline': host(''),
            'child.nowline': child.replace('wat', '2w'),
        });
        expect(values(r)).toEqual([]);
    });

    it('skips a child that failed to parse, whose syntax error is the report', async () => {
        const broken = `${child}\n  item y "Y" duration:wat status:\n  ???\n`;
        const r = await resolveAt({ 'host.nowline': host(''), 'child.nowline': broken });
        expect(values(r)).toEqual([]);
        expect(r.diagnostics.some((d) => d.syntax !== undefined)).toBe(true);
    });
});
