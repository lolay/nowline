import { unzipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { exportPptx, layoutSlide } from '../src/index.js';
import { PART_ORDER } from '../src/ooxml.js';
import { buildExportInputs, MINIMAL_FIXTURE } from './helpers.js';
import { assertWellFormed } from './xml.js';

// The smallest SVG the exporter accepts; the package tests do not depend on
// the renderer's output (translate.test.ts and corpus.test.ts do).
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"></svg>';

async function inputsWith(today?: Date) {
    return buildExportInputs(MINIMAL_FIXTURE, { today });
}

const decode = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

describe('package parts', () => {
    // Regression: an empty <p:normalViewPr/> is invalid against pml.xsd, and
    // PowerPoint opened every deck with a repair prompt.
    it('gives normalViewPr the children pml.xsd requires', async () => {
        const files = unzipSync(await exportPptx(await inputsWith(), SVG));
        const view = decode(files['ppt/viewProps.xml']);
        expect(view).toMatch(
            /<p:normalViewPr><p:restoredLeft sz="\d+"\/><p:restoredTop sz="\d+"\/><\/p:normalViewPr>/,
        );
    });

    it('holds exactly the design parts, in order', async () => {
        const zip = await exportPptx(await inputsWith(), SVG);
        expect(Object.keys(unzipSync(zip))).toEqual([...PART_ORDER]);
        expect(PART_ORDER).toHaveLength(16);
    });

    it('writes well-formed XML in every part', async () => {
        const files = unzipSync(await exportPptx(await inputsWith(), SVG));
        for (const [path, bytes] of Object.entries(files)) {
            assertWellFormed(decode(bytes), path);
            expect(
                decode(bytes).startsWith(
                    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n',
                ),
            ).toBe(true);
        }
    });

    it('resolves every relationship target to a part', async () => {
        const files = unzipSync(await exportPptx(await inputsWith(), SVG));
        const rels = Object.keys(files).filter((p) => p.endsWith('.rels'));
        expect(rels).toHaveLength(5);
        for (const rel of rels) {
            // `a/_rels/b.xml.rels` describes `a/b.xml`; the root `_rels/.rels` describes the package.
            const dir = rel.replace(/_rels\/[^/]*$/, '');
            for (const m of decode(files[rel]).matchAll(/Target="([^"]+)"/g)) {
                const target = new URL(m[1], `http://x/${dir}`).pathname.slice(1);
                expect(Object.keys(files), `${rel} -> ${m[1]}`).toContain(target);
            }
        }
    });

    it('covers every part in [Content_Types].xml and names no missing part', async () => {
        const files = unzipSync(await exportPptx(await inputsWith(), SVG));
        const types = decode(files['[Content_Types].xml']);
        const overrides = [...types.matchAll(/PartName="\/([^"]+)"/g)].map((m) => m[1]);
        const defaults = [...types.matchAll(/Extension="([^"]+)"/g)].map((m) => m[1]);
        for (const part of Object.keys(files)) {
            if (part === '[Content_Types].xml') continue;
            const ext = part.slice(part.lastIndexOf('.') + 1);
            if (ext === 'rels') expect(defaults).toContain('rels');
            else expect(overrides, part).toContain(part);
        }
        for (const part of overrides) expect(Object.keys(files)).toContain(part);
        expect(defaults).toEqual(['rels', 'xml']);
    });

    it('stores the slide size in presentation.xml', async () => {
        const files = unzipSync(await exportPptx(await inputsWith(), SVG));
        expect(decode(files['ppt/presentation.xml'])).toContain(
            '<p:sldSz cx="12192000" cy="6858000"/>',
        );
    });
});

