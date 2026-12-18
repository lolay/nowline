// `RenderInputs.pageBreak` at the kernel (specs/paged-export.md D6, m4.s1): the ids
// are validated once includes have resolved, against the top-level swimlanes and
// the lanes inside an isolated include region; an unknown id is a PageBreakError
// that lists the valid ones; and only the paged formats take the option. The
// pages they make are tested in export-page-break-pages.test.ts.

import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import {
    type ExportFormat,
    exportDocument,
    PAGE_BREAK_FORMATS,
    PageBreakError,
    type RenderInputs,
} from '@nowline/export';
import { describe, expect, it } from 'vitest';
import { canonicalFonts, createNodeHost } from '../determinism/node-surface.js';

const TESTS = path.resolve(import.meta.dirname, '../../../tests');
const TODAY = new Date(Date.UTC(2026, 1, 9));

async function inputs(file: string, extra: Partial<RenderInputs> = {}): Promise<RenderInputs> {
    return {
        sourcePath: path.join(TESTS, file),
        today: TODAY,
        locale: 'en-US',
        theme: 'light',
        fonts: await canonicalFonts(),
        pngScale: 1,
        pages: 'auto',
        ...extra,
    };
}

const host = createNodeHost(TESTS);

async function run(
    file: string,
    format: ExportFormat,
    extra: Partial<RenderInputs> = {},
): Promise<Uint8Array> {
    const source = await fs.readFile(path.join(TESTS, file), 'utf8');
    return exportDocument(source, format, await inputs(file, extra), host);
}

async function errorOf(promise: Promise<unknown>): Promise<unknown> {
    return promise.then(
        () => undefined,
        (e: unknown) => e,
    );
}

describe('RenderInputs.pageBreak', () => {
    it('lists the paged formats', () => {
        expect(PAGE_BREAK_FORMATS).toStrictEqual(['pdf', 'pptx']);
    });

    it('accepts the lanes of a roadmap, the first included, repeated and in any order', async () => {
        for (const format of ['pdf', 'pptx'] as const) {
            await expect(
                run('partner-multi.nowline', format, { pageBreak: ['support', 'docs', 'docs'] }),
            ).resolves.toBeInstanceOf(Uint8Array);
            await expect(
                run('partner-multi.nowline', format, { pageBreak: ['plugin'] }),
            ).resolves.toBeInstanceOf(Uint8Array);
        }
    });

    it('draws what no list draws when only the first lane is listed', async () => {
        const plain = await run('partner-multi.nowline', 'pptx');
        const first = await run('partner-multi.nowline', 'pptx', { pageBreak: ['plugin'] });
        expect(Buffer.from(first).equals(Buffer.from(plain))).toBe(true);
    });

    it('rejects an id the roadmap does not have, listing the swimlane ids', async () => {
        const err = await errorOf(run('partner-multi.nowline', 'pptx', { pageBreak: ['docz'] }));
        expect(err).toBeInstanceOf(PageBreakError);
        const { violation, sentence } = err as PageBreakError;
        expect(violation).toEqual({
            rule: 'page-break-unknown',
            unknown: ['docz'],
            valid: ['plugin', 'docs', 'support'],
        });
        expect(sentence).toBe(
            '--page-break names a swimlane the roadmap does not have: "docz"; the swimlane ids are: plugin, docs, support',
        );
    });

    it('reads the lanes inside an isolated include as ids too, after the top-level lanes', async () => {
        await expect(
            run('paged-include.nowline', 'pdf', { pageBreak: ['integration', 'core'] }),
        ).resolves.toBeInstanceOf(Uint8Array);
        const err = await errorOf(run('paged-include.nowline', 'pdf', { pageBreak: ['nope'] }));
        expect(err).toBeInstanceOf(PageBreakError);
        expect((err as PageBreakError).violation).toMatchObject({
            valid: ['core', 'onboarding', 'integration', 'certification'],
        });
    });

    it('validates after a split too, naming only the unknown ids', async () => {
        const err = await errorOf(
            run('partner-multi.nowline', 'pdf', {
                split: [new Date(Date.UTC(2026, 1, 16))],
                pageBreak: ['docs', 'nope', 'nada'],
            }),
        );
        expect(err).toBeInstanceOf(PageBreakError);
        expect((err as PageBreakError).violation).toMatchObject({ unknown: ['nope', 'nada'] });
    });

    it('is refused by a format that holds no pages, naming the ones that do', async () => {
        for (const format of ['svg', 'png', 'html', 'xlsx', 'json', 'mermaid', 'msproj'] as const) {
            const err = await errorOf(
                run('partner-multi.nowline', format, { pageBreak: ['docs'] }),
            );
            expect(err, format).toBeInstanceOf(TypeError);
            expect((err as Error).message).toBe(
                `@nowline/export: --page-break applies to pdf and pptx, not ${format}.`,
            );
        }
    });

    it('treats an empty list as unset, and rejects an id that is not a string', async () => {
        await expect(
            run('partner-multi.nowline', 'svg', { pageBreak: [] }),
        ).resolves.toBeInstanceOf(Uint8Array);
        const err = await errorOf(
            run('partner-multi.nowline', 'pdf', { pageBreak: ['docs', 3 as unknown as string] }),
        );
        expect((err as Error).message).toBe(
            '@nowline/export: inputs.pageBreak must hold swimlane ids.',
        );
    });

    it('leaves the ids unused for a pdf that may not split: no validation, no extra pages', async () => {
        // A project-wide `page-break:` with `pages` left at 1 is a stored preference.
        const plain = await run('partner-multi.nowline', 'pdf', { pages: 1 });
        const withIds = await run('partner-multi.nowline', 'pdf', {
            pages: 1,
            pageBreak: ['docz', 'docs'],
        });
        expect(Buffer.from(withIds).equals(Buffer.from(plain))).toBe(true);
    });
});
