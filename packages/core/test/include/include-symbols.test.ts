// `symbol` references across includes (specs/dsl.md § Config Section,
// Symbols, and rule 17k). A file may name a symbol from a `config:merge`
// include in `icon:` or `capacity-icon:`: the validator defers an unknown
// name there, and `resolveIncludes` reports NL.E0811 against the merged
// symbols.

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
import { builtinIconList } from '../../src/language/include-symbols.js';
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
    const { Nowline, shared } = getServices();
    const doc = shared.workspace.LangiumDocumentFactory.fromString<NowlineFile>(
        files['parent.nowline'],
        URI.file(abs('parent.nowline')),
    );
    await shared.workspace.DocumentBuilder.build([doc], { validation: false });
    return resolveIncludes(doc.parseResult.value, abs('parent.nowline'), {
        services: Nowline,
        readFile: makeFs(files),
    });
}

const icons = 'config\nsymbol budget "Budget" unicode:"💰" ascii:"$"\nsymbol fte unicode:"👤"\n';

const parent = (include: string, config: string) =>
    `include "icons.nowline" ${include}\nconfig\n${config}\nroadmap r\nswimlane s\n  item x duration:1w\n`;

const routedCodes = (r: ResolveResult) =>
    r.diagnostics.filter(isRoutedResolveDiagnostic).map((d) => d.code);

describe('symbols across includes', () => {
    it('resolves icon: and capacity-icon: against a config:merge include', async () => {
        const r = await resolveAt({
            'parent.nowline': parent(
                'roadmap:ignore',
                'style finance\n  icon: budget\ndefault swimlane capacity-icon:fte',
            ),
            'icons.nowline': icons,
        });
        expect([...r.config.symbols.keys()].sort()).toEqual(['budget', 'fte']);
        expect(routedCodes(r)).toEqual([]);
    });

    it('reaches a symbol through a nested config:merge include', async () => {
        const r = await resolveAt({
            'parent.nowline': parent('roadmap:ignore', 'style finance\n  icon: budget'),
            'icons.nowline': 'include "base.nowline" roadmap:ignore\nconfig\n',
            'base.nowline': icons,
        });
        expect(r.config.symbols.has('budget')).toBe(true);
        expect(routedCodes(r)).toEqual([]);
    });

    it('reports NL.E0811 for a name no merged file declares, at the value', async () => {
        const r = await resolveAt({
            'parent.nowline': parent(
                'roadmap:ignore',
                'style finance\n  icon: budget\n  capacity-icon: nope',
            ),
            'icons.nowline': icons,
        });
        const routed = r.diagnostics.filter(isRoutedResolveDiagnostic);
        const args = {
            key: 'capacity-icon',
            value: 'nope',
            builtins: 'multiplier, none, people, person, points, time',
        };
        expect(routed.map((d) => [d.code, d.args, d.sourcePath, d.range])).toEqual([
            [
                'NL.E0811',
                [args],
                abs('parent.nowline'),
                { start: { line: 4, character: 17 }, end: { line: 4, character: 21 } },
            ],
        ]);
        expect(routed[0].message).toBe(tr('en-US', 'NL.E0811', args));
    });

    it('reports an unknown symbol alongside an unknown color', async () => {
        const r = await resolveAt({
            'parent.nowline': parent('roadmap:ignore', 'style finance\n  bg: nope\n  icon: nope'),
            'icons.nowline': icons,
        });
        expect(routedCodes(r)).toEqual(['NL.E0801', 'NL.E0811']);
    });

    it('leaves built-ins and inline literals alone', async () => {
        const r = await resolveAt({
            'parent.nowline': parent(
                'roadmap:ignore',
                'style finance\n  icon: shield\n  capacity-icon: "💰"',
            ),
            'icons.nowline': icons,
        });
        expect(routedCodes(r)).toEqual([]);
    });

    it.each(['config:ignore', 'config:isolate'])(
        'leaves %s to the validator, which reports it',
        async (mode) => {
            const r = await resolveAt({
                'parent.nowline': parent(`${mode} roadmap:ignore`, 'style finance\n  icon: budget'),
                'icons.nowline': icons,
            });
            expect(r.config.symbols.size).toBe(0);
            expect(routedCodes(r)).toEqual([]);
        },
    );

    it('still reports beside an error that leaves the merged config whole', async () => {
        const r = await resolveAt({
            'parent.nowline': `include "icons.nowline"\nconfig\nstyle finance\n  icon: nope\nroadmap r\nswimlane s\n  item x duration:1w\n`,
            'icons.nowline': `${icons}roadmap c\nswimlane t\n  item y duration:1w after:missing\n`,
        });
        expect(routedCodes(r)).toEqual(['NL.E0302', 'NL.E0811']);
    });

    it('stays silent when an include failed to parse: it may hold the symbol', async () => {
        const r = await resolveAt({
            'parent.nowline': parent('roadmap:ignore', 'style finance\n  icon: nope'),
            'icons.nowline': `${icons}symbol\n  )))\n`,
        });
        expect(r.diagnostics.some((d) => d.syntax !== undefined)).toBe(true);
        expect(routedCodes(r)).not.toContain('NL.E0811');
    });

    it.each(['config:ignore', 'config:isolate'])(
        'still reports when only a %s include failed to parse',
        async (mode) => {
            const r = await resolveAt({
                'parent.nowline': `include "icons.nowline" roadmap:ignore\ninclude "broken.nowline" ${mode} roadmap:ignore\nconfig\nstyle finance\n  icon: nope\nroadmap r\nswimlane s\n  item x duration:1w\n`,
                'icons.nowline': icons,
                'broken.nowline': 'config\nsymbol\n  )))\n',
            });
            expect(r.diagnostics.some((d) => d.syntax !== undefined)).toBe(true);
            expect(routedCodes(r)).toContain('NL.E0811');
        },
    );

    it('stays silent when a nested config:merge include failed to resolve', async () => {
        const r = await resolveAt({
            'parent.nowline': parent('roadmap:ignore', 'style finance\n  icon: nope'),
            'icons.nowline': 'include "missing.nowline" roadmap:ignore\nconfig\n',
        });
        expect(r.diagnostics.map((d) => d.code)).toEqual(['NL.E0203']);
    });

    it('stays silent when an include failed to resolve: it may hold the symbol', async () => {
        const r = await resolveAt({
            'parent.nowline': parent('roadmap:ignore', 'style finance\n  icon: budget'),
        });
        expect(r.diagnostics.map((d) => d.code)).toEqual(['NL.E0203']);
    });
});

