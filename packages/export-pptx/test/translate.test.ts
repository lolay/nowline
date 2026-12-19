import { SHADOW_PARAMS } from '@nowline/layout';
import { describe, expect, it } from 'vitest';
import { fontTextWidth } from '../src/font-width.js';
import { SHADOWS, type TranslateOptions, translateSvg } from '../src/translate.js';
import { assertWellFormed } from './xml.js';

const PX = 9525; // EMU per px at scale 1

interface Run {
    xml: string;
    notices: string[];
    nextId: number;
    background?: string;
    groupCount: number;
}

/** Translate `body` inside a 200 x 100 px svg, at 1 px = 9525 EMU unless told otherwise. */
function run(body: string, options: Partial<TranslateOptions> = {}, attrs = ''): Run {
    const notices: string[] = [];
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100"${attrs}>${body}</svg>`;
    const r = translateSvg(svg, {
        emuPerPx: PX,
        offsetX: 0,
        offsetY: 0,
        onWarning: (m) => notices.push(m),
        ...options,
    });
    assertWellFormed(`<r xmlns:a="a" xmlns:p="p">${r.shapesXml}</r>`, 'shapes');
    return {
        xml: r.shapesXml,
        notices,
        nextId: r.nextId,
        background: r.background,
        groupCount: r.groupCount,
    };
}

const attr = (xml: string, name: string): string[] =>
    [...xml.matchAll(new RegExp(`(?<![\\w:-])${name}="([^"]*)"`, 'g'))].map((m) => m[1]);

/** Shape names in document order (the `adj` guide names of rounded rects are not shapes). */
const names = (xml: string): string[] => attr(xml, 'name').filter((n) => n !== 'adj');

describe('background', () => {
    it('turns the first covering root rect into the background shape and the slide fill', () => {
        const r = run(
            '<rect fill="#f8fafc" height="100" width="200" x="0" y="0"/><rect x="1" y="1" width="5" height="5" fill="#000"/>',
        );
        expect(r.background).toBe('F8FAFC');
        expect(attr(r.xml, 'name')).toEqual(['background', 'rect 3']);
        expect(r.xml).toContain('<a:off x="0" y="0"/><a:ext cx="1905000" cy="952500"/>');
    });

    it('does not treat a smaller first rect as the background', () => {
        const r = run('<rect fill="#f8fafc" height="50" width="200" x="0" y="0"/>');
        expect(r.background).toBeUndefined();
        expect(attr(r.xml, 'name')).toEqual(['rect 2']);
    });

    it('sets no slide background for a translucent covering rect, and still draws the rect', () => {
        const r = run('<rect fill="#2563eb80" height="100" width="200" x="0" y="0"/>');
        expect(r.background).toBeUndefined();
        expect(attr(r.xml, 'name')).toEqual(['background']);
        expect(r.xml).toContain('<a:alpha val="50196"/>');
    });

    it('takes no background from a canvas-sized rect that is not the first drawn element', () => {
        const r = run(
            '<defs/><g data-layer="timeline"><rect x="3" y="3" width="4" height="4" fill="#000"/></g><rect fill="#f8fafc" height="100" width="200" x="0" y="0"/>',
        );
        expect(r.background).toBeUndefined();
        expect(attr(r.xml, 'name')).not.toContain('background');
    });

    it('looks past <style> and <metadata> for the background', () => {
        const r = run(
            '<style>.a{}</style><metadata/><rect fill="#f8fafc" height="100" width="200" x="0" y="0"/>',
        );
        expect(r.background).toBe('F8FAFC');
    });

    it('looks past <defs> for the background', () => {
        const r = run('<defs/><rect fill="#f8fafc" height="100" width="200" x="0" y="0"/>');
        expect(r.background).toBe('F8FAFC');
    });

    it('has no background when the covering rect has no fill', () => {
        const r = run('<rect fill="none" stroke="#000" height="100" width="200" x="0" y="0"/>');
        expect(r.background).toBeUndefined();
    });
});

describe('rect', () => {
    it('writes a rectangle with fill and a stroke in EMU', () => {
        const r = run(
            '<rect x="10" y="20" width="100" height="50" fill="#abc" stroke="#112233" stroke-width="2"/>',
        );
        expect(r.xml).toBe(
            '<p:sp><p:nvSpPr><p:cNvPr id="2" name="rect 2"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>' +
                '<a:xfrm><a:off x="95250" y="190500"/><a:ext cx="952500" cy="476250"/></a:xfrm>' +
                '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>' +
                '<a:solidFill><a:srgbClr val="AABBCC"/></a:solidFill>' +
                '<a:ln w="19050"><a:solidFill><a:srgbClr val="112233"/></a:solidFill></a:ln>' +
                '</p:spPr></p:sp>',
        );
    });

    it('writes a rounded rectangle with the adjust value from rx', () => {
        const adj = (rx: string, w = 100, h = 20): string =>
            attr(
                run(
                    `<rect x="0" y="0" width="${w}" height="${h}" rx="${rx}" ry="${rx}" fill="#000"/>`,
                ).xml,
                'fmla',
            )[0];
        expect(adj('4')).toBe('val 20000'); // 4 / min(100, 20)
        expect(adj('10')).toBe('val 50000'); // a pill
        expect(adj('30')).toBe('val 50000'); // capped at half the short side
        expect(run('<rect x="0" y="0" width="9" height="9" rx="2" fill="#000"/>').xml).toContain(
            'prst="roundRect"',
        );
        expect(run('<rect x="0" y="0" width="9" height="9" rx="0" fill="#000"/>').xml).toContain(
            'prst="rect"',
        );
    });

    it('writes no fill when fill is none or transparent, and no line without a stroke', () => {
        const none = run('<rect x="0" y="0" width="9" height="9" fill="none" stroke="#000"/>').xml;
        expect(none).toContain('<a:noFill/><a:ln w="9525">');
        const transparent = run(
            '<rect x="0" y="0" width="9" height="9" fill="#000" stroke="transparent"/>',
        ).xml;
        expect(transparent).toContain('<a:ln><a:noFill/></a:ln>');
    });

    it('skips a shape with neither fill nor stroke, and a zero-size rect', () => {
        expect(run('<rect x="0" y="0" width="9" height="9" fill="none"/>').xml).toBe('');
        expect(run('<rect x="0" y="0" width="0" height="9" fill="#000"/>').xml).toBe('');
        expect(
            run(
                '<rect x="0" y="0" width="9" height="9" fill="#000" stroke="#111" stroke-width="0"/>',
            ).xml,
        ).toContain('<a:ln><a:noFill/></a:ln>');
    });

    it('turns fill-opacity and stroke-opacity into alpha', () => {
        const xml = run(
            '<rect x="0" y="0" width="9" height="9" fill="#000" fill-opacity="0.25" stroke="#fff" stroke-opacity="0.5"/>',
        ).xml;
        expect(xml).toContain('<a:srgbClr val="000000"><a:alpha val="25000"/></a:srgbClr>');
        expect(xml).toContain('<a:srgbClr val="FFFFFF"><a:alpha val="50000"/></a:srgbClr>');
    });

    it('keeps a thin stroke at 1 EMU or more', () => {
        expect(
            run(
                '<rect x="0" y="0" width="9" height="9" fill="none" stroke="#000" stroke-width="0.00001"/>',
            ).xml,
        ).toContain('<a:ln w="1">');
    });

    it('rounds the endpoints so adjacent rects stay flush', () => {
        const r = run(
            '<rect x="0.3" y="0" width="10.4" height="5" fill="#000"/><rect x="10.7" y="0" width="5" height="5" fill="#000"/>',
            {
                emuPerPx: 3.3,
            },
        );
        const offs = attr(r.xml, 'x').map(Number);
        const exts = attr(r.xml, 'cx').map(Number);
        expect(offs[0] + exts[0]).toBe(offs[1]);
    });

    it('inherits paint from a parent g and lets the element override it', () => {
        const r = run(
            '<g fill="#ff0000" stroke="#00ff00"><rect x="0" y="0" width="9" height="9"/><rect x="0" y="0" width="9" height="9" fill="#0000ff"/></g>',
        );
        expect(r.xml).toContain('<a:srgbClr val="FF0000"/>');
        expect(r.xml).toContain('<a:srgbClr val="0000FF"/>');
        expect(r.xml).toContain('<a:srgbClr val="00FF00"/>');
    });
});

describe('line', () => {
    it('writes a straight connector from the min corner with the extents', () => {
        const r = run('<line x1="10" y1="20" x2="40" y2="20" stroke="#334155" stroke-width="2"/>');
        expect(r.xml).toBe(
            '<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="2" name="line 2"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr>' +
                '<a:xfrm><a:off x="95250" y="190500"/><a:ext cx="285750" cy="0"/></a:xfrm>' +
                '<a:prstGeom prst="line"><a:avLst/></a:prstGeom>' +
                '<a:ln w="19050"><a:solidFill><a:srgbClr val="334155"/></a:solidFill></a:ln></p:spPr></p:cxnSp>',
        );
    });

    it('flips when x2 < x1 or y2 < y1', () => {
        expect(run('<line x1="40" y1="5" x2="10" y2="5" stroke="#000"/>').xml).toContain(
            '<a:xfrm flipH="1">',
        );
        expect(run('<line x1="5" y1="40" x2="5" y2="10" stroke="#000"/>').xml).toContain(
            '<a:xfrm flipV="1">',
        );
        expect(run('<line x1="40" y1="40" x2="10" y2="10" stroke="#000"/>').xml).toContain(
            '<a:xfrm flipH="1" flipV="1">',
        );
    });

    it('skips a line with no stroke', () => {
        expect(run('<line x1="0" y1="0" x2="5" y2="5"/>').xml).toBe('');
    });
});

