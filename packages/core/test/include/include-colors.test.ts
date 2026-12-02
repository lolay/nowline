// `color` declarations across includes (specs/dsl.md § Config Section,
// Colors, and rule 17r). Colors merge like styles and symbols, and a file may
// name a color from a `config:merge` include: the validator defers an unknown
// name there, and `resolveIncludes` reports NL.E0801 against the merged colors.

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
import { getServices, parse } from '../helpers.js';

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

const palette = 'config\ncolor brand light:#2f855a dark:#48bb78\ncolor ink light:white\n';

const parent = (include: string, config: string) =>
    `include "brand.nowline" ${include}\nconfig\n${config}\nroadmap r\nswimlane s\n  item x duration:1w\n`;

const lightValue = (r: ResolveResult, id: string) =>
    r.config.colors.get(id)?.properties.find((p) => p.key === 'light')?.value;

describe('colors across includes', () => {
    it('config:merge brings the child colors into the parent config', async () => {
        const r = await resolveAt({
            'parent.nowline': parent('roadmap:ignore', 'style chip\n  bg: brand\n  text: ink'),
            'brand.nowline': palette,
        });
        expect([...r.config.colors.keys()].sort()).toEqual(['brand', 'ink']);
        expect(r.diagnostics.filter(isRoutedResolveDiagnostic)).toEqual([]);
    });

    it('the parent wins a collision, with the shadowing warning', async () => {
        const r = await resolveAt({
            'parent.nowline': parent('roadmap:ignore', 'color brand light:#111111'),
            'brand.nowline': palette,
        });
        expect(lightValue(r, 'brand')).toBe('#111111');
        expect(r.diagnostics.map((d) => d.message)).toContain(
            `Color "brand" from brand.nowline is shadowed by the parent's definition.`,
        );
    });

    it.each(['config:ignore', 'config:isolate'])('%s keeps the child colors out', async (mode) => {
        const r = await resolveAt({
            'parent.nowline': parent(`${mode} roadmap:ignore`, ''),
            'brand.nowline': palette,
        });
        expect(r.config.colors.size).toBe(0);
    });

    it('reaches a color through a nested config:merge include', async () => {
        const r = await resolveAt({
            'parent.nowline': parent('roadmap:ignore', 'style chip\n  bg: brand'),
            'brand.nowline': 'include "base.nowline" roadmap:ignore\nconfig\n',
            'base.nowline': palette,
        });
        expect(r.config.colors.has('brand')).toBe(true);
        expect(r.diagnostics.filter(isRoutedResolveDiagnostic)).toEqual([]);
    });

    it('reports NL.E0801 for a name no merged file declares, at the value', async () => {
        const r = await resolveAt({
            'parent.nowline': parent('roadmap:ignore', 'style chip\n  bg: brand\n  fg: nope'),
            'brand.nowline': palette,
        });
        const routed = r.diagnostics.filter(isRoutedResolveDiagnostic);
        expect(routed.map((d) => [d.code, d.args, d.sourcePath, d.range])).toEqual([
            [
                'NL.E0801',
                [{ value: 'nope', key: 'fg' }],
                abs('parent.nowline'),
                { start: { line: 4, character: 6 }, end: { line: 4, character: 10 } },
            ],
        ]);
        expect(routed[0].message).toBe(tr('en-US', 'NL.E0801', { value: 'nope', key: 'fg' }));
    });

    it('still reports beside an error that leaves the merged config whole', async () => {
        const r = await resolveAt({
            'parent.nowline': `include "brand.nowline"\nconfig\nstyle chip\n  bg: nope\nroadmap r\nswimlane s\n  item x duration:1w\n`,
            'brand.nowline': `${palette}roadmap c\nswimlane t\n  item y duration:1w after:missing\n`,
        });
        expect(r.diagnostics.filter(isRoutedResolveDiagnostic).map((d) => d.code)).toEqual([
            'NL.E0302',
            'NL.E0801',
        ]);
    });

    it('stays silent when an include failed to resolve: it may hold the color', async () => {
        const r = await resolveAt({
            'parent.nowline': parent('roadmap:ignore', 'style chip\n  bg: brand'),
        });
        expect(r.diagnostics.map((d) => d.code)).toEqual(['NL.E0203']);
    });
});

