// `RenderInputs.pageBreak` makes pages (specs/paged-export.md D6, "Forced breaks",
// m4.s2): each listed swimlane starts a slide or a PDF page, the split notice counts
// them, and with `split` the breaks apply inside each piece. The count depends on
// the date (D2), so every export here pins `today`.

import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { exportDocument, type RenderInputs } from '@nowline/export';
import { describe, expect, it } from 'vitest';
import { canonicalFonts, createNodeHost } from '../determinism/node-surface.js';

const TESTS = path.resolve(import.meta.dirname, '../../../tests');
const TODAY = new Date(Date.UTC(2026, 1, 9));
const host = createNodeHost(TESTS);

/** A Google-slides deck page with the `title-only` margin, as the deck recipe uses. */
async function deck(
    file: string,
    format: 'pptx' | 'pdf',
    extra: Partial<RenderInputs> = {},
): Promise<{ bytes: Uint8Array; notices: string[] }> {
    const source = await fs.readFile(path.join(TESTS, file), 'utf8');
    const notices: string[] = [];
    const bytes = await exportDocument(
        source,
        format,
        {
            sourcePath: path.join(TESTS, file),
            today: TODAY,
            locale: 'en-US',
            theme: 'light',
            fonts: await canonicalFonts(),
            pngScale: 1,
            ...(format === 'pptx' ? { pageSize: 'google', margin: 'title-only' } : {}),
            pages: 'auto',
            onNotice: (n: string) => notices.push(n),
            ...extra,
        },
        host,
    );
    return { bytes, notices };
}

function slides(bytes: Uint8Array): string[] {
    const buf = Buffer.from(bytes);
    const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    const count = buf.readUInt16LE(end + 10);
    let at = buf.readUInt32LE(end + 16);
    const found: Array<{ n: number; text: string }> = [];
    for (let i = 0; i < count; i++) {
        const method = buf.readUInt16LE(at + 10);
        const size = buf.readUInt32LE(at + 20);
        const nameLen = buf.readUInt16LE(at + 28);
        const extraLen = buf.readUInt16LE(at + 30);
        const commentLen = buf.readUInt16LE(at + 32);
        const local = buf.readUInt32LE(at + 42);
        const name = buf.toString('utf8', at + 46, at + 46 + nameLen);
        at += 46 + nameLen + extraLen + commentLen;
        const m = /^ppt\/slides\/slide(\d+)\.xml$/.exec(name);
        if (!m) continue;
        const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
        const data = buf.subarray(start, start + size);
        found.push({
            n: Number(m[1]),
            text: (method === 8 ? inflateRawSync(data) : data).toString('utf8'),
        });
    }
    return found.sort((a, b) => a.n - b.n).map((f) => f.text);
}

const pdfPages = (bytes: Uint8Array): number =>
    Buffer.from(bytes)
        .toString('latin1')
        .match(/\/Type\s*\/Page(?![A-Za-z])/g)?.length ?? 0;