describe('circle', () => {
    it('writes an ellipse in the box (cx - r, cy - r, 2r, 2r)', () => {
        const r = run('<circle cx="50" cy="40" r="5" fill="#ff0000"/>');
        expect(r.xml).toContain('<a:off x="428625" y="333375"/><a:ext cx="95250" cy="95250"/>');
        expect(r.xml).toContain('<a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom>');
        expect(r.xml).toContain('name="circle 2"');
    });
});

describe('path', () => {
    const geom = (d: string, extra = 'fill="none" stroke="#000"'): string =>
        run(`<path d="${d}" ${extra}/>`).xml;

    it('writes custGeom with the box around the points and points relative to it', () => {
        const xml = geom('M 10 20 L 30 20 L 30 40');
        expect(xml).toContain('<a:off x="95250" y="190500"/><a:ext cx="190500" cy="190500"/>');
        expect(xml).toContain('<a:path w="190500" h="190500">');
        expect(xml).toContain(
            '<a:moveTo><a:pt x="0" y="0"/></a:moveTo><a:lnTo><a:pt x="190500" y="0"/></a:lnTo><a:lnTo><a:pt x="190500" y="190500"/></a:lnTo>',
        );
        expect(xml).toContain('name="path 2"');
    });

    it('turns H, V and Z into lines and close, and starts a subpath per M', () => {
        const xml = geom('M0 0 H10 V10 Z M20 20 L30 30');
        expect((xml.match(/<a:moveTo>/g) ?? []).length).toBe(2);
        expect((xml.match(/<a:lnTo>/g) ?? []).length).toBe(3);
        expect(xml).toContain('<a:close/>');
    });

    it('clamps a zero-height box to at least 1 EMU', () => {
        const xml = geom('M250 231 H324');
        expect(xml).toContain('<a:ext cx="704850" cy="1"/>');
        expect(xml).toContain('<a:path w="704850" h="1">');
    });

    it('raises a quadratic to a cubic exactly', () => {
        const xml = geom('M0 0 Q30 0 30 30');
        // c1 = (20, 0), c2 = (30, 10) in px
        expect(xml).toContain(
            `<a:cubicBezTo><a:pt x="${20 * PX}" y="0"/><a:pt x="${30 * PX}" y="${10 * PX}"/><a:pt x="${30 * PX}" y="${30 * PX}"/></a:cubicBezTo>`,
        );
    });

    it('turns an arc into cubics of at most 90 degrees', () => {
        const quarter = geom('M0 10 A10 10 0 0 1 10 0');
        expect((quarter.match(/<a:cubicBezTo>/g) ?? []).length).toBe(1);
        const half = geom('M0 10 A10 10 0 0 1 20 10');
        expect((half.match(/<a:cubicBezTo>/g) ?? []).length).toBe(2);
        expect(run('<path d="M0 0 A5 0 0 0 1 10 0" stroke="#000" fill="none"/>').xml).toContain(
            '<a:lnTo>',
        );
    });

    it('fills and strokes like any shape, and skips path data that draws nothing', () => {
        expect(geom('M0 0 L10 10', 'fill="#00f" stroke="#000" stroke-width="3"')).toContain(
            '<a:ln w="28575">',
        );
        expect(run('<path d="M 5 5" fill="#000"/>').xml).toBe('');
        expect(run('<path d="L 5 5" fill="#000"/>').xml).toBe('');
        expect(run('<path fill="#000"/>').xml).toBe('');
    });
});

describe('polygon', () => {
    it('writes a closed custGeom through its points', () => {
        const xml = run('<polygon points="0,0 10,0 10,10" fill="#000"/>').xml;
        expect(xml).toContain('name="polygon 2"');
        expect(xml).toContain('<a:lnTo>');
        expect(xml).toContain('<a:close/>');
    });
});

describe('text', () => {
    const t = (attrs: string, content = 'Hello', style = 'font-size="10" fill="#0f172a"'): string =>
        run(`<text x="100" y="50" ${style} ${attrs}>${content}</text>`).xml;
    // "Hello" in Arial at 10 px: (1479 + 1139 + 455 + 455 + 1139) / 2048 em, plus 5 % slack.
    const HELLO_PX = (4667 / 2048) * 10 * 1.05;
    const boxWidthPx = (xml: string): number => Number(attr(xml, 'cx')[0]) / PX;

    it('sizes the box to the real Arial width so Google Slides does not wrap it', () => {
        // Slides ignores wrap="none". "now" in Arial Bold is 2.0 em; the layout's
        // flat 0.58 em estimate (1.74 em) broke it onto two lines ("no" / "w").
        const bold = boxWidthPx(t('font-weight="700"', 'now', 'font-size="40" fill="#000"'));
        expect(bold).toBeGreaterThanOrEqual((4095 / 2048) * 40);
        expect(bold).toBeGreaterThan(3 * 40 * 0.58);
        const regular = boxWidthPx(t('', 'now', 'font-size="40" fill="#000"'));
        expect(regular).toBeGreaterThanOrEqual((3757 / 2048) * 40);
        expect(regular).toBeLessThan(bold);
    });

    it('sizes a wide all-caps bold label past the flat estimate', () => {
        // "MVP" in Arial Bold: (1706 + 1366 + 1366) / 2048 = 2.17 em.
        const w = boxWidthPx(t('font-weight="600"', 'MVP'));
        expect(w).toBeGreaterThanOrEqual((4438 / 2048) * 10);
        expect(w).toBeGreaterThan(3 * 10 * 0.58);
    });

    it('sizes monospace text at 0.6 em a character', () => {
        const w = boxWidthPx(t('font-family="monospace"', 'abcd'));
        expect(w).toBeCloseTo(4 * 10 * 0.6 * 1.05, 3);
    });

    it('writes a text box placed from the baseline', () => {
        // w = HELLO_PX; top = 50 - 9.05; height = 11.5
        expect(t('')).toBe(
            '<p:sp><p:nvSpPr><p:cNvPr id="2" name="text 2"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>' +
                `<a:xfrm><a:off x="${100 * PX}" y="${Math.round(40.95 * PX)}"/><a:ext cx="${Math.round((100 + HELLO_PX) * PX) - 100 * PX}" cy="${Math.round((40.95 + 11.5) * PX) - Math.round(40.95 * PX)}"/></a:xfrm>` +
                '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></p:spPr>' +
                '<p:txBody><a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t" rtlCol="0"><a:noAutofit/></a:bodyPr>' +
                '<a:lstStyle/><a:p><a:pPr algn="l"/><a:r><a:rPr sz="750"><a:solidFill><a:srgbClr val="0F172A"/></a:solidFill>' +
                '<a:latin typeface="Arial"/></a:rPr><a:t>Hello</a:t></a:r></a:p></p:txBody></p:sp>',
        );
    });

    it('anchors the box by text-anchor', () => {
        const left = (xml: string): number => Number(attr(xml, 'x')[0]);
        expect(left(t('text-anchor="start"'))).toBe(100 * PX);
        expect(left(t('text-anchor="middle"'))).toBe(Math.round((100 - HELLO_PX / 2) * PX));
        expect(left(t('text-anchor="end"'))).toBe(Math.round((100 - HELLO_PX) * PX));
        expect(t('text-anchor="middle"')).toContain('algn="ctr"');
        expect(t('text-anchor="end"')).toContain('algn="r"');
    });

    it('inherits text-anchor and font-size from a parent g', () => {
        const xml = run(
            '<g text-anchor="end" font-size="20"><text x="100" y="50" fill="#000">Hi</text></g>',
        ).xml;
        expect(xml).toContain('algn="r"');
        expect(xml).toContain('sz="1500"');
    });

    it('decodes entities and re-escapes them', () => {
        const xml = t('', 'A &amp; B &lt;c&gt; &quot;d&quot;');
        expect(xml).toContain('<a:t>A &amp; B &lt;c&gt; "d"</a:t>');
    });

    it('drops characters XML cannot carry', () => {
        expect(t('', 'a&#1;b&#xFFFE;c')).toContain('<a:t>abc</a:t>');
    });

    it('joins tspans into one paragraph and collapses whitespace across runs', () => {
        const xml = run(
            '<text x="1" y="9" font-size="10" fill="#000">  Done\n  <tspan fill="#f00"> x3</tspan>\t </text>',
        ).xml;
        expect((xml.match(/<a:p>/g) ?? []).length).toBe(1);
        expect(attr(xml, 'val')).toEqual(['000000', 'FF0000']);
        expect(xml.match(/<a:t>([^<]*)<\/a:t>/g)).toEqual(['<a:t>Done </a:t>', '<a:t>x3</a:t>']);
    });

    it('makes no shape for empty text or a text with no fill', () => {
        expect(t('', '   ')).toBe('');
        expect(t('', 'x', 'font-size="10" fill="none"')).toBe('');
    });

    it('sizes the font from font-size, the CTM and the slide scale', () => {
        expect(t('', 'x', 'font-size="12" fill="#000"')).toContain('sz="900"');
        const scaled = run('<text x="0" y="9" font-size="10" fill="#000">x</text>', {
            emuPerPx: PX * 2,
        }).xml;
        expect(scaled).toContain('sz="1500"');
    });

    it('applies fill-opacity to the run color', () => {
        expect(t('fill-opacity="0.5"')).toContain('<a:alpha val="50000"/>');
    });

    it('clamps a font below 1 pt with one notice and the --page-size content hint', () => {
        const r = run(
            '<text x="0" y="9" font-size="1" fill="#000">a</text><text x="0" y="9" font-size="1" fill="#000">b</text>',
            { emuPerPx: PX * 0.05 },
        );
        expect(r.xml).toContain('sz="100"');
        expect(r.notices).toEqual([
            "pptx: 2 text labels below PowerPoint's 1 pt minimum were set to 1 pt; try --page-size content",
        ]);
    });
});