// Rule 17r in an included file: the child's own color references, checked
// against the child's own merged config (Include rule 17).
describe('color references in included files', () => {
    const host = (include: string) =>
        `nowline v1\n\ninclude "child.nowline"${include}\n\nroadmap r\n\nswimlane s\n  item x duration:1w\n`;
    const childOf = (config: string, head = '') =>
        `nowline v1\n\n${head}config\n\nstyle chip\n${config}\n`;
    const colorDiags = (r: ResolveResult) =>
        r.diagnostics
            .filter((d) => d.code === 'NL.E0801' || d.code === 'NL.E0819')
            .map((d) => [path.basename(d.sourcePath), d.code, d.range?.start.line] as const);

    it.each(['', ' roadmap:isolate', ' roadmap:ignore', ' config:ignore', ' config:isolate'])(
        'reports NL.E0801 for a color the child never declares, in the child (include%s)',
        async (include) => {
            const r = await resolveAt({
                'parent.nowline': host(include),
                'child.nowline': childOf('  bg: nope'),
            });
            expect(colorDiags(r)).toEqual([['child.nowline', 'NL.E0801', 5]]);
            const d = r.diagnostics.find((x) => x.code === 'NL.E0801');
            expect(d?.sourcePath).toBe(abs('child.nowline'));
            expect(d?.range).toEqual({
                start: { line: 5, character: 6 },
                end: { line: 5, character: 10 },
            });
            expect(d?.message).toBe(tr('en-US', 'NL.E0801', { value: 'nope', key: 'bg' }));
            expect(d && isRoutedResolveDiagnostic(d)).toBe(true);
        },
    );

    it('reports NL.E0819 for a color the child declares after the style that names it', async () => {
        const r = await resolveAt({
            'parent.nowline': host(''),
            'child.nowline': `nowline v1\n\nconfig\n\nstyle chip\n  bg: late\n\ncolor late light:#2f855a\n`,
        });
        expect(colorDiags(r)).toEqual([['child.nowline', 'NL.E0819', 5]]);
    });

    it('checks the child as the child alone does', async () => {
        const child = childOf('  bg: nope\n  fg: ink');
        const alone = await parse(child);
        const codes = alone.diagnostics.map((d) => (d.data as { code?: string })?.code);
        const r = await resolveAt({ 'parent.nowline': host(''), 'child.nowline': child });
        expect(colorDiags(r).map(([, code]) => code)).toEqual(codes);
    });

    it("resolves against the child's own merged config, not the parent's", async () => {
        const r = await resolveAt({
            'parent.nowline': `nowline v1\n\ninclude "child.nowline"\n\nconfig\n\ncolor brand light:#2f855a\n\nroadmap r\n\nswimlane s\n  item x duration:1w\n`,
            'child.nowline': childOf('  bg: brand'),
        });
        expect(colorDiags(r)).toEqual([['child.nowline', 'NL.E0801', 5]]);
    });

    it('accepts a color the child gets from its own config:merge include', async () => {
        const r = await resolveAt({
            'parent.nowline': host(''),
            'child.nowline': childOf('  bg: brand', 'include "brand.nowline"\n'),
            'brand.nowline': palette,
        });
        expect(colorDiags(r)).toEqual([]);
    });

    it('reports a color the child merges nothing for, beside a whole merged config', async () => {
        const r = await resolveAt({
            'parent.nowline': host(''),
            'child.nowline': childOf('  bg: nope', 'include "brand.nowline"\n'),
            'brand.nowline': palette,
        });
        expect(colorDiags(r)).toEqual([['child.nowline', 'NL.E0801', 6]]);
    });

    it("stays silent on an unknown name when the child's config:merge include failed", async () => {
        const r = await resolveAt({
            'parent.nowline': host(''),
            'child.nowline': childOf('  bg: nope', 'include "gone.nowline"\n'),
        });
        expect(colorDiags(r)).toEqual([]);
    });

    it('still reports a forward reference when that include failed', async () => {
        const r = await resolveAt({
            'parent.nowline': host(''),
            'child.nowline': `nowline v1\n\ninclude "gone.nowline"\n\nconfig\n\nstyle chip\n  bg: late\n\ncolor late light:#2f855a\n`,
        });
        expect(colorDiags(r)).toEqual([['child.nowline', 'NL.E0819', 7]]);
    });

    it('reaches a grandchild, and reports a file reached twice once', async () => {
        const r = await resolveAt({
            'parent.nowline': `nowline v1\n\ninclude "child.nowline" roadmap:ignore\ninclude "other.nowline" roadmap:ignore\n\nroadmap r\n\nswimlane s\n  item x duration:1w\n`,
            'child.nowline': `nowline v1\n\ninclude "leaf.nowline" roadmap:ignore\n`,
            'other.nowline': `nowline v1\n\ninclude "leaf.nowline" roadmap:ignore\n`,
            'leaf.nowline': childOf('  bg: nope'),
        });
        expect(colorDiags(r)).toEqual([['leaf.nowline', 'NL.E0801', 5]]);
    });

    it('skips a child that failed to parse', async () => {
        const r = await resolveAt({
            'parent.nowline': host(''),
            'child.nowline': childOf('  bg: nope\n  ???'),
        });
        expect(colorDiags(r)).toEqual([]);
    });
});
