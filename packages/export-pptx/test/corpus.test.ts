// The translator over every `.nowline` file under examples/ and tests/ (89
// today, each of which renders standalone): the portable SVG is translated and
// checked against the SVG itself. Every visible element is one shape, no
// element gives a notice (icons and logos included), and the group count is
// the `data-id` count plus one per icon or logo `svg`.

import { describe, expect, it } from 'vitest';
import { parseSvg, type SvgElement } from '../src/svg-parse.js';
import { translateSvg } from '../src/translate.js';
import { nowlineFiles, renderFile } from './corpus.js';
import { assertWellFormed } from './xml.js';

const files = [...(await nowlineFiles('examples')), ...(await nowlineFiles('tests'))];

/** Elements that are never drawn (paint servers and filters live in `defs`): nothing inside them counts. */
const OPAQUE = new Set(['defs', 'title', 'desc']);

interface Counts {
    rect: number;
    line: number;
    circle: number;
    path: number;
    polygon: number;
    ellipse: number;
    polyline: number;
    text: number;
    /** Raster `image`s. */
    pic: number;
    dataIds: number;
    /** Top-level nested `svg`s: one icon or logo group each. */
    nestedSvg: number;
    /** Effects, each counted from the SVG attributes of the shapes that are drawn. */
    shadow: number;
    tail: number;
    hatch: number;
    dash: number;
    cap: number;
    join: number;
}