describe('styled text', () => {
    const t = (style: string, content = 'Hi'): string =>
        run(`<text x="10" y="50" font-size="10" fill="#000" ${style}>${content}</text>`).xml;
    const rPr = (xml: string): string[] => [...xml.matchAll(/<a:rPr ([^>]*)>/g)].map((m) => m[1]);

    it('sets bold from font-weight 600 up', () => {
        expect(rPr(t('font-weight="600"'))).toEqual(['sz="750" b="1"']);
        expect(rPr(t('font-weight="700"'))).toEqual(['sz="750" b="1"']);
        expect(rPr(t('font-weight="bold"'))).toEqual(['sz="750" b="1"']);
        expect(rPr(t('font-weight="500"'))).toEqual(['sz="750"']);
        expect(rPr(t('font-weight="400"'))).toEqual(['sz="750"']);
    });

    it('sets italic from font-style', () => {
        expect(rPr(t('font-style="italic"'))).toEqual(['sz="750" i="1"']);
        expect(rPr(t('font-style="normal"'))).toEqual(['sz="750"']);
    });

    it('uses Courier New for a monospace family and Arial otherwise', () => {
        const mono = t('font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"');
        expect(mono).toContain('<a:latin typeface="Courier New"/>');
        const sans = t('font-family="system-ui, -apple-system, &quot;Segoe UI&quot;, sans-serif"');
        expect(sans).toContain('<a:latin typeface="Arial"/>');
    });

    it('inherits weight, style and family down a parent g', () => {
        const xml = run(
            '<g font-weight="700" font-style="italic" font-family="monospace"><text x="0" y="9" font-size="10" fill="#000">x</text></g>',
        ).xml;
        expect(rPr(xml)).toEqual(['sz="750" b="1" i="1"']);
        expect(xml).toContain('Courier New');
    });

    it('makes a tspan its own run with its fill, size, weight and style', () => {
        const xml = t(
            '',
            'Kickoff<tspan fill="#f00" font-size="8" font-weight="700" font-style="italic">12</tspan>',
        );
        expect(rPr(xml)).toEqual(['sz="750"', 'sz="600" b="1" i="1"']);
        expect(attr(xml, 'val')).toEqual(['000000', 'FF0000']);
        expect(xml.match(/<a:t>[^<]*<\/a:t>/g)).toEqual(['<a:t>Kickoff</a:t>', '<a:t>12</a:t>']);
        expect((xml.match(/<p:sp>/g) ?? []).length).toBe(1);
    });

    it('turns dy into a baseline shift of -dy over the parent font size', () => {
        const up = t('', 'a<tspan dy="-5" font-size="8">1</tspan>');
        // 8 px at 0.75 = 6 pt, times 1.6 to offset the Office apps' own shrink of a shifted run
        expect(rPr(up)[1]).toBe('sz="960" baseline="50000"');
        const down = t('', 'a<tspan dy="2">1</tspan>');
        expect(rPr(down)[1]).toBe('sz="1200" baseline="-20000"');
    });

    it('turns dx into leading spaces at the run size, at least one', () => {
        // Arial space = 0.278 em: 6.6 px at 6.6 px font is ~3.6 spaces -> 4; 2 px at 8 px -> 1
        const x6 = t('', 'a<tspan dx="6.6" font-size="6.6">x3</tspan>');
        expect(x6).toContain('<a:t>    x3</a:t>');
        const x2 = t('', 'a<tspan dx="2" font-size="8">1</tspan>');
        expect(x2).toContain('<a:t> 1</a:t>');
    });

    it('collapses whitespace across runs and trims the ends of the paragraph', () => {
        const xml = t('', '  a \n <tspan> b </tspan>  c  ');
        expect(xml.match(/<a:t>[^<]*<\/a:t>/g)).toEqual([
            '<a:t>a </a:t>',
            '<a:t>b </a:t>',
            '<a:t>c</a:t>',
        ]);
    });

    it('starts a new text box at a tspan with an absolute x or y', () => {
        const xml = run(
            '<text x="10" y="50" font-size="10" fill="#000" text-anchor="start">Owner' +
                '<tspan x="60" font-weight="700" fill="#f00">3</tspan> <tspan x="80" y="70">Sam</tspan></text>',
        ).xml;
        const boxes = xml.split('<p:sp>').slice(1);
        expect(boxes.length).toBe(3);
        const left = (b: string): number => Number(attr(b, 'x')[0]);
        expect(left(boxes[0])).toBe(10 * PX);
        expect(left(boxes[1])).toBe(60 * PX);
        expect(left(boxes[2])).toBe(80 * PX);
        // Baselines: y = 50, 50 (inherited), 70.
        const top = (b: string): number => Number(attr(b, 'y')[0]);
        expect(top(boxes[1])).toBe(top(boxes[0]));
        expect(top(boxes[2])).toBe(top(boxes[0]) + 20 * PX);
        expect(boxes[1]).toContain('b="1"');
        expect(boxes[1]).toContain('<a:t>3</a:t>');
        expect(boxes.map((b) => /<a:t>([^<]*)<\/a:t>/.exec(b)?.[1])).toEqual(['Owner', '3', 'Sam']);
    });

    it('makes no box for the text before an absolute tspan when that text is blank', () => {
        const xml = run(
            '<text x="10" y="50" font-size="10" fill="#000">  <tspan x="60">3</tspan></text>',
        ).xml;
        expect((xml.match(/<p:sp>/g) ?? []).length).toBe(1);
    });

    it('sizes a footnote superscript at the size it is written', () => {
        // The shifted run is written at 1.6x; measuring it at 10 px let Slides wrap it.
        const xml = run(
            '<text x="0" y="9" font-size="10" fill="#000">Go<tspan dy="-5">1</tspan></text>',
        ).xml;
        const w = ((1593 + 1139) / 2048) * 10 + (1139 / 2048) * 10 * 1.6;
        expect(Number(attr(xml, 'cx')[0]) / PX).toBeGreaterThanOrEqual(w * 1.05 - 0.001);
    });

    it('sizes text clamped up to 1 pt at the clamped size', () => {
        const xml = run('<text x="0" y="9" font-size="1" fill="#000">Hello</text>', {
            emuPerPx: PX * 0.05,
        }).xml;
        // 1 pt is 12700 EMU; the box is in slide EMU, so compare there.
        expect(Number(attr(xml, 'cx')[0])).toBeGreaterThanOrEqual(
            Math.floor((4667 / 2048) * 12700 * 1.05),
        );
    });

    it('sizes a mixed-size paragraph by the sum of its runs', () => {
        const xml = t('', 'abcd<tspan font-size="20">efgh</tspan>');
        // abcd at 10 px (4441 / 2048 em) and efgh at 20 px (3986 / 2048 em), plus 5 % slack.
        const w = ((4441 / 2048) * 10 + (3986 / 2048) * 20) * 1.05;
        expect(Number(attr(xml, 'cx')[0])).toBe(Math.round((100 + w) * PX) - 100 * PX);
    });
});

describe('links', () => {
    const rels = (): { calls: string[]; linkRel: (url: string) => string } => {
        const urls: string[] = [];
        return {
            calls: urls,
            linkRel: (url) => {
                if (!urls.includes(url)) urls.push(url);
                return `rId${urls.indexOf(url) + 2}`;
            },
        };
    };
    const box = '<rect x="0" y="0" width="9" height="9" fill="#000"/>';
    const link = '<a:hlinkClick r:id="rId2"/>';

    it('puts a:hlinkClick on the cNvPr of every shape inside an a', () => {
        const { linkRel } = rels();
        const xml = run(
            `<a href="https://example.com/x">${box}<path d="M0 0 H9" stroke="#000" fill="none"/><text x="0" y="9" font-size="9" fill="#000">go</text></a>${box}`,
            { linkRel },
        ).xml;
        expect(xml.match(/<a:hlinkClick r:id="rId2"\/>/g)?.length).toBe(3);
        // The shape after the link is not linked.
        expect(xml.slice(xml.lastIndexOf('<p:sp>'))).not.toContain('hlinkClick');
    });

    it('writes the link inside p:cNvPr, ahead of nothing else', () => {
        const { linkRel } = rels();
        const xml = run(`<a href="https://example.com/x">${box}</a>`, { linkRel }).xml;
        expect(xml).toContain(`<p:cNvPr id="2" name="rect 2">${link}</p:cNvPr><p:cNvSpPr/>`);
    });

    it('links a connector and a group, and the shapes inside the group', () => {
        const { linkRel } = rels();
        const xml = run(
            '<g data-id="g"><a href="https://example.com/x"><line x1="0" y1="0" x2="9" y2="0" stroke="#000"/></a></g>' +
                '<a href="https://example.com/x"><g data-id="h">' +
                box +
                '</g></a>',
            { linkRel },
        ).xml;
        expect(xml).toContain(`name="line 3">${link}`);
        // The group h is inside the a: the group and its child both link.
        expect(xml).toContain(`name="group:h">${link}`);
        expect(xml).toContain(`name="rect 5">${link}`);
        expect(xml).not.toContain(`name="group:g">${link}`);
    });

    it('hands out one id per distinct URL in first-occurrence order', () => {
        const { linkRel, calls } = rels();
        const xml = run(
            `<a href="https://b.example">${box}</a><a href="https://a.example">${box}</a><a href="https://b.example">${box}</a>`,
            { linkRel },
        ).xml;
        expect(calls).toEqual(['https://b.example', 'https://a.example']);
        expect(attr(xml, 'r:id')).toEqual(['rId2', 'rId3', 'rId2']);
    });

    it('asks for no relationship for an a with no shapes, or without href', () => {
        const { linkRel, calls } = rels();
        const xml = run(
            `<a href="https://empty.example"><rect x="0" y="0" width="0" height="9" fill="#000"/></a><a>${box}</a>`,
            { linkRel },
        ).xml;
        expect(calls).toEqual([]);
        expect(xml).not.toContain('hlinkClick');
    });

    it('writes no link when the caller gives no linkRel', () => {
        const xml = run(`<a href="https://example.com/x">${box}</a>`).xml;
        expect(xml).not.toContain('hlinkClick');
    });
});