describe('determinism', () => {
    it('writes byte-identical output for one input', async () => {
        const inputs = await inputsWith(new Date(Date.UTC(2026, 1, 9)));
        const a = await exportPptx(inputs, SVG);
        const b = await exportPptx(inputs, SVG);
        expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    });

    describe('dates', () => {
        afterEach(() => {
            vi.useRealTimers();
        });

        const created = (files: Record<string, Uint8Array>): string[] =>
            [...decode(files['docProps/core.xml']).matchAll(/>(\d{4}-\d\d-\d\dT[^<]+)</g)].map(
                (m) => m[1],
            );

        it('takes options.generated, then inputs.today, then 2026-01-05', async () => {
            const today = new Date(Date.UTC(2026, 1, 9, 17, 30));
            const generated = new Date(Date.UTC(2025, 11, 31, 23, 59));
            const withToday = await inputsWith(today);
            expect(created(unzipSync(await exportPptx(withToday, SVG, { generated })))).toEqual([
                '2025-12-31T00:00:00Z',
                '2025-12-31T00:00:00Z',
            ]);
            expect(created(unzipSync(await exportPptx(withToday, SVG)))).toEqual([
                '2026-02-09T00:00:00Z',
                '2026-02-09T00:00:00Z',
            ]);
            expect(created(unzipSync(await exportPptx(await inputsWith(), SVG)))).toEqual([
                '2026-01-05T00:00:00Z',
                '2026-01-05T00:00:00Z',
            ]);
        });

        it('never reads the clock', async () => {
            const inputs = await inputsWith();
            vi.useFakeTimers();
            vi.setSystemTime(new Date(Date.UTC(2031, 5, 1, 8)));
            const a = await exportPptx(inputs, SVG);
            vi.setSystemTime(new Date(Date.UTC(2044, 10, 20, 21)));
            const b = await exportPptx(inputs, SVG);
            expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
        });
    });

    describe('time zones', () => {
        const original = process.env.TZ;
        afterEach(() => {
            if (original === undefined) delete process.env.TZ;
            else process.env.TZ = original;
        });

        it('writes the same bytes under TZ=UTC and TZ=America/Santiago', async () => {
            const inputs = await inputsWith();
            // A date whose UTC day is not its local day in the far zones.
            const generated = new Date(Date.UTC(2026, 8, 6, 3, 30));
            const offsets = new Set<number>();
            const hashes = new Set<string>();
            for (const tz of ['UTC', 'America/Santiago', 'Asia/Tokyo', 'America/Los_Angeles']) {
                process.env.TZ = tz;
                offsets.add(new Date(2026, 8, 6, 12).getTimezoneOffset());
                const bytes = await exportPptx(inputs, SVG, { generated });
                hashes.add(Buffer.from(bytes).toString('base64'));
            }
            // The zone really changed under the test, and the bytes did not.
            expect(offsets.size).toBeGreaterThan(1);
            expect(hashes.size).toBe(1);
        });
    });
});

describe('core.xml', () => {
    it('uses the roadmap title and author, then the options', async () => {
        const inputs = await inputsWith();
        let core = decode(unzipSync(await exportPptx(inputs, SVG))['docProps/core.xml']);
        expect(core).toContain('<dc:title>Minimal Example</dc:title>');
        expect(core).toContain('<dc:creator>Acme</dc:creator>');
        core = decode(
            unzipSync(await exportPptx(inputs, SVG, { title: 'A & B', author: 'Zed' }))[
                'docProps/core.xml'
            ],
        );
        expect(core).toContain('<dc:title>A &amp; B</dc:title>');
        expect(core).toContain('<dc:creator>Zed</dc:creator>');
    });

    it('falls back to "Nowline Roadmap" and omits a missing author', async () => {
        const inputs = await buildExportInputs(
            'nowline v1\n\nroadmap r\n\nswimlane s "S"\n  item a "A" duration:1w\n',
        );
        const core = decode(unzipSync(await exportPptx(inputs, SVG))['docProps/core.xml']);
        expect(core).not.toContain('<dc:creator>');
        expect(core).toMatch(/<dc:title>[^<]+<\/dc:title>/);
    });
});