describe('RenderInputs.pageBreak makes pages', () => {
    it('pptx: tests/partner-multi.nowline is 2 slides, and 3 with docs and support listed', async () => {
        const plain = await deck('partner-multi.nowline', 'pptx');
        expect(slides(plain.bytes)).toHaveLength(2);
        const broken = await deck('partner-multi.nowline', 'pptx', {
            pageBreak: ['docs', 'support'],
        });
        const pages = slides(broken.bytes);
        expect(pages).toHaveLength(3);
        // Each slide starts with its lane: its items are on it, the next lane's are not.
        expect(pages[0]).toContain('item:plugin-alpha');
        expect(pages[0]).not.toContain('item:docs-draft');
        expect(pages[1]).toContain('item:docs-draft');
        expect(pages[1]).not.toContain('item:support-training');
        expect(pages[2]).toContain('item:support-training');
        expect(pages[2]).not.toContain('item:docs-draft');
    }, 60_000);

    it('says so once, counting the forced slides, and no longer claims one slide would keep the text', async () => {
        const plain = await deck('partner-multi.nowline', 'pptx');
        expect(plain.notices).toEqual([
            'pptx: split into 2 slides to keep labels at 8 pt; --min-text-size 6 keeps one slide',
        ]);
        const broken = await deck('partner-multi.nowline', 'pptx', {
            pageBreak: ['docs', 'support'],
        });
        expect(broken.notices).toEqual(['pptx: split into 3 slides at the --page-break swimlanes']);
    }, 60_000);

    it('splits a roadmap whose text would fit one slide, when a lane is listed', async () => {
        // Letter landscape pptx at the content's own size keeps one slide by the floor.
        const fits = { pageSize: '16:9', margin: 'blank', minTextSize: 1 } as const;
        const plain = await deck('partner-multi.nowline', 'pptx', fits);
        expect(slides(plain.bytes)).toHaveLength(1);
        const broken = await deck('partner-multi.nowline', 'pptx', {
            ...fits,
            pageBreak: ['docs'],
        });
        expect(slides(broken.bytes)).toHaveLength(2);
    }, 60_000);

    it('leaves the output alone when only the first lane is listed', async () => {
        const plain = await deck('partner-multi.nowline', 'pptx');
        const first = await deck('partner-multi.nowline', 'pptx', { pageBreak: ['plugin'] });
        expect(Buffer.from(first.bytes).equals(Buffer.from(plain.bytes))).toBe(true);
        expect(first.notices).toEqual(plain.notices);
    }, 60_000);

    it('pdf --pages auto: a page for each listed lane', async () => {
        const fits = { pageSize: 'letter' } as const;
        const plain = await deck('partner-multi.nowline', 'pdf', fits);
        expect(pdfPages(plain.bytes)).toBe(1);
        const broken = await deck('partner-multi.nowline', 'pdf', {
            ...fits,
            pageBreak: ['docs', 'support'],
        });
        expect(pdfPages(broken.bytes)).toBe(3);
    }, 60_000);

    it('applies inside each piece of a split, one page or more for each', async () => {
        const split = [new Date(Date.UTC(2026, 1, 16))];
        const plain = await deck('partner-multi.nowline', 'pptx', { split });
        const broken = await deck('partner-multi.nowline', 'pptx', {
            split,
            pageBreak: ['docs', 'support'],
        });
        const pieces = split.length + 1;
        expect(slides(plain.bytes).length).toBeGreaterThanOrEqual(pieces);
        // Three lane groups in each piece: a slide each, counted in one notice.
        expect(slides(broken.bytes)).toHaveLength(pieces * 3);
        expect(broken.notices.filter((n) => n.startsWith('pptx: split into'))).toEqual([
            `pptx: split into ${pieces * 3} slides at the --page-break swimlanes`,
        ]);
    }, 60_000);

    it('starts a slide at a lane inside an isolated include', async () => {
        const base = { pageSize: '4:3', margin: 'title-and-content' } as const;
        const onboardingOn = (xml: string): boolean => xml.includes('item:onboarding-');
        const startOf = (all: string[]): string =>
            all.find((xml) => xml.includes('item:integration-1')) ?? '';
        const plain = await deck('paged-include.nowline', 'pptx', base);
        const broken = await deck('paged-include.nowline', 'pptx', {
            ...base,
            pageBreak: ['integration'],
        });
        expect(slides(plain.bytes)).toHaveLength(6);
        // The mark no longer takes a band of height, so the same slides hold the
        // lane's rows: the forced cut moves where the lane starts, not the count.
        expect(slides(broken.bytes)).toHaveLength(6);
        // Without the break the first of the lane's slides still carries the lane above it.
        expect(onboardingOn(startOf(slides(plain.bytes)))).toBe(true);
        // With it, the lane's first slide holds none of the previous lane's items.
        expect(onboardingOn(startOf(slides(broken.bytes)))).toBe(false);
    }, 60_000);
});