describe('alt text', () => {
    const box = '<rect x="0" y="0" width="9" height="9" fill="#000"/>';

    it('puts a g[data-id] title on the group, not on its shapes', () => {
        const xml = run(
            `<g data-id="w1" data-layer="wave"><title>Foundations · Jan 5 – Feb 9</title>${box}</g>`,
        ).xml;
        expect(xml).toContain(
            '<p:cNvPr id="2" name="wave:w1" descr="Foundations · Jan 5 – Feb 9"/>',
        );
        expect(xml).toContain('<p:cNvPr id="3" name="rect 3"/>');
    });

    it('puts the title of a g without data-id on each shape it yields', () => {
        const xml = run(
            `<g data-layer="inline-date-pin"><title>Ship Mar 4</title>${box}<line x1="0" y1="0" x2="9" y2="0" stroke="#000"/></g>${box}`,
        ).xml;
        expect(attr(xml, 'descr')).toEqual(['Ship Mar 4', 'Ship Mar 4']);
        expect(xml).toContain('<p:cNvPr id="4" name="rect 4"/>');
    });

    it('escapes quotes, ampersands and angle brackets, and collapses whitespace', () => {
        const xml = run(
            `<g data-id="x"><title>  A &amp; B "q"\n &lt;c&gt;  </title>${box}</g>`,
        ).xml;
        expect(xml).toContain('descr="A &amp; B &quot;q&quot; &lt;c&gt;"');
    });

    it('skips an empty title', () => {
        expect(run(`<g data-id="x"><title>  </title>${box}</g>`).xml).not.toContain('descr');
    });

    it('lets a titled g without data-id title a group inside it that has no title', () => {
        const xml = run(`<g><title>Outer</title><g data-id="in">${box}</g></g>`).xml;
        expect(attr(xml, 'descr')).toEqual(['Outer']);
        expect(xml).toContain('name="group:in" descr="Outer"');
    });
});

describe('groups, naming and ids', () => {
    it('makes g[data-id] a group named <layer>:<id> with ids in document order', () => {
        const r = run(
            '<g data-layer="swimlane"><g data-id="backend"><rect x="0" y="0" width="9" height="9" fill="#000"/>' +
                '<g data-id="api" data-layer="item"><text x="1" y="9" font-size="10" fill="#000">T</text></g></g></g>',
        );
        expect(attr(r.xml, 'name')).toEqual(['swimlane:backend', 'rect 3', 'item:api', 'text 5']);
        expect(attr(r.xml, 'id')).toEqual(['2', '3', '4', '5']);
        expect(r.nextId).toBe(6);
        expect(r.groupCount).toBe(2);
    });

    it('starts ids at firstId', () => {
        const r = run('<rect x="0" y="0" width="9" height="9" fill="#000"/>', { firstId: 40 });
        expect(attr(r.xml, 'id')).toEqual(['40']);
        expect(r.nextId).toBe(41);
    });

    it('names a group with no layer group:<id> and escapes the name', () => {
        const r = run(
            '<g data-id="a&quot;b&amp;c"><rect x="0" y="0" width="9" height="9" fill="#000"/></g>',
        );
        expect(r.xml).toContain('name="group:a&quot;b&amp;c"');
    });

    it('sets the group xfrm to the union of its children with chOff and chExt equal', () => {
        const r = run(
            '<g data-id="u"><rect x="10" y="10" width="10" height="10" fill="#000"/><rect x="40" y="30" width="10" height="20" fill="#000"/></g>',
        );
        const grp = r.xml.slice(0, r.xml.indexOf('<p:sp>'));
        expect(grp).toContain(
            `<a:off x="${10 * PX}" y="${10 * PX}"/><a:ext cx="${40 * PX}" cy="${40 * PX}"/>`,
        );
        expect(grp).toContain(
            `<a:chOff x="${10 * PX}" y="${10 * PX}"/><a:chExt cx="${40 * PX}" cy="${40 * PX}"/>`,
        );
    });

    it('flattens a g without data-id and an a, keeping z-order', () => {
        const r = run(
            '<rect x="0" y="0" width="9" height="9" fill="#111"/><g data-layer="x"><a href="u"><rect x="0" y="0" width="9" height="9" fill="#222"/></a></g><rect x="0" y="0" width="9" height="9" fill="#333"/>',
        );
        expect(r.xml).not.toContain('grpSp');
        expect([...r.xml.matchAll(/srgbClr val="(\w+)"/g)].map((m) => m[1])).toEqual([
            '111111',
            '222222',
            '333333',
        ]);
    });

    it('does not emit a group whose children all drop out', () => {
        const r = run(
            '<g data-id="empty"><rect x="0" y="0" width="9" height="9" fill="none"/></g>',
        );
        expect(r.xml).toBe('');
        expect(r.groupCount).toBe(0);
    });
});

describe('transforms', () => {
    it('bakes translate and scale into coordinates, font size and stroke width', () => {
        const r = run(
            '<g transform="translate(100 50) scale(0.5)"><rect x="10" y="20" width="40" height="20" fill="#000" stroke="#fff" stroke-width="4"/>' +
                '<text x="10" y="20" font-size="20" fill="#000">T</text></g>',
        );
        expect(r.xml).toContain(
            `<a:off x="${105 * PX}" y="${60 * PX}"/><a:ext cx="${20 * PX}" cy="${10 * PX}"/>`,
        );
        expect(r.xml).toContain(`<a:ln w="${2 * PX}">`);
        expect(r.xml).toContain('sz="750"'); // 20 px * 0.5 = 10 px = 7.5 pt
    });

    it('composes nested transforms and accepts comma separators and a one-argument translate', () => {
        const r = run(
            '<g transform="translate(10,20)"><g transform="scale(2)"><rect x="1" y="1" width="2" height="2" fill="#000"/></g></g>',
        );
        expect(r.xml).toContain(
            `<a:off x="${12 * PX}" y="${22 * PX}"/><a:ext cx="${4 * PX}" cy="${4 * PX}"/>`,
        );
        expect(
            run(
                '<g transform="translate(10)"><rect x="0" y="0" width="1" height="1" fill="#000"/></g>',
            ).xml,
        ).toContain(`<a:off x="${10 * PX}" y="0"/>`);
    });

    it('drops an element with rotate, skew or matrix and its subtree, one notice per function', () => {
        const r = run(
            '<g transform="rotate(45)"><rect x="0" y="0" width="9" height="9" fill="#000"/></g>' +
                '<rect transform="rotate(10)" x="0" y="0" width="9" height="9" fill="#000"/>' +
                '<g transform="skewX(5)"><rect x="0" y="0" width="9" height="9" fill="#000"/></g>' +
                '<g transform="matrix(1 0 0 1 0 0)"><rect x="0" y="0" width="9" height="9" fill="#000"/></g>',
        );
        expect(r.xml).toBe('');
        expect(r.notices).toEqual([
            'pptx: dropped 2 elements with transform rotate()',
            'pptx: dropped 1 element with transform skewX()',
            'pptx: dropped 1 element with transform matrix()',
        ]);
    });
});

describe('elements outside the map', () => {
    it('drops an unknown element with its subtree and one notice per element name', () => {
        const r = run(
            '<foo><rect x="0" y="0" width="9" height="9" fill="#000"/></foo><foo/><use href="#x"/><symbol id="s"/><rect x="0" y="0" width="9" height="9" fill="#000"/>',
        );
        expect(attr(r.xml, 'name')).toEqual(['rect 2']);
        expect(r.notices).toEqual([
            'pptx: dropped 2 <foo> elements: no PowerPoint equivalent',
            'pptx: dropped 1 <use> element: no PowerPoint equivalent',
            'pptx: dropped 1 <symbol> element: no PowerPoint equivalent',
        ]);
    });

    it('skips defs, titles and paint servers silently and never draws defs', () => {
        const r = run(
            '<defs><rect x="0" y="0" width="9" height="9" fill="#000"/><filter id="f"><feGaussianBlur/></filter><marker id="m"><path d="M0 0 L5 5"/></marker></defs>' +
                '<title>t</title><desc>d</desc><pattern id="p"><line x1="0" y1="0" x2="4" y2="4" stroke="#000"/></pattern>' +
                '<linearGradient id="g"><stop offset="0"/></linearGradient><radialGradient id="r"><stop offset="0"/></radialGradient>',
        );
        expect(r.xml).toBe('');
        expect(r.notices).toEqual([]);
    });

    it('ignores a filter or marker-end that names nothing, without a notice', () => {
        const r = run(
            '<path d="M0 0 H9" fill="none" stroke="#000" filter="url(#f)" marker-end="url(#m)"/>',
        );
        expect(r.xml).toContain('name="path 2"');
        expect(r.xml).not.toContain('effectLst');
        expect(r.xml).not.toContain('tailEnd');
        expect(r.notices).toEqual([]);
    });
});

