import { renderSvg } from '@nowline/renderer';
import { unzipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import { exportPptx } from '../src/index.js';
import { renderFile } from './corpus.js';
import { buildExportInputs, MINIMAL_FIXTURE } from './helpers.js';
import { assertWellFormed } from './xml.js';

const decode = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

async function minimal() {
    const inputs = await buildExportInputs(MINIMAL_FIXTURE);
    return { inputs, svg: await renderSvg(inputs.model, {}) };
}

describe('exportPptx with the renderer output', () => {
    it('puts the translated shapes and the background on the slide', async () => {
        const { inputs, svg } = await minimal();
        const slide = decode(unzipSync(await exportPptx(inputs, svg))['ppt/slides/slide1.xml']);
        assertWellFormed(slide, 'slide1.xml');
        expect(slide).toMatch(
            /<p:bg><p:bgPr><a:solidFill><a:srgbClr val="[0-9A-F]{6}"\/><\/a:solidFill><a:effectLst\/><\/p:bgPr><\/p:bg>/,
        );
        expect(slide).toContain('name="background"');
        expect(slide).toContain('name="item:design"');
        expect(slide).toContain('<a:t>Design</a:t>');
        // The slide's own tree is id 1; shapes start at 2.
        expect(slide).toMatch(
            /<p:grpSpPr>.*?<\/p:grpSpPr><p:sp><p:nvSpPr><p:cNvPr id="2" name="background"\/>/,
        );
    });

    it('keeps every shape inside the slide', async () => {
        const { inputs, svg } = await minimal();
        const files = unzipSync(await exportPptx(inputs, svg));
        const sld = /<p:sldSz cx="(\d+)" cy="(\d+)"/.exec(decode(files['ppt/presentation.xml']));
        const [w, h] = [Number(sld?.[1]), Number(sld?.[2])];
        const slide = decode(files['ppt/slides/slide1.xml']);
        // A fixed page centers the content inside the margins: the background rect is the content box.
        const box =
            /name="background"\/>.*?<a:off x="(\d+)" y="(\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"/.exec(
                slide,
            );
        const [x, y, cx, cy] = box!.slice(1).map(Number);
        expect(x).toBeGreaterThanOrEqual(36 * 12700 - 1);
        expect(y).toBeGreaterThanOrEqual(36 * 12700 - 1);
        expect(x + cx).toBeLessThanOrEqual(w - 36 * 12700 + 1);
        expect(y + cy).toBeLessThanOrEqual(h - 36 * 12700 + 1);
    });

    it('sends notices to onWarning, and to stderr by default', async () => {
        const inputs = await buildExportInputs(MINIMAL_FIXTURE);
        const svg = (await renderSvg(inputs.model, {})).replace('</svg>', '<foo/></svg>');
        const seen: string[] = [];
        await exportPptx(inputs, svg, { onWarning: (m) => seen.push(m) });
        expect(seen).toEqual(['pptx: dropped 1 <foo> element: no PowerPoint equivalent']);

        const write = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
        try {
            await exportPptx(inputs, svg);
            expect(write).toHaveBeenCalledWith(
                'pptx: dropped 1 <foo> element: no PowerPoint equivalent\n',
            );
        } finally {
            write.mockRestore();
        }
    });

    it('notes the clamped labels of a very tall roadmap and not with --page-size content', async () => {
        const inputs = await buildExportInputs(MINIMAL_FIXTURE);
        const svg = await renderFile('examples/long.nowline');
        const fixed: string[] = [];
        await exportPptx(inputs, svg, { onWarning: (m) => fixed.push(m) });
        expect(fixed).toHaveLength(1);
        expect(fixed[0]).toMatch(
            /text labels below PowerPoint's 1 pt minimum were set to 1 pt; try --page-size content$/,
        );
        const content: string[] = [];
        await exportPptx(inputs, svg, { pageSize: 'content', onWarning: (m) => content.push(m) });
        expect(content).toEqual([]);
    });
});

describe('exportPptx hyperlinks', () => {
    const slideOf = async (svg: string) => {
        const inputs = await buildExportInputs(MINIMAL_FIXTURE);
        const files = unzipSync(await exportPptx(inputs, svg));
        return {
            slide: decode(files['ppt/slides/slide1.xml']),
            rels: decode(files['ppt/slides/_rels/slide1.xml.rels']),
        };
    };
    const relationships = (
        rels: string,
    ): Array<{ id: string; type: string; target: string; mode?: string }> =>
        [
            ...rels.matchAll(
                /<Relationship Id="([^"]+)" Type="([^"]+)" Target="([^"]*)"(?: TargetMode="([^"]+)")?\/>/g,
            ),
        ].map((m) => ({ id: m[1], type: m[2], target: m[3], mode: m[4] }));

    it('gives tests/entity-links.nowline one external relationship per distinct URL, all resolving', async () => {
        const svg = await renderFile('tests/entity-links.nowline');
        const { slide, rels } = await slideOf(svg);
        assertWellFormed(rels, 'slide1.xml.rels');
        const all = relationships(rels);
        const ids = all.map((r) => r.id);
        expect(new Set(ids).size).toBe(ids.length);

        // Every r:id on the slide has a relationship.
        const used = [...new Set([...slide.matchAll(/r:id="([^"]+)"/g)].map((m) => m[1]))];
        expect(used.length).toBeGreaterThan(1);
        for (const id of used) expect(ids, id).toContain(id);

        // rId1 is the layout; links follow from rId2 in first-occurrence document order.
        expect(all[0]).toMatchObject({ id: 'rId1', target: '../slideLayouts/slideLayout1.xml' });
        const links = all.slice(1);
        expect(links.map((r) => r.id)).toEqual(links.map((_, i) => `rId${i + 2}`));
        for (const l of links) {
            expect(l.type).toBe(
                'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink',
            );
            expect(l.mode).toBe('External');
        }
        const hrefs = [...svg.matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => m[1]);
        expect(links.map((l) => l.target)).toEqual([...new Set(hrefs)]);
        expect(links.map((l) => l.target)).toContain('https://nowline.io');
    });

    it('with noLinks keeps only the attribution link', async () => {
        const svg = await renderFile('tests/entity-links.nowline', 'light', { noLinks: true });
        const { slide, rels } = await slideOf(svg);
        const links = relationships(rels).slice(1);
        expect(links.map((l) => l.target)).toEqual(['https://nowline.io']);
        const used = new Set([...slide.matchAll(/r:id="([^"]+)"/g)].map((m) => m[1]));
        expect([...used]).toEqual(['rId2']);
    });

    it('escapes an & in a URL in the relationship target', async () => {
        const inputs = await buildExportInputs(MINIMAL_FIXTURE);
        const svg = (await renderSvg(inputs.model, {})).replace(
            '</svg>',
            '<a href="https://x.example/?a=1&amp;b=&quot;2&quot;"><rect x="0" y="0" width="9" height="9" fill="#000"/></a></svg>',
        );
        const { rels } = await slideOf(svg);
        assertWellFormed(rels, 'slide1.xml.rels');
        expect(rels).toContain(
            'Target="https://x.example/?a=1&amp;b=&quot;2&quot;" TargetMode="External"',
        );
    });
});