// Rule 17k in an included file: the child's own symbol references, checked
// against the child's own merged config by the walk colors use (Include rule 17).
describe('symbol references in included files', () => {
    const host = (include: string) =>
        `nowline v1\n\ninclude "child.nowline"${include}\n\nroadmap r\n\nswimlane s\n  item x duration:1w\n`;
    const childOf = (config: string, head = '') =>
        `nowline v1\n\n${head}config\n\nstyle warm\n${config}\n`;
    const symbolDiags = (r: ResolveResult) =>
        r.diagnostics
            .filter((d) => d.code === 'NL.E0811' || d.code === 'NL.E0812')
            .map((d) => [path.basename(d.sourcePath), d.code, d.range?.start.line] as const);

    it.each(['', ' roadmap:isolate', ' roadmap:ignore', ' config:ignore', ' config:isolate'])(
        'reports NL.E0811 for a symbol the child never declares, in the child (include%s)',
        async (include) => {
            const r = await resolveAt({
                'parent.nowline': host(include),
                'child.nowline': childOf('  icon: nosuchsym'),
            });
            expect(symbolDiags(r)).toEqual([['child.nowline', 'NL.E0811', 5]]);
            const d = r.diagnostics.find((x) => x.code === 'NL.E0811');
            expect(d?.sourcePath).toBe(abs('child.nowline'));
            expect(d?.message).toBe(
                tr('en-US', 'NL.E0811', {
                    key: 'icon',
                    value: 'nosuchsym',
                    builtins: builtinIconList('icon'),
                }),
            );
            expect(d && isRoutedResolveDiagnostic(d)).toBe(true);
        },
    );

    it('reports NL.E0812 for a symbol the child declares after the style that names it', async () => {
        const r = await resolveAt({
            'parent.nowline': host(''),
            'child.nowline':
                'nowline v1\n\nconfig\n\nstyle warm\n  icon: late\n\nsymbol late unicode:"*"\n',
        });
        expect(symbolDiags(r)).toEqual([['child.nowline', 'NL.E0812', 5]]);
    });

    it('accepts a symbol the child gets from its own config:merge include', async () => {
        const r = await resolveAt({
            'parent.nowline': host(''),
            'child.nowline': childOf('  icon: budget', 'include "icons.nowline"\n'),
            'icons.nowline': icons,
        });
        expect(symbolDiags(r)).toEqual([]);
    });

    it("resolves against the child's own merged config, not the parent's", async () => {
        const r = await resolveAt({
            'parent.nowline':
                'nowline v1\n\ninclude "child.nowline"\n\nconfig\n\nsymbol budget unicode:"$"\n\nroadmap r\n\nswimlane s\n  item x duration:1w\n',
            'child.nowline': childOf('  icon: budget'),
        });
        expect(symbolDiags(r)).toEqual([['child.nowline', 'NL.E0811', 5]]);
    });

    it("stays silent on an unknown name when the child's config:merge include failed", async () => {
        const r = await resolveAt({
            'parent.nowline': host(''),
            'child.nowline': childOf('  icon: nope', 'include "gone.nowline"\n'),
        });
        expect(symbolDiags(r)).toEqual([]);
    });

    it('skips a child that failed to parse', async () => {
        const r = await resolveAt({
            'parent.nowline': host(''),
            'child.nowline': childOf('  icon: nope\n  ???'),
        });
        expect(symbolDiags(r)).toEqual([]);
    });
});
