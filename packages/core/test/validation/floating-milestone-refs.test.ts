// WV12 NL.W1101 in every roadmap (r1.f14). Layout places a milestone with no
// `date:` after all work, so an `after:` or `before:` on an item, group,
// parallel or swimlane that names one reads nothing (specs/dsl.md S2). The
// warning used to need a roadmap with waves.

import * as path from 'node:path';
import { URI } from 'langium';
import { describe, expect, it } from 'vitest';
import type { NowlineFile } from '../../src/generated/ast.js';
import { resolveIncludes } from '../../src/language/include-resolver.js';
import { getServices } from '../helpers.js';
import { check } from './wave-fixtures.js';

const HEAD = ['nowline v1', '', 'roadmap r "R" start:2026-01-05 scale:1w', ''].join('\n');

const w1101 = async (body: string, head = HEAD) =>
    (await check(`${head}${body}`)).filter((d) => d.code === 'NL.W1101');

describe('NL.W1101 without waves (r1.f14)', () => {
    it('warns on an item naming a floating milestone, the issue repro', async () => {
        const found = await w1101(
            [
                'swimlane a',
                '  item x "X" duration:2w',
                '  item y "Y" duration:1w after:fl',
                '',
                'milestone fl "Floating" after:x',
                '',
            ].join('\n'),
        );
        expect(found.map((d) => [d.line, d.severity])).toEqual([[6, 'warning']]);
        expect(found[0].message).toContain('after:fl on "y" refers to milestone "fl"');
    });

    it('covers an item, group, parallel and swimlane, after: and before:', async () => {
        const found = await w1101(
            [
                'swimlane a',
                '  item x duration:1w',
                'swimlane b after:fl',
                '  item y duration:1w before:fl',
                '  group g after:fl',
                '    item z duration:1w',
                '  parallel p before:fl',
                '    item q duration:1w',
                '    item r duration:1w',
                '',
                'milestone fl "Floating" after:x',
                '',
            ].join('\n'),
        );
        expect(found.map((d) => d.line)).toEqual([6, 7, 8, 10]);
    });

    it('is silent for a dated milestone, an anchor and a milestone on a lane with no references', async () => {
        const found = await w1101(
            [
                'anchor go date:2026-02-02',
                'swimlane a',
                '  item x duration:1w after:go',
                '  item y duration:1w after:dated',
                '',
                'milestone dated "D" date:2026-03-02',
                'milestone fl "Floating" after:x',
                '',
            ].join('\n'),
        );
        expect(found).toEqual([]);
    });

    it("leaves a milestone's own after: alone when it names a floating milestone declared before it", async () => {
        const found = await w1101(
            [
                'swimlane a',
                '  item x duration:1w',
                '',
                'milestone fl "Floating" after:x',
                'milestone m2 "M2" after:fl',
                '',
            ].join('\n'),
        );
        expect(found).toEqual([]);
    });

    it("warns on a milestone's own after: naming a floating milestone declared after it", async () => {
        const found = await w1101(
            [
                'swimlane a',
                '  item x duration:2w',
                '',
                'milestone m1 "Beta" after:m2',
                'milestone m2 "Code freeze" after:x',
                '',
            ].join('\n'),
        );
        expect(found.map((d) => [d.line, d.severity])).toEqual([[7, 'warning']]);
        expect(found[0].message).toBe(
            'after:m2 on milestone "m1" refers to milestone "m2", which has no date and is declared after it. Layout resolves milestones in declaration order, so it ignores this after:. Declare "m2" before "m1".',
        );
    });

    it('is silent once the two milestones are declared the other way round', async () => {
        const found = await w1101(
            [
                'swimlane a',
                '  item x duration:2w',
                '',
                'milestone m2 "Code freeze" after:x',
                'milestone m1 "Beta" after:m2',
                '',
            ].join('\n'),
        );
        expect(found).toEqual([]);
    });

    it('leaves a dated milestone declared later, and a dated owner, alone', async () => {
        const found = await w1101(
            [
                'swimlane a',
                '  item x duration:2w',
                '',
                'milestone m1 "Beta" after:m2',
                'milestone m2 "Dated" date:2026-03-02',
                'milestone m3 "Owner" date:2026-04-06 after:m4',
                'milestone m4 "Floating" after:x',
                '',
            ].join('\n'),
        );
        expect(found).toEqual([]);
    });

    it('leaves a loop between milestones to the cycle check', async () => {
        const ds = await check(
            [
                HEAD,
                'swimlane a',
                '  item x duration:1w',
                '',
                'milestone m1 "One" after:m2',
                'milestone m2 "Two" after:m1',
                '',
            ].join('\n'),
        );
        expect(ds.filter((d) => d.code === 'NL.W1101')).toEqual([]);
        expect(ds.some((d) => /Circular dependency/.test(d.message))).toBe(true);
    });

    it('leaves a reference that closes a loop to the cycle check', async () => {
        const ds = await check(
            [
                HEAD,
                'swimlane a',
                '  item x duration:1w after:fl',
                '',
                'milestone fl "Floating" after:x',
                '',
            ].join('\n'),
        );
        expect(ds.filter((d) => d.code === 'NL.W1101')).toEqual([]);
        expect(ds.some((d) => /Circular dependency/.test(d.message))).toBe(true);
    });

    it('stays a warning: nothing fails', async () => {
        const ds = await check(
            [
                HEAD,
                'swimlane a',
                '  item x duration:1w',
                '  item y duration:1w after:fl',
                '',
                'milestone fl "Floating" after:x',
                '',
            ].join('\n'),
        );
        expect(ds.filter((d) => d.severity === 'error')).toEqual([]);
    });

    it('is the same warning with waves declared', async () => {
        const found = await w1101(
            [
                'wave w1',
                'swimlane a',
                '  item x duration:1w wave:w1',
                '  item y duration:1w wave:w1 after:fl',
                '',
                'milestone fl "Floating" after:x',
                '',
            ].join('\n'),
        );
        expect(found.map((d) => d.line)).toEqual([7]);
    });

    it('an id shared with placed work is that work, not the milestone', async () => {
        const found = await w1101(
            [
                'swimlane a',
                '  item fl duration:1w',
                '  item y duration:1w after:fl',
                '',
                'milestone fl "Floating"',
                '',
            ].join('\n'),
        );
        expect(found).toEqual([]);
    });
});

describe('NL.W1101 through includes, no waves (r1.f14)', () => {
    const abs = (rel: string): string => path.resolve('/root', rel);

    async function resolveAt(files: Record<string, string>) {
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

    it("reports an included file's item that names its own floating milestone, in that file", async () => {
        const result = await resolveAt({
            'host.nowline': [
                'nowline v1',
                '',
                'include "./child.nowline" roadmap:merge',
                '',
                'roadmap host "Host" start:2026-01-05',
                '',
                'swimlane core "Core"',
                '  item api "API" duration:1w',
                '',
            ].join('\n'),
            'child.nowline': [
                'nowline v1',
                '',
                'swimlane plugin "Plugin"',
                '  item alpha "Alpha" duration:1w',
                '  item beta "Beta" duration:1w after:fl',
                '',
                'milestone fl "Floating" after:alpha',
                '',
            ].join('\n'),
        });
        const found = result.diagnostics.filter((d) => d.code === 'NL.W1101');
        expect(found.map((d) => [path.basename(d.sourcePath), d.severity])).toEqual([
            ['child.nowline', 'warning'],
        ]);
    });
});
