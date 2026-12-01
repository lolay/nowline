// Size references (specs/dsl.md, Validation Rule 15, NL.E0304). The validator
// checks the root file. An included file is parsed without validation, so the
// include resolver checks its `size:` values against its own declarations,
// in that file, as its own validation would. Sizes never cross a file.

import * as path from 'node:path';
import { URI } from 'langium';
import { describe, expect, it } from 'vitest';
import type { NowlineFile } from '../../src/generated/ast.js';
import { type E0304Args, tr } from '../../src/i18n/index.js';
import {
    isRoutedResolveDiagnostic,
    type ResolveResult,
    resolveIncludes,
} from '../../src/language/include-resolver.js';
import { localizeResolveDiagnostic } from '../../src/language/waves-plan.js';
import { getServices, parse } from '../helpers.js';

const abs = (rel: string): string => path.resolve('/root', rel);

function makeFs(files: Record<string, string>): (p: string) => Promise<string> {
    return async (p) => {
        const rel = path.relative('/root', p).split(path.sep).join('/');
        if (!(rel in files)) throw new Error(`File not found: ${rel}`);
        return files[rel];
    };
}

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
        readFile: makeFs(files),
    });
}

/** `[file, 0-based line, args]` of every NL.E0304. */
function sizes(result: ResolveResult): Array<[string, number | undefined, unknown]> {
    return result.diagnostics
        .filter((d) => d.code === 'NL.E0304')
        .map((d) => [path.basename(d.sourcePath), d.line, d.args?.[0]]);
}

const message = (args: E0304Args): string => tr('en-US', 'NL.E0304', args);

const host = (include: string, extra = '') =>
    [
        'nowline v1',
        '',
        `include "./child.nowline"${include}`,
        '',
        'roadmap host "Host" start:2026-01-05',
        '',
        ...(extra ? [extra, ''] : []),
        'swimlane core "Core"',
        '  item api "API" duration:3w',
        '',
    ].join('\n');

// The issue's repro: a roadmap child whose item names a size it never declares.
const child = [
    'nowline v1',
    '',
    'roadmap child "Child" start:2026-01-05',
    '',
    'swimlane cs',
    '  item b size:nope',
    '',
].join('\n');

// The same size, declared after the entry that uses it.
const childLate = [
    'nowline v1',
    '',
    'roadmap child "Child" start:2026-01-05',
    '',
    'swimlane cs',
    '  item b size:m',
    '',
    'size m effort:1w',
    '',
].join('\n');

const childDeclared = child.replace('swimlane cs', 'size nope effort:1w\n\nswimlane cs');

const own = async (text: string) =>
    (await parse(text)).diagnostics.filter(
        (d) => (d.data as { code?: string } | undefined)?.code === 'NL.E0304',
    );

describe('NL.E0304 in the validator', () => {
    it('codes each rule 15 size message, with its kind', async () => {
        const r = await own(
            childLate.replace('  item b size:m', '  item b size:m\n  item c size:x'),
        );
        expect(r.map((d) => [d.message, (d.data as { args: unknown[] }).args])).toEqual([
            [message({ kind: 'before', value: 'm' }), [{ kind: 'before', value: 'm' }]],
            [message({ kind: 'earlier', value: 'x' }), [{ kind: 'earlier', value: 'x' }]],
        ]);
    });

    it('keeps the English wording of both messages', () => {
        expect(message({ kind: 'earlier', value: 'xl' })).toBe(
            'Size "xl" is not declared. Add "size xl effort:<literal>" earlier in the roadmap section.',
        );
        expect(message({ kind: 'before', value: 'xl' })).toBe(
            'Size "xl" is referenced before its declaration. Move "size xl" above this entity.',
        );
    });

    it('is silent when the size is declared earlier', async () => {
        expect(await own(childDeclared)).toEqual([]);
    });

    it('reports a size on a nested item, at the value', async () => {
        const r = await own(
            [
                'nowline v1',
                '',
                'roadmap r "R" start:2026-01-05',
                '',
                'swimlane s',
                '  group g',
                '    item a size:nope',
                '',
            ].join('\n'),
        );
        expect(r.map((d) => [d.range.start.line, d.range.start.character])).toEqual([[6, 16]]);
    });
});