describe('paint', () => {
    it('draws a url() paint as none without a notice', () => {
        const r = run('<rect x="0" y="0" width="9" height="9" fill="url(#hatch)"/>');
        expect(r.xml).toBe('');
        expect(r.notices).toEqual([]);
    });

    it('draws any other unsupported value as none, one notice per distinct value', () => {
        const r = run(
            '<rect x="0" y="0" width="9" height="9" fill="rgb(1,2,3)" stroke="#000"/><rect x="0" y="0" width="9" height="9" fill="rgb(1,2,3)" stroke="#000"/>' +
                '<rect x="0" y="0" width="9" height="9" fill="red" stroke="#000"/>',
        );
        expect(r.notices).toEqual([
            'pptx: unsupported paint "rgb(1,2,3)" drawn as none',
            'pptx: unsupported paint "red" drawn as none',
        ]);
        expect(r.xml).toContain('<a:noFill/>');
    });

    it('uppercases hex colors and expands #rgb', () => {
        expect(run('<rect x="0" y="0" width="9" height="9" fill="#a1b2c3"/>').xml).toContain(
            'val="A1B2C3"',
        );
        expect(run('<rect x="0" y="0" width="9" height="9" fill="#f0a"/>').xml).toContain(
            'val="FF00AA"',
        );
    });

    it('folds the alpha of #rrggbbaa and #rgba into the fill, stroke and text, with no notice', () => {
        // 0x80 / 255 of 100000 is 50196; 0x88 / 255 of 100000 is 53333.
        const fill = run('<rect x="0" y="0" width="9" height="9" fill="#2563eb80"/>');
        expect(fill.xml).toContain(
            '<a:solidFill><a:srgbClr val="2563EB"><a:alpha val="50196"/></a:srgbClr></a:solidFill>',
        );
        expect(fill.notices).toEqual([]);

        const short = run('<rect x="0" y="0" width="9" height="9" fill="#0008"/>');
        expect(short.xml).toContain(
            '<a:solidFill><a:srgbClr val="000000"><a:alpha val="53333"/></a:srgbClr></a:solidFill>',
        );
        expect(short.notices).toEqual([]);

        const stroke = run(
            '<rect x="0" y="0" width="9" height="9" fill="none" stroke="#2563eb80"/>',
        );
        expect(stroke.xml).toContain(
            '<a:ln w="9525"><a:solidFill><a:srgbClr val="2563EB"><a:alpha val="50196"/></a:srgbClr></a:solidFill>',
        );
        expect(stroke.notices).toEqual([]);

        const text = run('<text x="0" y="9" font-size="9" fill="#0008">a</text>');
        expect(text.xml).toContain(
            '<a:solidFill><a:srgbClr val="000000"><a:alpha val="53333"/></a:srgbClr></a:solidFill>',
        );
        expect(text.notices).toEqual([]);
    });

    it('multiplies a hex alpha with fill-opacity and opacity', () => {
        const xml = run(
            '<rect x="0" y="0" width="9" height="9" fill="#00000080" fill-opacity="0.5" opacity="0.5"/>',
        ).xml;
        // 0.50196 x 0.5 x 0.5 = 0.12549
        expect(xml).toContain('<a:alpha val="12549"/>');
    });

    it('reads the alpha of every digit pair, keeps #rrggbbff solid and still rejects other hex lengths', () => {
        const faint = run('<rect x="0" y="0" width="9" height="9" fill="#11223344"/>');
        expect(faint.xml).toContain('<a:srgbClr val="112233"><a:alpha val="26667"/></a:srgbClr>');
        const opaqueFf = run('<rect x="0" y="0" width="9" height="9" fill="#112233ff"/>');
        expect(opaqueFf.xml).toContain('<a:solidFill><a:srgbClr val="112233"/></a:solidFill>');
        const bad = run('<rect x="0" y="0" width="9" height="9" fill="#12345" stroke="#000"/>');
        expect(bad.notices).toEqual(['pptx: unsupported paint "#12345" drawn as none']);
    });
});

describe('shadows', () => {
    // What the renderer draws: the shadow's copies in a group, then the shape
    // naming its shadow in `data-shadow`.
    const copies = '<g data-layer="shadow"><path d="M0 0 H9 V9 Z" fill-opacity="0.06"/></g>';

    it("turns the shape's subtle shadow into an outer shadow after the line", () => {
        const xml = run(
            `${copies}<rect x="0" y="0" width="9" height="9" fill="#000" stroke="#111" data-shadow="subtle"/>`,
        ).xml;
        // blur = 2 sigma = 3 px, dist = 1 px, dir = 90 degrees, alpha = opacity
        expect(xml).toContain(
            `</a:ln><a:effectLst><a:outerShdw blurRad="${3 * PX}" dist="${PX}" dir="5400000" rotWithShape="0">` +
                '<a:srgbClr val="000000"><a:alpha val="20000"/></a:srgbClr></a:outerShdw></a:effectLst></p:spPr>',
        );
    });

    it('turns a hard shadow into a sharp one down and to the right, scaled with the slide', () => {
        const xml = run(
            `${copies}<rect x="0" y="0" width="9" height="9" fill="#000" data-shadow="hard"/>`,
            { emuPerPx: PX * 2 },
        ).xml;
        const d = Math.round(Math.hypot(2, 2) * PX * 2);
        expect(xml).toContain(`blurRad="0" dist="${d}" dir="${45 * 60000}"`);
        expect(xml).toContain('<a:alpha val="45000"/>');
    });

    it('draws the shadow copies as no shapes of their own', () => {
        const withShadow = run(
            `${copies}<rect x="0" y="0" width="9" height="9" fill="#000" data-shadow="subtle"/>`,
        );
        expect(attr(withShadow.xml, 'name')).toEqual(['rect 2']);
        expect(withShadow.notices).toEqual([]);
    });

    it('puts the shadow on paths and lines too, and on none of the text', () => {
        const xml = run(
            `${copies}<path d="M0 0 H9 V9 Z" fill="#000" data-shadow="subtle"/><line x1="0" y1="0" x2="9" y2="0" stroke="#000" data-shadow="subtle"/>` +
                '<text x="0" y="9" font-size="9" fill="#000" data-shadow="subtle">a</text>',
        ).xml;
        expect((xml.match(/<a:effectLst>/g) ?? []).length).toBe(2);
    });

    it('draws no shadow for a shape that names none, or one it does not know', () => {
        const xml = run(
            '<rect x="0" y="0" width="9" height="9" fill="#000"/><rect x="0" y="0" width="9" height="9" fill="#000" data-shadow="constructor"/>',
        ).xml;
        expect(xml).not.toContain('effectLst');
    });

    it("keeps its table in step with the renderer's SHADOW_PARAMS", () => {
        expect(SHADOWS).toEqual(SHADOW_PARAMS);
    });
});

describe('dashes', () => {
    const dash = (value: string, width = 1, el = 'line'): string =>
        run(
            el === 'line'
                ? `<line x1="0" y1="0" x2="9" y2="0" stroke="#000" stroke-width="${width}" stroke-dasharray="${value}"/>`
                : `<rect x="0" y="0" width="9" height="9" fill="none" stroke="#000" stroke-width="${width}" stroke-dasharray="${value}"/>`,
        ).xml;

    it('uses a preset when dash and gap over the stroke width match one', () => {
        expect(dash('1 1')).toContain('<a:prstDash val="sysDot"/>');
        expect(dash('3 1')).toContain('<a:prstDash val="sysDash"/>');
        expect(dash('1 3')).toContain('<a:prstDash val="dot"/>');
        expect(dash('4 3')).toContain('<a:prstDash val="dash"/>');
        expect(dash('16 6', 2)).toContain('<a:prstDash val="lgDash"/>');
        expect(dash('2,2', 2, 'rect')).toContain('<a:prstDash val="sysDot"/>');
    });

    it('writes a custom dash in 1/1000 of a percent of the stroke width otherwise', () => {
        expect(dash('3 3', 1.1)).toContain(
            '<a:custDash><a:ds d="272727" sp="272727"/></a:custDash>',
        );
        expect(dash('6 4', 2)).toContain('<a:custDash><a:ds d="300000" sp="200000"/></a:custDash>');
    });

    it('repeats an odd list, and ignores none, zero and malformed lists', () => {
        expect(dash('5')).toContain('<a:custDash><a:ds d="500000" sp="500000"/></a:custDash>');
        expect(dash('2 1 3')).toContain(
            '<a:custDash><a:ds d="200000" sp="100000"/><a:ds d="300000" sp="200000"/><a:ds d="100000" sp="300000"/></a:custDash>',
        );
        for (const bad of ['none', '0 0', 'a b', '-1 2']) expect(dash(bad)).not.toMatch(/Dash/);
    });
});

describe('line ends and joins', () => {
    const DEFS =
        '<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" fill="#000"/></marker></defs>';

    it('turns marker-end into a large triangle tail end', () => {
        const xml = run(
            `${DEFS}<path d="M0 0 H9" fill="none" stroke="#000" marker-end="url(#arrow)"/>`,
        ).xml;
        expect(xml).toContain('<a:tailEnd type="triangle" w="lg" len="lg"/></a:ln>');
        expect(xml).not.toContain('headEnd');
        // The marker's own path is in defs and is not drawn.
        expect((xml.match(/<p:sp>/g) ?? []).length).toBe(1);
    });

    it('keeps a:ln children in schema order: fill, dash, join, tail end', () => {
        const xml = run(
            `${DEFS}<path d="M0 0 H9" fill="none" stroke="#000" stroke-dasharray="3 1" stroke-linecap="round" stroke-linejoin="round" marker-end="url(#arrow)"/>`,
        ).xml;
        expect(xml).toMatch(
            /<a:ln w="\d+" cap="rnd"><a:solidFill>.*<\/a:solidFill><a:prstDash val="sysDash"\/><a:round\/><a:tailEnd /,
        );
    });

    it('writes cap and join only when round', () => {
        const xml = run(
            '<path d="M0 0 H9" fill="none" stroke="#000" stroke-linecap="butt" stroke-linejoin="miter"/>',
        ).xml;
        expect(xml).not.toContain('cap=');
        expect(xml).not.toContain('a:round');
    });

    it('inherits cap, join and dashes from a parent g', () => {
        const xml = run(
            '<g stroke-linecap="round" stroke-dasharray="1 1"><line x1="0" y1="0" x2="9" y2="0" stroke="#000"/></g>',
        ).xml;
        expect(xml).toContain('cap="rnd"');
        expect(xml).toContain('sysDot');
    });
});

