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