describe('NL.E0304 in included files', () => {
    it.each(['', ' roadmap:isolate'])(
        'include%s reports the child size in the child file, at its line',
        async (mode) => {
            const result = await resolveAt({ 'host.nowline': host(mode), 'child.nowline': child });
            expect(sizes(result)).toEqual([
                ['child.nowline', 5, { kind: 'earlier', value: 'nope' }],
            ]);
            const [found] = result.diagnostics.filter((d) => d.code === 'NL.E0304');
            // Same message and span as the child's own validation.
            const [mine] = await own(child);
            expect([found.message, found.range]).toEqual([mine.message, mine.range]);
            expect(found.severity).toBe('error');
            expect(found.sourcePath).toBe(abs('child.nowline'));
            expect(isRoutedResolveDiagnostic(found)).toBe(true);
            expect(localizeResolveDiagnostic('fr', found)).toBe(
                tr('fr', 'NL.E0304', { kind: 'earlier', value: 'nope' }),
            );
        },
    );

    it('reports a size declared at or after the entry as referenced before its declaration', async () => {
        const result = await resolveAt({ 'host.nowline': host(''), 'child.nowline': childLate });
        expect(sizes(result)).toEqual([['child.nowline', 5, { kind: 'before', value: 'm' }]]);
        const [found] = result.diagnostics.filter((d) => d.code === 'NL.E0304');
        const [mine] = await own(childLate);
        expect([found.message, found.range]).toEqual([mine.message, mine.range]);
    });

    it('a child that declares its size first is silent', async () => {
        const result = await resolveAt({
            'host.nowline': host(''),
            'child.nowline': childDeclared,
        });
        expect(sizes(result)).toEqual([]);
    });

    it("does not resolve a size against the root's declarations", async () => {
        // Sizes never cross a file: the host's `size nope` is not the child's.
        const result = await resolveAt({
            'host.nowline': host('', 'size nope effort:1w'),
            'child.nowline': child,
        });
        expect(sizes(result)).toEqual([['child.nowline', 5, { kind: 'earlier', value: 'nope' }]]);
    });

    it('checks a grandchild, and a file included twice once', async () => {
        const result = await resolveAt({
            'host.nowline': host('').replace(
                'include "./child.nowline"',
                'include "./child.nowline"\ninclude "./grand.nowline"',
            ),
            'child.nowline': 'nowline v1\n\ninclude "./grand.nowline"\n',
            'grand.nowline': child,
        });
        expect(sizes(result)).toEqual([['grand.nowline', 5, { kind: 'earlier', value: 'nope' }]]);
    });

    it('roadmap:ignore drops the child content, so its sizes are not checked', async () => {
        const result = await resolveAt({
            'host.nowline': host(' roadmap:ignore'),
            'child.nowline': child,
        });
        expect(sizes(result)).toEqual([]);
    });

    it('a child that failed to parse is not checked', async () => {
        const result = await resolveAt({
            'host.nowline': host(''),
            'child.nowline': `${child}swimlane @@@\n`,
        });
        expect(sizes(result)).toEqual([]);
    });

    it('reports a size and a status of one child in source order', async () => {
        const result = await resolveAt({
            'host.nowline': host(''),
            'child.nowline': child.replace(
                '  item b size:nope',
                '  item a status:x\n  item b size:nope',
            ),
        });
        expect(
            result.diagnostics
                .filter((d) => d.code === 'NL.E0303' || d.code === 'NL.E0304')
                .map((d) => [d.line, d.code]),
        ).toEqual([
            [5, 'NL.E0303'],
            [6, 'NL.E0304'],
        ]);
    });

    it('orders a status and a size on one line by column', async () => {
        const result = await resolveAt({
            'host.nowline': host(''),
            'child.nowline': child.replace('  item b size:nope', '  item b status:x size:nope'),
        });
        expect(
            result.diagnostics
                .filter((d) => d.code === 'NL.E0303' || d.code === 'NL.E0304')
                .map((d) => [d.range?.start.character, d.code]),
        ).toEqual([
            [16, 'NL.E0303'],
            [23, 'NL.E0304'],
        ]);
    });
});