describe('hatching', () => {
    const PATTERN =
        '<defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="3" y1="0" x2="3" y2="6" stroke="#0f172a" stroke-width="2" opacity="0.13"/></pattern></defs>';

    it('draws a pattern fill as wdUpDiag with the line color and opacity as foreground', () => {
        const r = run(`${PATTERN}<path d="M0 0 H9 V9 Z" fill="url(#hatch)"/>`);
        expect(r.xml).toContain(
            '<a:pattFill prst="wdUpDiag"><a:fgClr><a:srgbClr val="0F172A"><a:alpha val="13000"/></a:srgbClr></a:fgClr>' +
                '<a:bgClr><a:srgbClr val="FFFFFF"><a:alpha val="0"/></a:srgbClr></a:bgClr></a:pattFill>',
        );
        expect(r.xml).toContain('<a:ln><a:noFill/></a:ln>');
        expect(r.notices).toEqual([]);
    });

    it('multiplies fill-opacity and opacity into the foreground alpha', () => {
        const xml = run(
            `${PATTERN}<rect x="0" y="0" width="9" height="9" fill="url(#hatch)" fill-opacity="0.5" opacity="0.5"/>`,
        ).xml;
        expect(xml).toContain('<a:alpha val="3250"/>');
    });

    it('draws a url() that names no pattern as none', () => {
        expect(
            run(`${PATTERN}<rect x="0" y="0" width="9" height="9" fill="url(#nope)"/>`).xml,
        ).toBe('');
    });
});

describe('opacity', () => {
    it('multiplies into fill and stroke alpha', () => {
        const xml = run(
            '<rect x="0" y="0" width="9" height="9" fill="#000" fill-opacity="0.5" stroke="#fff" stroke-opacity="0.5" opacity="0.5"/>',
        ).xml;
        expect(xml).toContain('<a:srgbClr val="000000"><a:alpha val="25000"/></a:srgbClr>');
        expect(xml).toContain('<a:srgbClr val="FFFFFF"><a:alpha val="25000"/></a:srgbClr>');
    });

    it('applies the opacity of a parent g, and to text runs', () => {
        const xml = run(
            '<g opacity="0.55"><rect x="0" y="0" width="9" height="9" fill="#10b981"/><text x="0" y="9" font-size="9" fill="#000">a</text></g>',
        ).xml;
        expect((xml.match(/<a:alpha val="55000"\/>/g) ?? []).length).toBe(2);
    });
});

describe('mapping to the slide', () => {
    it('applies the EMU scale and offset to every coordinate', () => {
        const r = run('<rect x="10" y="20" width="100" height="50" fill="#000"/>', {
            emuPerPx: 5000,
            offsetX: 1000,
            offsetY: 2000,
        });
        expect(r.xml).toContain('<a:off x="51000" y="102000"/><a:ext cx="500000" cy="250000"/>');
    });

    it('maps the viewBox to the width and height', () => {
        const r = run('<rect x="0" y="0" width="100" height="50" fill="#000"/>');
        expect(r.xml).toContain(`<a:ext cx="${100 * PX}" cy="${50 * PX}"/>`);
        const scaled = translateSvg(
            '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200" viewBox="0 0 200 100"><rect x="0" y="0" width="100" height="50" fill="#000"/></svg>',
            { emuPerPx: PX, offsetX: 0, offsetY: 0 },
        );
        expect(scaled.shapesXml).toContain(`<a:ext cx="${200 * PX}" cy="${100 * PX}"/>`);
    });

    it('throws on input that is not an svg', () => {
        expect(() => translateSvg('<html/>', { emuPerPx: PX, offsetX: 0, offsetY: 0 })).toThrow(
            /no <svg> root/,
        );
    });
});

// 1 x 1 PNG; the translator never decodes an image, it only carries its bytes.
const PNG_B64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

describe('nested svg: icons', () => {
    const icon = (
        extra = '',
        inner = '<path d="M0 0 L24 24" fill="none" stroke="currentColor" stroke-width="2"/>',
    ) =>
        `<g data-layer="wave-labels"><svg x="10" y="20" width="12" height="12" viewBox="0 0 24 24" style="color:#3b0764"${extra}>${inner}</svg></g>`;

    it('is a group named <layer>:icon whose children go through the viewBox transform', () => {
        const r = run(icon());
        expect(attr(r.xml, 'name')).toEqual(['wave-labels:icon', 'path 3']);
        expect(r.groupCount).toBe(1);
        // (0,0)..(24,24) in a 12 px viewport at (10,20): scale 0.5.
        expect(r.xml).toContain('<a:off x="95250" y="190500"/><a:ext cx="114300" cy="114300"/>');
        // Stroke 2 px becomes 1 px; currentColor is the style's color.
        expect(r.xml).toContain('<a:ln w="9525"><a:solidFill><a:srgbClr val="3B0764"/>');
        expect(r.notices).toEqual([]);
    });

    it('has no alt text of its own and falls back to group:icon without a layer', () => {
        const r = run(
            '<svg x="0" y="0" width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><rect x="0" y="0" width="24" height="24" fill="#000"/></svg>',
        );
        expect(attr(r.xml, 'name')[0]).toBe('group:icon');
        expect(r.xml).not.toContain('descr=');
    });

    it('letterboxes with xMidYMid meet by default and honours slice and none', () => {
        const rect = (par: string): string => {
            const xml = run(
                `<svg x="0" y="0" width="40" height="20" viewBox="0 0 10 10"${par}><rect x="0" y="0" width="10" height="10" fill="#000"/></svg>`,
            ).xml;
            return /name="rect \d+".*?<a:off x="(-?\d+)" y="(-?\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"/
                .exec(xml)!
                .slice(1)
                .map((v) => Number(v) / PX)
                .join(' ');
        };
        expect(rect('')).toBe('10 0 20 20'); // meet, centered
        expect(rect(' preserveAspectRatio="xMinYMin meet"')).toBe('0 0 20 20');
        expect(rect(' preserveAspectRatio="xMaxYMax meet"')).toBe('20 0 20 20');
        expect(rect(' preserveAspectRatio="none"')).toBe('0 0 40 20');
        expect(rect(' preserveAspectRatio="xMidYMid slice"')).toBe('0 -10 40 40');
    });

    it('draws without a viewBox in the viewport coordinates, and fills the parent with no size', () => {
        const r = run(
            '<svg x="5" y="6" width="50" height="50"><rect x="1" y="2" width="10" height="10" fill="#000"/></svg>',
        );
        expect(r.xml).toContain('<a:off x="57150" y="76200"/>');
        const fill = run(
            '<svg viewBox="0 0 100 50"><rect x="0" y="0" width="100" height="50" fill="#000"/></svg>',
        );
        // Fills the 200 x 100 root viewport: scale 2.
        expect(fill.xml).toContain('<a:ext cx="1905000" cy="952500"/>');
    });

    it('flattens an svg inside an icon or logo into the same group', () => {
        const r = run(
            '<svg x="0" y="0" width="100" height="50" viewBox="0 0 100 50" data-layer="logo"><svg viewBox="0 0 200 100"><rect x="0" y="0" width="200" height="100" fill="#000"/></svg></svg>',
        );
        expect(attr(r.xml, 'name')).toEqual(['logo', 'rect 3']);
        expect(r.groupCount).toBe(1);
    });

    it('resolves currentColor from the nearest color, a color attribute or style', () => {
        const r = run(
            '<svg x="0" y="0" width="10" height="10" style="color:#111111"><g color="#222222"><rect x="0" y="0" width="1" height="1" fill="currentColor"/></g>' +
                '<rect x="0" y="0" width="1" height="1" fill="none" stroke="currentcolor"/>' +
                '<g style="color:#333333;stroke-width:3"><circle cx="1" cy="1" r="1" fill="currentColor"/></g></svg>',
        );
        const colors = [...r.xml.matchAll(/<a:srgbClr val="([0-9A-F]{6})"/g)].map((m) => m[1]);
        expect(colors).toEqual(['222222', '111111', '333333']);
    });

    it('runs the shapes in an icon through the same translator (rect, circle, polygon, line, round caps)', () => {
        const r = run(
            icon(
                '',
                '<rect x="2" y="2" width="20" height="20" rx="4" fill="none" stroke="currentColor" stroke-linecap="round"/>' +
                    '<circle cx="12" cy="12" r="3" fill="none" stroke="currentColor"/>' +
                    '<polygon points="0,0 24,0 12,24" fill="none" stroke="currentColor"/>' +
                    '<line x1="0" y1="0" x2="24" y2="0" stroke="currentColor"/>',
            ),
        );
        expect(names(r.xml)).toEqual([
            'wave-labels:icon',
            'rect 3',
            'circle 4',
            'polygon 5',
            'line 6',
        ]);
        expect(r.xml).toContain('prst="roundRect"');
        expect(r.xml).toContain(' cap="rnd"');
        expect(r.notices).toEqual([]);
    });

    it('carries a link onto the icon group and its shapes', () => {
        const r = run(`<a href="https://example.com/x">${icon()}</a>`, {
            linkRel: () => 'rId2',
        });
        expect(attr(r.xml, 'r:id')).toEqual(['rId2', 'rId2']);
    });
});

