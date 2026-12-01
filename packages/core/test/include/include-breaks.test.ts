// Breaks in an included file (specs/break.md §4.5, §5). A child is parsed with
// `validation:false`, so `resolveIncludes` runs BK2 to BK7 on it and reports at
// the child's path; its unresolved references are NL.E0302 there too.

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
import { getServices } from '../helpers.js';

const abs = (rel: string): string => path.resolve('/root', rel);

function makeFs(files: Record<string, string>): (p: string) => Promise<string> {
    return async (p) => {
        const rel = path.relative('/root', p).split(path.sep).join('/');
        if (!(rel in files)) throw new Error(`File not found: ${rel}`);
        return files[rel];
    };
}

async function resolveAt(files: Record<string, string>): Promise<ResolveResult> {
    const { shared, Nowline } = getServices();
    const doc = shared.workspace.LangiumDocumentFactory.fromString<NowlineFile>(
        files['program.nowline'],
        URI.file(abs('program.nowline')),
    );
    await shared.workspace.DocumentBuilder.build([doc], { validation: false });
    return resolveIncludes(doc.parseResult.value, abs('program.nowline'), {
        services: Nowline,
        readFile: makeFs(files),
    });
}

const WAVES = 'wave w1 "One"\nwave w2 "Two"\n';
const ROOT = `include "./c.nowline"\nroadmap r "R" start:2026-01-05\n${WAVES}swimlane s\n  item x duration:1w wave:w1\n`;
const child = (...lines: string[]): string => `${WAVES}swimlane c\n${lines.join('\n')}\n`;

const brief = (r: ResolveResult) =>
    r.diagnostics.map((d) => ({ code: d.code, sourcePath: d.sourcePath, line: d.line }));

describe('breaks in an included file', () => {
    it('a valid break in a child gives no diagnostic', async () => {
        const result = await resolveAt({
            'program.nowline': ROOT,
            'c.nowline': child(
                '  item y duration:4w wave:w1',
                '    break after:2w before:w2',
                '  item z duration:2w',
                '    break after:1w duration:1w',
            ),
        });
        expect(result.diagnostics).toEqual([]);
    });

    it('reports BK2 to BK7 at the child path and (0-based) line, routed like a validator diagnostic', async () => {
        const result = await resolveAt({
            'program.nowline': ROOT,
            'c.nowline': child(
                '  item y duration:4w wave:w2', // 0-based line 3
                '    break after:2w before:w1', // 4: not-later
                '    break after:1w', // 5: too-few
                '    break size:1w duration:1w', // 6: size
                '    break after:1w before:1w', // 7: two-splits
                '    break after:0w duration:1w', // 8: zero
                '    break after:2w before:fl', // 9: floating milestone
                'milestone fl "F" after:w1', // 10
            ),
        });
        expect(brief(result)).toEqual([
            { code: 'NL.E1204', sourcePath: abs('c.nowline'), line: 4 },
            { code: 'NL.E1200', sourcePath: abs('c.nowline'), line: 5 },
            { code: 'NL.E1201', sourcePath: abs('c.nowline'), line: 6 },
            { code: 'NL.E1202', sourcePath: abs('c.nowline'), line: 7 },
            { code: 'NL.E1203', sourcePath: abs('c.nowline'), line: 8 },
            { code: 'NL.E1205', sourcePath: abs('c.nowline'), line: 9 },
        ]);
        expect(result.diagnostics.every(isRoutedResolveDiagnostic)).toBe(true);
        expect(result.diagnostics[0].message).toBe(
            tr('en-US', 'NL.E1204', {
                reason: 'not-later',
                name: 'y',
                value: 'w1',
                current: 'w2',
            }),
        );
        expect(result.diagnostics[0].args).toEqual([
            { reason: 'not-later', name: 'y', value: 'w1', current: 'w2' },
        ]);
    });

    it('a swimlane named by a child break is NL.E1205 at the child', async () => {
        const result = await resolveAt({
            'program.nowline': ROOT,
            'c.nowline': child(
                '  item y duration:4w',
                '    break after:d duration:1w',
                'swimlane d after:y',
                '  item z duration:1w',
            ),
        });
        // Not a circular dependency: nothing schedules against the lane.
        expect(brief(result)).toEqual([
            { code: 'NL.E1205', sourcePath: abs('c.nowline'), line: 4 },
        ]);
        expect(result.diagnostics[0].message).toContain('refers to swimlane "d"');
    });

    it('an unresolved reference in a child break is NL.E0302 at the child', async () => {
        const result = await resolveAt({
            'program.nowline': ROOT,
            'c.nowline': child('  item y duration:4w', '    break after:x duration:1w'),
        });
        // `x` is the root's item: references never cross a file.
        expect(brief(result)).toEqual([
            { code: 'NL.E0302', sourcePath: abs('c.nowline'), line: 4 },
        ]);
    });

    it('a child that is ignored is not checked', async () => {
        const result = await resolveAt({
            'program.nowline': ROOT.replace(
                'include "./c.nowline"',
                'include "./c.nowline" roadmap:ignore',
            ),
            'c.nowline': child('  item y duration:4w', '    break after:2w'),
        });
        expect(result.diagnostics.filter((d) => d.code === 'NL.E1200')).toEqual([]);
    });
});
