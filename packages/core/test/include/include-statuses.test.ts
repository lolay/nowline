// Status references in included content (specs/dsl.md, Validation Rule 15,
// NL.E0303). An included file is parsed without validation, so the include
// resolver checks its `status:` values against its own declarations, in that
// file, as its own validation would. A `default` line a `config:merge`
// include contributes to the root applies to the root's entities, so it is
// checked against the root file's own statuses.

import * as path from 'node:path';
import { URI } from 'langium';
import { describe, expect, it } from 'vitest';
import type { NowlineFile } from '../../src/generated/ast.js';
import { type E0303Args, tr } from '../../src/i18n/index.js';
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

/** `[file, 0-based line, args]` of every NL.E0303. */
function statuses(result: ResolveResult): Array<[string, number | undefined, unknown]> {
    return result.diagnostics
        .filter((d) => d.code === 'NL.E0303')
        .map((d) => [path.basename(d.sourcePath), d.line, d.args?.[0]]);
}

const message = (args: E0303Args): string => tr('en-US', 'NL.E0303', args);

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

// The issue's repro: a roadmap child with an undeclared default status and an
// undeclared item status.
const child = [
    'nowline v1',
    '',
    'config',
    '',
    'default item status:bogus',
    '',
    'roadmap child "Child" start:2026-01-05',
    '',
    'swimlane plugin "Plugin"',
    '  item b duration:1w status:alsobogus',
    '',
].join('\n');

// A shared config: no roadmap section, so its includers declare its statuses.
const shared = (status: string) =>
    ['nowline v1', '', 'config', '', `default item status:${status}`, ''].join('\n');

describe('NL.E0303 in the validator', () => {
    it('codes each rule 15 status message, with its kind', async () => {
        const r = await parse(
            [
                'nowline v1',
                '',
                'config',
                '',
                'default item status:paused',
                '',
                'roadmap r "R" start:2026-01-05',
                '',
                'swimlane s',
                '  item a duration:1w status:stalled',
                '  item b duration:1w status:later',
                '',
                'status later',
                '',
            ].join('\n'),
        );
        const coded = r.diagnostics
            .filter((d) => (d.data as { code?: string } | undefined)?.code === 'NL.E0303')
            .map((d) => [d.message, (d.data as { args: unknown[] }).args]);
        expect(coded).toEqual([
            [message({ kind: 'section', value: 'paused' }), [{ kind: 'section', value: 'paused' }]],
            [
                message({ kind: 'earlier', value: 'stalled' }),
                [{ kind: 'earlier', value: 'stalled' }],
            ],
            [message({ kind: 'before', value: 'later' }), [{ kind: 'before', value: 'later' }]],
        ]);
    });
    it('keeps size and status errors in source order', async () => {
        const r = await parse(
            [
                'nowline v1',
                '',
                'roadmap r "R" start:2026-01-05',
                '',
                'swimlane s',
                '  item a size:x',
                '  item b duration:1w status:y',
                '',
            ].join('\n'),
        );
        expect(r.diagnostics.map((d) => d.range.start.line)).toEqual([5, 6]);
    });
});

describe('NL.E0303 in included files', () => {
    it.each(['', ' roadmap:isolate'])(
        'include%s reports the child default and item in the child file, once each',
        async (mode) => {
            const result = await resolveAt({ 'host.nowline': host(mode), 'child.nowline': child });
            expect(statuses(result)).toEqual([
                ['child.nowline', 4, { kind: 'section', value: 'bogus' }],
                ['child.nowline', 9, { kind: 'earlier', value: 'alsobogus' }],
            ]);
            const found = result.diagnostics.filter((d) => d.code === 'NL.E0303');
            // Same message and span as the child's own validation.
            const own = (await parse(child)).diagnostics.filter(
                (d) => (d.data as { code?: string } | undefined)?.code === 'NL.E0303',
            );
            expect(found.map((d) => [d.message, d.range])).toEqual(
                own.map((d) => [d.message, d.range]),
            );
            for (const d of found) {
                expect(d.severity).toBe('error');
                expect(d.sourcePath).toBe(abs('child.nowline'));
                expect(isRoutedResolveDiagnostic(d)).toBe(true);
            }
            expect(localizeResolveDiagnostic('fr', found[1])).toBe(
                tr('fr', 'NL.E0303', { kind: 'earlier', value: 'alsobogus' }),
            );
        },
    );

    it('a child that declares its own statuses is silent', async () => {
        const declared = child.replace(
            'swimlane plugin',
            'status bogus\nstatus alsobogus\n\nswimlane plugin',
        );
        const result = await resolveAt({
            'host.nowline': host('', 'status bogus'),
            'child.nowline': declared,
        });
        expect(statuses(result)).toEqual([]);
    });

    it('roadmap:ignore drops the child items but checks its merged default against the root', async () => {
        const result = await resolveAt({
            'host.nowline': host(' roadmap:ignore'),
            'child.nowline': child,
        });
        const args: E0303Args = {
            kind: 'merged',
            value: 'bogus',
            entity: 'item',
            root: 'host.nowline',
        };
        expect(statuses(result)).toEqual([['child.nowline', 4, args]]);
        const [d] = result.diagnostics.filter((x) => x.code === 'NL.E0303');
        expect(d.message).toBe(message(args));
        // `bogus` in `default item status:bogus`, 0-based.
        expect(d.range).toEqual({
            start: { line: 4, character: 20 },
            end: { line: 4, character: 25 },
        });
        expect(localizeResolveDiagnostic('fr', d)).toBe(tr('fr', 'NL.E0303', args));
    });

    it('a child that failed to parse is not checked', async () => {
        const result = await resolveAt({
            'host.nowline': host(''),
            'child.nowline': `${child}swimlane @@@\n`,
        });
        expect(statuses(result)).toEqual([]);
    });
});