describe('nested svg: logo content', () => {
    const logo = (inner: string, attrs = 'viewBox="0 0 100 50"') =>
        `<svg data-layer="logo" x="0" y="0" width="100" height="50" ${attrs}>${inner}</svg>`;

    it('is a group named logo', () => {
        const r = run(logo('<rect x="0" y="0" width="100" height="50" fill="#1e3a8a" rx="12"/>'));
        expect(names(r.xml)).toEqual(['logo', 'rect 3']);
        expect(r.xml).toContain('prst="roundRect"');
    });

    it('draws an ellipse as a box and a polyline as an open path', () => {
        const r = run(
            logo(
                '<ellipse cx="50" cy="25" rx="20" ry="10" fill="#f59e0b"/><polyline points="0,0 10,10 20,0" fill="none" stroke="#000"/>',
            ),
        );
        expect(attr(r.xml, 'name')).toEqual(['logo', 'ellipse 3', 'polyline 4']);
        expect(r.xml).toContain(
            '<a:off x="285750" y="142875"/><a:ext cx="381000" cy="190500"/></a:xfrm><a:prstGeom prst="ellipse">',
        );
        const poly = r.xml.slice(r.xml.indexOf('name="polyline 4"'));
        expect(poly).toContain('<a:moveTo>');
        expect(poly).toContain('<a:lnTo>');
        expect(poly).not.toContain('<a:close/>');
    });

    it('maps a rotated rect and circle through the full affine as custom geometry', () => {
        const r = run(
            logo(
                '<rect x="0" y="0" width="10" height="10" fill="#000" transform="translate(50 25) rotate(90)"/>' +
                    '<circle cx="0" cy="0" r="5" fill="#000" transform="rotate(30) translate(40 0)"/>' +
                    '<rect x="0" y="0" width="10" height="10" rx="2" fill="#000" transform="skewX(45)"/>',
            ),
        );
        expect(r.notices).toEqual([]);
        expect(r.xml).not.toContain('prst="ellipse"');
        expect(r.xml).not.toContain('prst="rect"');
        expect(r.xml).not.toContain('prst="roundRect"');
        expect(r.xml.match(/<a:custGeom>/g)).toHaveLength(3);
        // rotate(90) about (50,25): the 10 x 10 square lands at x 40..50, y 25..35 (EMU at 1 px = 9525).
        const first = r.xml.slice(r.xml.indexOf('name="rect 3"'));
        expect(first).toContain(
            `<a:off x="${40 * PX}" y="${25 * PX}"/><a:ext cx="${10 * PX}" cy="${10 * PX}"/>`,
        );
        expect(first.slice(0, first.indexOf('</p:sp>'))).not.toContain('cubicBezTo');
        // The circle is four cubic arcs.
        const circle = r.xml.slice(r.xml.indexOf('name="circle 4"'));
        expect(circle.slice(0, circle.indexOf('</p:sp>')).match(/<a:cubicBezTo>/g)).toHaveLength(4);
    });

    it('applies matrix() and rotate() about a point', () => {
        const r = run(
            logo(
                '<line x1="0" y1="0" x2="10" y2="0" stroke="#000" transform="matrix(0 1 -1 0 30 0)"/>' +
                    '<line x1="0" y1="0" x2="10" y2="0" stroke="#000" transform="rotate(90 5 5)"/>',
            ),
        );
        expect(r.notices).toEqual([]);
        // matrix(0 1 -1 0 30 0) turns (10,0) into (30,10): a vertical line at x = 30.
        expect(r.xml).toContain(`<a:off x="${30 * PX}" y="0"/><a:ext cx="0" cy="${10 * PX}"/>`);
        // rotate(90 5 5): (0,0) to (10,0), (10,0) to (10,10): a vertical line at x = 10.
        expect(r.xml).toContain(`<a:off x="${10 * PX}" y="0"/><a:ext cx="0" cy="${10 * PX}"/>`);
    });

    it('still drops rotation outside nested svg content, with its notice', () => {
        const r = run(
            '<rect x="0" y="0" width="9" height="9" fill="#000" transform="rotate(10)"/>',
        );
        expect(r.xml).toBe('');
        expect(r.notices).toEqual(['pptx: dropped 1 element with transform rotate()']);
    });

    it('drops text under rotation or skew with one notice, and keeps unrotated text', () => {
        const r = run(
            logo(
                '<text x="1" y="9" font-size="8" fill="#fff" transform="rotate(10)">a</text>' +
                    '<text x="1" y="9" font-size="8" fill="#fff" transform="skewX(10)">b</text>' +
                    '<text x="1" y="9" font-size="8" fill="#fff" transform="scale(2)">c</text>',
            ),
        );
        expect(r.xml.match(/<a:t>/g)).toHaveLength(1);
        expect(r.xml).toContain('<a:t>c</a:t>');
        expect(r.notices).toEqual([
            'pptx: dropped 2 <text> elements under rotation or skew: no PowerPoint equivalent',
        ]);
    });

    it('fills and strokes a gradient as its first stop, following href for stops', () => {
        const r = run(
            logo(
                '<defs><linearGradient id="g"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff"/></linearGradient>' +
                    '<radialGradient id="h" href="#g"/><linearGradient id="s"><stop offset="0" style="stop-color:#00ff00"/></linearGradient></defs>' +
                    '<rect x="0" y="0" width="10" height="10" fill="url(#g)"/>' +
                    '<rect x="0" y="0" width="10" height="10" fill="url(#h)"/>' +
                    '<rect x="0" y="0" width="10" height="10" fill="none" stroke="url(#s)" stroke-width="2"/>',
            ),
        );
        const colors = [...r.xml.matchAll(/<a:srgbClr val="([0-9A-F]{6})"/g)].map((m) => m[1]);
        expect(colors).toEqual(['FF0000', 'FF0000', '00FF00']);
        expect(r.notices).toEqual([]);
    });

    it('drops clipPath, mask, use, symbol and other filters with a notice', () => {
        const r = run(
            logo(
                '<defs><clipPath id="c"><rect width="5" height="5"/></clipPath><mask id="m"><rect width="5" height="5" fill="#fff"/></mask>' +
                    '<filter id="f"><feColorMatrix type="saturate" values="0"/></filter><symbol id="y"><rect width="1" height="1"/></symbol></defs>' +
                    '<rect x="0" y="0" width="10" height="10" fill="#000" clip-path="url(#c)"/>' +
                    '<rect x="0" y="0" width="10" height="10" fill="#000" mask="url(#m)"/>' +
                    '<rect x="0" y="0" width="10" height="10" fill="#000" filter="url(#f)"/>' +
                    '<use href="#y"/><clipPath id="d"/>',
            ),
        );
        expect(attr(r.xml, 'name')).toEqual(['logo', 'rect 3', 'rect 4', 'rect 5']);
        expect(r.xml).not.toContain('effectLst');
        expect(r.notices).toEqual([
            'pptx: ignored 1 clipPath reference: no PowerPoint equivalent',
            'pptx: ignored 1 mask reference: no PowerPoint equivalent',
            'pptx: dropped 1 filter: no PowerPoint equivalent',
            'pptx: dropped 1 <use> element: no PowerPoint equivalent',
            'pptx: dropped 1 <clipPath> element: no PowerPoint equivalent',
        ]);
    });

    it("drops a logo's blur-and-offset filter: only the renderer's own shadow has a form", () => {
        const r = run(
            '<defs><filter id="s"><feGaussianBlur stdDeviation="2"/><feOffset dx="0" dy="1"/><feComponentTransfer><feFuncA type="linear" slope="0.3"/></feComponentTransfer></filter></defs>' +
                '<rect x="0" y="0" width="9" height="9" fill="#000" filter="url(#s)"/>',
        );
        expect(r.xml).not.toContain('<a:outerShdw');
        expect(r.notices).toEqual(['pptx: dropped 1 filter: no PowerPoint equivalent']);
    });
});