const SHAPES = new Set(['rect', 'line', 'circle', 'path', 'polygon', 'ellipse', 'polyline']);
const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
// The only `url()` fill the renderer draws outside logos is the wave hatch pattern.
const PATTERN = /^url\(#[^)]*wave-hatch[^)]*\)$/;

/**
 * What the SVG says should be drawn, counted independently of the translator
 * from each element's own attributes (the renderer sets every paint attribute
 * on the element itself, which the walk asserts).
 */
function expected(root: SvgElement): Counts {
    const counts: Counts = {
        rect: 0,
        line: 0,
        circle: 0,
        path: 0,
        polygon: 0,
        ellipse: 0,
        polyline: 0,
        text: 0,
        pic: 0,
        dataIds: 0,
        nestedSvg: 0,
        shadow: 0,
        tail: 0,
        hatch: 0,
        dash: 0,
        cap: 0,
        join: 0,
    };
    const fillVisible = (a: Record<string, string>): boolean =>
        a.fill === undefined
            ? true
            : HEX.test(a.fill) || PATTERN.test(a.fill) || a.fill === 'currentColor';
    const strokeVisible = (a: Record<string, string>): boolean =>
        a.stroke !== undefined &&
        (HEX.test(a.stroke) || a.stroke === 'currentColor') &&
        Number.parseFloat(a['stroke-width'] ?? '1') > 0;
    // A text is one box, plus one per `tspan` with an absolute x or y; a box
    // with only whitespace is no box.
    const textBoxes = (el: SvgElement): number => {
        const filled: boolean[] = [false];
        const walk = (node: SvgElement): void => {
            for (const child of node.children) {
                if (typeof child === 'string') {
                    if (child.trim() !== '') filled[filled.length - 1] = true;
                } else if (child.name === 'tspan') {
                    if (child.attrs.x !== undefined || child.attrs.y !== undefined)
                        filled.push(false);
                    walk(child);
                }
            }
        };
        walk(el);
        return filled.filter(Boolean).length;
    };
    const visit = (el: SvgElement, top: boolean, nested: boolean): void => {
        if (!top && OPAQUE.has(el.name)) return;
        const a = el.attrs;
        if (el.name === 'svg' && !top) {
            // The first svg inside the root is an icon or a logo group; deeper ones only scale.
            if (!nested) counts.nestedSvg++;
            for (const child of el.children)
                if (typeof child !== 'string') visit(child, false, true);
            return;
        }
        if (el.name === 'g' && a['data-layer'] === 'shadow') {
            return; // a shadow's copies: the shape after them carries the shadow
        }
        if (el.name === 'image') {
            counts.pic++;
        } else if (el.name === 'g' || el.name === 'a') {
            // Paint on a container would be inherited; the walk relies on there being none.
            expect(a.fill, 'fill on a container').toBeUndefined();
            expect(a.stroke, 'stroke on a container').toBeUndefined();
            if (a['data-id'] !== undefined) counts.dataIds++;
        } else if (SHAPES.has(el.name)) {
            const sized =
                el.name !== 'rect' ||
                (Number.parseFloat(a.width) > 0 && Number.parseFloat(a.height) > 0);
            const stroked = strokeVisible(a);
            const drawn = el.name === 'line' ? stroked : sized && (fillVisible(a) || stroked);
            if (drawn) {
                counts[el.name as 'rect']++;
                if (a['data-shadow'] !== undefined) counts.shadow++;
                if (a.fill !== undefined && PATTERN.test(a.fill)) counts.hatch++;
                if (stroked) {
                    if (a['marker-end']) counts.tail++;
                    if (a['stroke-dasharray'] && a['stroke-dasharray'] !== 'none') counts.dash++;
                    if (a['stroke-linecap'] === 'round') counts.cap++;
                    if (a['stroke-linejoin'] === 'round') counts.join++;
                }
            }
        } else if (el.name === 'text') {
            if (a.fill === undefined || HEX.test(a.fill)) counts.text += textBoxes(el);
            return; // tspans are part of the text
        }
        for (const child of el.children) if (typeof child !== 'string') visit(child, false, nested);
    };
    visit(root, true, false);
    return counts;
}

const n = (xml: string, re: RegExp): number => (xml.match(re) ?? []).length;

/** Every element called `name` below `root`, in document order. */
function collect(root: SvgElement, name: string): SvgElement[] {
    const out: SvgElement[] = [];
    const walk = (el: SvgElement): void => {
        if (el.name === name) out.push(el);
        for (const c of el.children) if (typeof c !== 'string') walk(c);
    };
    walk(root);
    return out;
}

const hasTitle = (g: SvgElement): boolean =>
    g.children.some(
        (c) =>
            typeof c !== 'string' &&
            c.name === 'title' &&
            c.children.some((t) => typeof t === 'string' && t.trim() !== ''),
    );

function actual(xml: string): Counts {
    const n = (re: RegExp): number => (xml.match(re) ?? []).length;
    return {
        rect: n(/name="(?:rect \d+|background)"/g),
        line: n(/name="line \d+"/g),
        circle: n(/name="circle \d+"/g),
        path: n(/name="path \d+"/g),
        polygon: n(/name="polygon \d+"/g),
        ellipse: n(/name="ellipse \d+"/g),
        polyline: n(/name="polyline \d+"/g),
        text: n(/name="text \d+"/g),
        pic: n(/<p:pic>/g),
        dataIds: n(/<p:grpSp>/g) - n(/name="(?:[a-z-]+:icon|group:icon|logo)"/g),
        nestedSvg: n(/name="(?:[a-z-]+:icon|group:icon|logo)"/g),
        shadow: n(/<a:outerShdw /g),
        tail: n(/<a:tailEnd /g),
        hatch: n(/<a:pattFill /g),
        dash: n(/<a:(?:prstDash|custDash)[ >]/g),
        cap: n(/ cap="rnd"/g),
        join: n(/<a:round\/>/g),
    };
}

describe('corpus', () => {
    it('covers every example and test file', () => {
        expect(files.length).toBe(99);
    });

    // A theme sample on top of the light render of every file: the dark
    // background must reach the slide.
    const cases: Array<[string, 'light' | 'dark' | 'grayscale']> = [
        ...files.map((f): [string, 'light'] => [f, 'light']),
        ['examples/platform-2026.nowline', 'dark'],
        ['examples/platform-2026.nowline', 'grayscale'],
    ];

    for (const [file, theme] of cases) {
        it(`${file} (${theme}) translates one shape per visible element`, async () => {
            const svg = await renderFile(file, theme);
            const notices: string[] = [];
            const urls: string[] = [];
            const r = translateSvg(svg, {
                emuPerPx: 9525,
                offsetX: 0,
                offsetY: 0,
                linkRel: (url) => {
                    if (!urls.includes(url)) urls.push(url);
                    return `rId${urls.indexOf(url) + 2}`;
                },
                onWarning: (m) => notices.push(m),
            });
            expect(notices).toEqual([]);

            const root = parseSvg(svg);
            const want = expected(root);
            const got = actual(r.shapesXml);
            expect(got).toEqual(want);
            expect(want.rect + want.text).toBeGreaterThan(0);
            expect(r.groupCount).toBe(want.dataIds + want.nestedSvg);

            // Links: one relationship per distinct href, every r:id is one of them.
            const hrefs = [...new Set(collect(root, 'a').map((a) => a.attrs.href))];
            expect([...urls].sort()).toEqual([...hrefs].sort());
            for (const id of r.shapesXml.matchAll(/r:id="([^"]*)"/g)) {
                expect(id[1]).toMatch(/^rId\d+$/);
                expect(Number(id[1].slice(3))).toBeLessThan(urls.length + 2);
            }
            // Alt text: a titled g[data-id] is a group with descr; titled plain gs title their shapes.
            const titled = collect(root, 'g').filter(
                (g) => g.attrs['data-id'] !== undefined && hasTitle(g),
            ).length;
            expect(n(r.shapesXml, /<p:grpSp><p:nvGrpSpPr><p:cNvPr [^>]* descr="/g)).toBe(titled);

            // Ids run 2..nextId-1 once each, in document order.
            const ids = [...r.shapesXml.matchAll(/<p:cNvPr id="(\d+)"/g)].map((m) => Number(m[1]));
            expect(ids).toEqual(ids.map((_, i) => i + 2));
            expect(r.nextId).toBe(ids.length + 2);
            expect(r.background).toMatch(/^[0-9A-F]{6}$/);
            assertWellFormed(`<r xmlns:a="a" xmlns:p="p">${r.shapesXml}</r>`, file);
        });
    }

    it('draws the effects the corpus uses (shadows, arrowheads, hatching, dashes, round ends)', async () => {
        const totals = { shadow: 0, tail: 0, hatch: 0, dash: 0, cap: 0, join: 0 };
        for (const file of files) {
            const svg = await renderFile(file, 'light');
            const want = expected(parseSvg(svg));
            for (const key of Object.keys(totals) as Array<keyof typeof totals>)
                totals[key] += want[key];
        }
        // Each effect occurs somewhere in the corpus: a counter that never
        // fires would make the per-file equality above vacuous.
        for (const [key, total] of Object.entries(totals)) {
            expect(total, key).toBeGreaterThan(0);
        }
    });

    it('draws the icons of tests/style-icons.nowline and the logos of the logo fixtures, with no notice', async () => {
        const translate = async (file: string) => {
            const notices: string[] = [];
            const svg = await renderFile(file);
            const r = translateSvg(svg, {
                emuPerPx: 9525,
                offsetX: 0,
                offsetY: 0,
                onWarning: (m) => notices.push(m),
            });
            return { svg, xml: r.shapesXml, notices };
        };
        const icons = await translate('tests/style-icons.nowline');
        const iconSvgs = collect(parseSvg(icons.svg), 'svg')
            .slice(1) // the root
            .filter((e) => e.attrs.viewBox);
        expect(iconSvgs.length).toBeGreaterThan(10);
        expect(n(icons.xml, /name="[a-z-]+:icon"/g)).toBe(iconSvgs.length);
        expect(icons.notices).toEqual([]);
        for (const file of ['tests/logo-beside.nowline', 'tests/logo-above-xl.nowline']) {
            const logo = await translate(file);
            expect(n(logo.xml, /name="logo"/g), file).toBe(1);
            // The wordmark has text, the mark (logo-above-xl) has a path: the group holds shapes.
            const group = logo.xml.slice(logo.xml.indexOf('name="logo"'));
            expect(group, file).toMatch(/^name="logo"[\s\S]*?<p:sp>/);
            if (file.endsWith('beside.nowline')) expect(group).toContain('<a:t>ACME</a:t>');
            expect(logo.notices, file).toEqual([]);
        }
    });

    it('gives the dark theme a dark slide background', async () => {
        const r = translateSvg(await renderFile('examples/platform-2026.nowline', 'dark'), {
            emuPerPx: 9525,
            offsetX: 0,
            offsetY: 0,
        });
        const [red, green, blue] = [0, 2, 4].map((i) =>
            Number.parseInt((r.background ?? 'FFFFFF').slice(i, i + 2), 16),
        );
        expect(red + green + blue).toBeLessThan(200);
    });

    it('is deterministic: two translations of one SVG are identical', async () => {
        const svg = await renderFile('examples/product.nowline');
        const run = () =>
            translateSvg(svg, { emuPerPx: 9525 * 1.37, offsetX: 123456, offsetY: 654321 });
        expect(run()).toEqual(run());
    });
});