describe('layoutSlide', () => {
    const content = { width: 1280, height: 640 }; // 960 x 480 pt

    it('defaults to a widescreen (13 1/3 x 7.5 in) slide and scales to fit the margins', () => {
        const l = layoutSlide(content);
        expect(l.slideWidthEmu).toBe(12192000);
        expect(l.slideHeightEmu).toBe(6858000);
        // (960 - 72) / 960 limits the width.
        expect(l.emuPerPx).toBeCloseTo(9525 * (888 / 960), 6);
        expect(l.offsetX).toBe(36 * 12700);
    });

    it('scales up a small roadmap (unlike PDF) and centers it', () => {
        const l = layoutSlide({ width: 400, height: 200 }); // 300 x 150 pt
        // min((960-72)/300, (540-72)/150) = min(2.96, 3.12)
        expect(l.emuPerPx).toBeCloseTo(9525 * 2.96, 6);
        expect(l.offsetX).toBe(Math.round(36 * 12700));
        expect(l.offsetY).toBe(Math.round(((540 - 150 * 2.96) / 2) * 12700));
    });

    it('sizes the slide to the content with --page-size content', () => {
        const l = layoutSlide(content, { pageSize: 'content', margin: '10pt' });
        expect(l.emuPerPx).toBe(9525);
        expect(l.slideWidthEmu).toBe((960 + 20) * 12700);
        expect(l.slideHeightEmu).toBe((480 + 20) * 12700);
        expect(l.offsetX).toBe(10 * 12700);
    });

    it('raises a tiny content slide to 1 in and centers the content', () => {
        const l = layoutSlide({ width: 16, height: 16 }, { pageSize: 'content', margin: '0' }); // 12 pt
        expect(l.slideWidthEmu).toBe(72 * 12700);
        expect(l.offsetX).toBe(30 * 12700);
    });

    it('shrinks content larger than 56 in to the PowerPoint maximum', () => {
        const l = layoutSlide(
            { width: 10000, height: 20000 },
            { pageSize: 'content', margin: 'blank' },
        );
        expect(l.slideHeightEmu).toBe(4032 * 12700);
        expect(l.emuPerPx).toBeLessThan(9525);
    });

    it('rejects a fixed page outside 1 to 56 in', () => {
        expect(() => layoutSlide(content, { pageSize: '60x10in' })).toThrow(/1 to 56 in/);
        expect(() => layoutSlide(content, { pageSize: '0.5x4in', margin: '0' })).toThrow(
            /1 to 56 in/,
        );
    });

    it('takes the pptx sizes as written, with no orientation, and checks the margin', () => {
        expect(layoutSlide(content, { pageSize: 'widescreen' })).toEqual(layoutSlide(content));
        expect(layoutSlide(content, { pageSize: '16:9' })).toEqual(layoutSlide(content));
        expect(layoutSlide(content, { pageSize: 'standard' }).slideWidthEmu).toBe(9_144_000);
        expect(layoutSlide(content, { pageSize: '16:10' }).slideWidthEmu).toBe(864 * 12700);
        const google = layoutSlide(content, { pageSize: 'google' });
        expect([google.slideWidthEmu, google.slideHeightEmu]).toEqual([9_144_000, 5_143_500]);
        const portrait = layoutSlide(content, { pageSize: '3:4' });
        expect([portrait.slideWidthEmu, portrait.slideHeightEmu]).toEqual([
            405 * 12700,
            540 * 12700,
        ]);
        expect(layoutSlide(content, { pageSize: '7.5x10in' }).slideWidthEmu).toBe(540 * 12700);
        expect(() => layoutSlide(content, { margin: '400pt' })).toThrow(/margin/);
    });

    it('rejects a PDF preset, as a string or parsed', () => {
        expect(() => layoutSlide(content, { pageSize: 'letter' })).toThrow(
            /invalid page size "letter" for pptx\. Expected widescreen \(16:9\)/,
        );
        expect(() =>
            layoutSlide(content, { pageSize: { kind: 'preset', name: 'letter' } }),
        ).toThrow(/for pptx/);
    });

    it('takes 1 to 4 margins and centers the content inside them', () => {
        const l = layoutSlide({ width: 400, height: 200 }, { margin: '72pt,36pt,0,108pt' });
        // Inside the margins: 960 - 144 = 816 wide, 540 - 72 = 468 tall.
        const k = Math.min(816 / 300, 468 / 150);
        expect(l.emuPerPx).toBeCloseTo(9525 * k, 6);
        expect(l.offsetX).toBe(Math.round((108 + (816 - 300 * k) / 2) * 12700));
        expect(l.offsetY).toBe(Math.round((72 + (468 - 150 * k) / 2) * 12700));
        expect(
            layoutSlide(content, { margin: { top: 36, right: 36, bottom: 36, left: 36 } }),
        ).toEqual(layoutSlide(content));
    });

    it('resolves a named margin against the slide: PowerPoint layouts, or Google on google', () => {
        const tc = layoutSlide({ width: 400, height: 200 }, { margin: 'title-and-content' });
        // The body placeholder: 838,200 from each side, 1,825,625 from the top,
        // 681,037 from the bottom of 12,192,000 x 6,858,000.
        const boxW = (12_192_000 - 2 * 838_200) / 12700;
        const boxH = (6_858_000 - 1_825_625 - 681_037) / 12700;
        const k = Math.min(boxW / 300, boxH / 150);
        expect(tc.emuPerPx).toBeCloseTo(9525 * k, 6);
        expect(tc.offsetY).toBe(Math.round((1_825_625 / 12700 + (boxH - 150 * k) / 2) * 12700));
        const g = layoutSlide(
            { width: 400, height: 200 },
            { pageSize: 'google', margin: 'title-only' },
        );
        const gW = (9_144_000 - 2 * 311_700) / 12700;
        const gH = (5_143_500 - 1_017_725 - 480_283) / 12700;
        expect(g.emuPerPx).toBeCloseTo(9525 * Math.min(gW / 300, gH / 150), 6);
        expect(g.offsetX).toBe(
            Math.round((311_700 / 12700 + (gW - 300 * Math.min(gW / 300, gH / 150)) / 2) * 12700),
        );
    });

    it("sizes a content slide so the content fills a named margin's body area", () => {
        const l = layoutSlide(content, { pageSize: 'content', margin: 'title-and-content' });
        expect(l.emuPerPx).toBe(9525);
        const f = {
            side: 838_200 / 12_192_000,
            top: 1_825_625 / 6_858_000,
            bottom: 681_037 / 6_858_000,
        };
        expect(l.slideWidthEmu).toBe(Math.round((960 / (1 - 2 * f.side)) * 12700));
        expect(l.slideHeightEmu).toBe(Math.round((480 / (1 - f.top - f.bottom)) * 12700));
        expect(l.offsetX).toBe(Math.round(f.side * (960 / (1 - 2 * f.side)) * 12700));
    });
});