describe('image', () => {
    const image = (href: string, extra = '') =>
        `<image data-layer="logo" x="10" y="20" width="40" height="30" href="${href}" preserveAspectRatio="xMidYMid meet"${extra}/>`;

    it('is a p:pic named logo with the bytes handed to imageRel', () => {
        const got: Array<{ bytes: Uint8Array; ext: string }> = [];
        const r = run(image(`data:image/png;base64,${PNG_B64}`), {
            imageRel: (bytes, ext) => {
                got.push({ bytes, ext });
                return 'rId7';
            },
        });
        expect(got).toHaveLength(1);
        expect(got[0].ext).toBe('png');
        expect([...got[0].bytes.slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
        expect(r.xml).toBe(
            '<p:pic><p:nvPicPr><p:cNvPr id="2" name="logo"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>' +
                '<p:blipFill><a:blip r:embed="rId7"></a:blip><a:stretch><a:fillRect/></a:stretch></p:blipFill>' +
                `<p:spPr><a:xfrm><a:off x="${10 * PX}" y="${20 * PX}"/><a:ext cx="${40 * PX}" cy="${30 * PX}"/></a:xfrm>` +
                '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>',
        );
        expect(r.notices).toEqual([]);
    });

    it('takes jpeg and jpg as jpeg and an unnamed image as image N', () => {
        const exts: string[] = [];
        const r = run(
            '<image x="0" y="0" width="5" height="5" href="data:image/jpeg;base64,/9j/4AAQ"/>' +
                '<image x="0" y="0" width="5" height="5" xlink:href="data:image/jpg;base64,/9j/4AAQ"/>',
            {
                imageRel: (_b, ext) => {
                    exts.push(ext);
                    return `rId${exts.length + 1}`;
                },
            },
        );
        expect(exts).toEqual(['jpeg', 'jpeg']);
        expect(attr(r.xml, 'name')).toEqual(['image 2', 'image 3']);
    });

    it('drops WebP with a notice, and anything that is not embedded PNG or JPEG data', () => {
        const calls: string[] = [];
        const r = run(
            image('data:image/webp;base64,UklGRg==') +
                image('data:image/webp;base64,UklGRg==') +
                image('https://example.com/a.png') +
                image('data:image/svg+xml;base64,PHN2Zy8+') +
                image('data:image/png;base64,'),
            {
                imageRel: () => {
                    calls.push('x');
                    return 'rId9';
                },
            },
        );
        expect(r.xml).toBe('');
        expect(calls).toEqual([]);
        expect(r.notices).toEqual([
            'pptx: dropped 2 WebP images: PowerPoint and Google Slides do not all read WebP; use PNG or JPEG',
            'pptx: dropped 3 images: only embedded PNG and JPEG data are drawn',
        ]);
    });

    it('drops an image when no relationship handler is given, and under rotation', () => {
        const none = run(image(`data:image/png;base64,${PNG_B64}`));
        expect(none.xml).toBe('');
        expect(none.notices).toHaveLength(1);
        const turned = run(
            `<svg data-layer="logo" width="100" height="50">${image(`data:image/png;base64,${PNG_B64}`, ' transform="rotate(10)"')}</svg>`,
            { imageRel: () => 'rId2' },
        );
        expect(turned.xml).toBe('');
        expect(turned.notices).toEqual([
            'pptx: dropped 1 image under rotation or skew: no PowerPoint equivalent',
        ]);
    });

    it('scales an image through the CTM and carries opacity as alphaModFix', () => {
        const r = run(
            `<g transform="scale(2)" opacity="0.5">${image(`data:image/png;base64,${PNG_B64}`)}</g>`,
            { imageRel: () => 'rId2' },
        );
        expect(r.xml).toContain(
            `<a:off x="${20 * PX}" y="${40 * PX}"/><a:ext cx="${80 * PX}" cy="${60 * PX}"/>`,
        );
        expect(r.xml).toContain('<a:blip r:embed="rId2"><a:alphaModFix amt="50000"/></a:blip>');
    });
});

describe('caption clip', () => {
    const w = (text: string, bold = false): number => fontTextWidth(text, 10, bold, false);
    /** A `caption-clip` group clipped to [x, x + width] around `inner`, with the clipPath as the renderer emits it. */
    const clipped = (x: number, width: number, inner: string, extra = ''): Run =>
        run(
            `<g data-layer="caption-clip" clip-path="url(#cc)" ${extra}><clipPath id="cc"><rect x="${x}" y="0" width="${width}" height="20"/></clipPath>${inner}</g>`,
        );
    const text = (content: string, attrs = ''): string =>
        `<text x="10" y="50" font-size="10" fill="#000" ${attrs}>${content}</text>`;
    const texts = (xml: string): string[] =>
        [...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]);
    const offX = (xml: string): number => Number(/<a:off x="(-?\d+)"/.exec(xml)?.[1]);

    it('leaves a clipped group that is not a caption clip alone, with the notice', () => {
        const r = run(
            `<g clip-path="url(#cc)"><clipPath id="cc"><rect x="0" y="0" width="12" height="20"/></clipPath>${text('ABCDEFGH')}</g>`,
        );
        expect(texts(r.xml)).toEqual(['ABCDEFGH']);
        expect(r.notices.join(' ')).toContain('clipPath');
    });

    it('drops the trailing characters past a right cut, with no ellipsis', () => {
        // The rect ends half a character into D.
        const r = clipped(0, 10 + w('ABC') + w('D') / 2, text('ABCDEF'));
        expect(texts(r.xml)).toEqual(['ABC']);
        expect(offX(r.xml)).toBe(10 * PX);
    });

    it('drops the leading characters before a left cut and moves the start to the first kept one', () => {
        // The cut is half a character into C.
        const cut = 10 + w('AB') + w('C') / 2;
        const r = clipped(cut, 100, text('ABCDEF'));
        expect(texts(r.xml)).toEqual(['DEF']);
        expect(offX(r.xml)).toBe(Math.round((10 + w('ABC')) * PX));
    });

    it('keeps a text that lies fully inside the clip unchanged', () => {
        const inside = clipped(0, 200, text('ABCDEF'));
        const plain = run(text('ABCDEF'));
        expect(texts(inside.xml)).toEqual(['ABCDEF']);
        expect(inside.xml.replace(/ id="\d+"/g, '')).toBe(plain.xml.replace(/ id="\d+"/g, ''));
        expect(inside.xml).toContain('algn="l"');
    });

    it('emits no shape for a text that lies fully outside the clip', () => {
        expect(clipped(150, 40, text('ABCDEF')).xml).toBe('');
        expect(clipped(0, 5, text('ABCDEF')).xml).toBe('');
        expect(clipped(0, 100, text('ABCDEF', 'x="120"').replace('x="10"', '')).xml).toBe('');
    });

    it('keeps the whole characters of a middle-anchored text and starts them at the first kept one', () => {
        const total = w('ABCDEF');
        const origin = 100 - total / 2;
        // Cut the first character and a half off.
        const r = clipped(
            origin + w('A') * 1.5,
            200,
            text('ABCDEF', 'x="100" text-anchor="middle"').replace('x="10" ', ''),
        );
        expect(texts(r.xml)).toEqual(['CDEF']);
        expect(offX(r.xml)).toBe(Math.round((origin + w('AB')) * PX));
        expect(r.xml).toContain('algn="l"');
    });

    it('measures a bold text with the bold advances', () => {
        const cut = 10 + w('ABC', true) + 0.1;
        const r = clipped(0, cut, text('ABCD', 'font-weight="700"'));
        expect(texts(r.xml)).toEqual(['ABC']);
    });

    it('applies the same rule to the concatenated runs of a tspan text', () => {
        const r = clipped(
            0,
            10 + w('Hi ') + w('ab') + 0.1,
            text('Hi <tspan fill="#f00">abcd</tspan>'),
        );
        expect(texts(r.xml)).toEqual(['Hi ', 'ab']);
    });

    it('measures through the CTM, so a scaled group clips at the drawn position', () => {
        // Scale 2: the rect covers x 0..(10 + w('ABC') + 1) user units, drawn twice as far out.
        const r = run(
            `<g transform="scale(2)"><g data-layer="caption-clip" clip-path="url(#cc)"><clipPath id="cc"><rect x="0" y="0" width="${10 + w('ABC') + 1}" height="20"/></clipPath>` +
                `<text x="10" y="20" font-size="10" fill="#000">ABCDEF</text></g></g>`,
        );
        expect(texts(r.xml)).toEqual(['ABC']);
    });

    const dot = (cx: number): string => `<circle cx="${cx}" cy="50" r="3" fill="#000"/>`;
    const icon = (x: number): string =>
        `<svg x="${x}" y="40" width="12" height="12" viewBox="0 0 12 12" style="color:#000"><path d="M0 0H12V12Z" fill="currentColor"/><circle cx="6" cy="6" r="2" fill="currentColor"/></svg>`;

    it('draws a non-text shape wholly inside the clip as usual', () => {
        const r = clipped(0, 100, dot(50) + icon(20));
        expect(names(r.xml)).toEqual(['circle 2', 'caption-clip:icon', 'path 4', 'circle 5']);
    });

    it('drops a dot and an icon past the clip edge, and keeps the text', () => {
        const r = clipped(0, 60, dot(100) + icon(80) + text('ABC'));
        expect(names(r.xml)).toEqual(['text 2']);
        expect(texts(r.xml)).toEqual(['ABC']);
        expect(r.notices).toEqual([]);
    });

    it('drops a shape the clip edge slices, an icon as a whole', () => {
        // The dot spans 47..53 and the icon 55..67; the clip ends at 50 and 60.
        expect(names(clipped(0, 50, dot(50)).xml)).toEqual([]);
        const r = clipped(0, 60, icon(55));
        expect(names(r.xml)).toEqual([]);
    });

    it('drops a shape that lies before a left cut too', () => {
        const r = clipped(60, 100, dot(50) + dot(70) + icon(10) + icon(70));
        // Only the dot at 70 and the icon at 70 are wholly right of the cut at 60.
        expect(names(r.xml)).toEqual(['circle 2', 'caption-clip:icon', 'path 4', 'circle 5']);
    });

    it('keeps a shape that touches the clip edge within the tolerance', () => {
        // Dot spans 47..53, the clip 47..53.
        expect(names(clipped(47, 6, dot(50)).xml)).toEqual(['circle 2']);
    });

    it('measures the clip through the CTM when dropping shapes', () => {
        const r = run(
            `<g transform="scale(2)"><g data-layer="caption-clip" clip-path="url(#cc)"><clipPath id="cc"><rect x="0" y="0" width="60" height="20"/></clipPath>` +
                `${dot(50)}${dot(100)}</g></g>`,
        );
        // Scale 2: the first dot spans 94..106 on a clip that ends at 120; the second sits at 200.
        expect(names(r.xml)).toEqual(['circle 2']);
    });

    it('hands a link no relationship for an icon the clip drops', () => {
        const calls: string[] = [];
        const linkRel = (url: string): string => {
            calls.push(url);
            return `rId${calls.length + 1}`;
        };
        const body = (inner: string): string =>
            `<a href="https://example.com/x"><g data-layer="caption-clip" clip-path="url(#cc)"><clipPath id="cc"><rect x="0" y="0" width="60" height="20"/></clipPath>${inner}</g></a>`;
        const dropped = run(body(icon(80)), { linkRel });
        expect(names(dropped.xml)).toEqual([]);
        expect(calls).toEqual([]);
        const kept = run(body(icon(20)), { linkRel });
        expect(names(kept.xml)).toEqual(['caption-clip:icon', 'path 3', 'circle 4']);
        expect(calls).toEqual(['https://example.com/x']);
    });

    it('does not clip shapes outside a caption clip', () => {
        expect(names(run(dot(100) + icon(80)).xml)).toEqual([
            'circle 2',
            'group:icon',
            'path 4',
            'circle 5',
        ]);
    });

    it('gives no clipPath notice for the handled form, and keeps it for another clip-path use', () => {
        const handled = clipped(0, 200, text('ABC'));
        expect(handled.notices).toEqual([]);
        const other = run(
            '<g clip-path="url(#nope)"><rect x="0" y="0" width="5" height="5" fill="#000"/></g>',
        );
        expect(other.notices).toEqual([
            'pptx: ignored 1 clipPath reference: no PowerPoint equivalent',
        ]);
        const notRect = run(
            '<g clip-path="url(#cc)"><clipPath id="cc"><circle cx="5" cy="5" r="5"/></clipPath><rect x="0" y="0" width="5" height="5" fill="#000"/></g>',
        );
        expect(notRect.notices).toContain(
            'pptx: ignored 1 clipPath reference: no PowerPoint equivalent',
        );
    });
});