describe('NL.E0303 on a default line merged into the root', () => {
    it('reports a shared config default the root does not declare, in the shared file', async () => {
        const result = await resolveAt({
            'host.nowline': host(''),
            'child.nowline': shared('shipped'),
        });
        expect(statuses(result)).toEqual([
            [
                'child.nowline',
                4,
                { kind: 'merged', value: 'shipped', entity: 'item', root: 'host.nowline' },
            ],
        ]);
    });

    it.each([
        ['the root declares the status', host('', 'status shipped'), 'shipped'],
        ['the status is a built-in', host(''), 'at-risk'],
        [
            "the root's own default wins",
            host('').replace('roadmap host', 'config\n\ndefault item status:done\n\nroadmap host'),
            'shipped',
        ],
        ['the include is config:ignore', host(' config:ignore'), 'shipped'],
    ])('is silent when %s', async (_, hostText, status) => {
        const result = await resolveAt({
            'host.nowline': hostText,
            'child.nowline': shared(status),
        });
        expect(statuses(result)).toEqual([]);
    });

    it("checks a roadmap child's default against the root, not the child", async () => {
        // The child declares `bogus`, so its own validation passes, but its
        // default applies to the root, which does not.
        const result = await resolveAt({
            'host.nowline': host(''),
            'child.nowline': child
                .replace(' status:alsobogus', '')
                .replace('swimlane plugin', 'status bogus\n\nswimlane plugin'),
        });
        expect(statuses(result)).toEqual([
            [
                'child.nowline',
                4,
                { kind: 'merged', value: 'bogus', entity: 'item', root: 'host.nowline' },
            ],
        ]);
    });

    it('checks a grandchild default merged through its parent', async () => {
        const result = await resolveAt({
            'host.nowline': host(''),
            'child.nowline': 'nowline v1\n\ninclude "./grand.nowline"\n',
            'grand.nowline': shared('shipped'),
        });
        expect(statuses(result)).toEqual([
            [
                'grand.nowline',
                4,
                { kind: 'merged', value: 'shipped', entity: 'item', root: 'host.nowline' },
            ],
        ]);
    });

    it('reports a file parsed twice through two includes once', async () => {
        // `s` merges its config through the roadmap:ignore edge (one parse)
        // and is walked through `a` (a second parse of the same file).
        const result = await resolveAt({
            'host.nowline': host(' roadmap:ignore').replace(
                'include "./child.nowline" roadmap:ignore',
                'include "./child.nowline" roadmap:ignore\ninclude "./a.nowline"',
            ),
            'a.nowline': 'nowline v1\n\ninclude "./child.nowline"\n',
            'child.nowline': child.replace(' status:alsobogus', ''),
        });
        expect(statuses(result)).toEqual([
            ['child.nowline', 4, { kind: 'section', value: 'bogus' }],
        ]);
    });

    it.each([
        ['region.nowline does not declare it', '', [['shared.nowline', 4, 'region.nowline']]],
        ['region.nowline declares it', 'status shipped\n\n', []],
    ])(
        "checks a default an isolated region's config merges against that region, when %s",
        async (_, regionStatus, expected) => {
            // `config:isolate` keeps the region's config out of the root, so
            // only the region's items take the shared default.
            const result = await resolveAt({
                'host.nowline': host(' roadmap:isolate config:isolate').replace(
                    './child.nowline',
                    './region.nowline',
                ),
                'region.nowline': [
                    'nowline v1',
                    '',
                    'include "./shared.nowline"',
                    '',
                    'roadmap g "G" start:2026-01-05',
                    '',
                    `${regionStatus}swimlane gs`,
                    '  item b duration:1w',
                    '',
                ].join('\n'),
                'shared.nowline': shared('shipped'),
            });
            expect(statuses(result)).toEqual(
                expected.map(([file, line, root]) => [
                    file,
                    line,
                    { kind: 'merged', value: 'shipped', entity: 'item', root },
                ]),
            );
        },
    );

    it('a root without a roadmap section is a shared config: silent', async () => {
        const result = await resolveAt({
            'host.nowline': 'nowline v1\n\ninclude "./child.nowline"\n',
            'child.nowline': shared('shipped'),
        });
        expect(statuses(result)).toEqual([]);
    });
});

// `status:none` unsets the key rather than naming a status (specs/dsl.md §
// Defaults, "Unsetting a key"), in an included file as in the root.
describe('NL.E0303 skips status:none in included files', () => {
    it('reports nothing for status:none on an included item or merged default', async () => {
        const result = await resolveAt({
            'host.nowline': host(''),
            'child.nowline': [
                'nowline v1',
                '',
                'config',
                '',
                'default item status:none',
                '',
                'roadmap child "Child" start:2026-01-05',
                '',
                'swimlane plugin "Plugin"',
                '  item b duration:1w status:none',
                '',
            ].join('\n'),
        });
        expect(statuses(result)).toEqual([]);
    });
});
