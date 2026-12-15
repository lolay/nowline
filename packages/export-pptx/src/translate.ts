// The renderer's SVG as DrawingML shapes.
//
// Spec: specs/pptx-export.md § Design (element map, paint and style,
// transforms, grouping and naming, units, text boxes, paths). This file knows
// nothing about slides, parts or zips: `index.ts` hands it the EMU mapping.
//
// The walk is two passes. The first reads the SVG in document order with a
// computed-style stack and a current transform matrix (CTM) and builds a tree
// of shapes and groups whose geometry is already absolute slide EMU. The
// second serializes the tree and hands out ids, pre-order, so the same SVG
// always gives the same ids. A DrawingML group never carries a child
// transform: PowerPoint does not scale text or line widths through one.

import { estimateTextWidth } from '@nowline/layout';
import { escapeAttr, escapeXml } from './ooxml.js';
import { customGeometry, parsePathData, parsePoints, pointsToSegments, type Seg } from './path.js';
import { parseSvg, parseViewBox, type SvgElement, svgContentSize } from './svg-parse.js';

export interface TranslateOptions {
    /** 9525 × the content scale. */
    emuPerPx: number;
    /** EMU of the SVG's (0, 0). */
    offsetX: number;
    offsetY: number;
    /** First shape id; the slide's own `spTree` is id 1. Default 2. */
    firstId?: number;
    /** m2: returns an rId for a hyperlink URL. */
    linkRel?: (url: string) => string;
    /** m2: returns an rId for an image. */
    imageRel?: (bytes: Uint8Array, ext: 'png' | 'jpeg') => string;
    /** Lossy-translation notices, each once, after the walk, in first-occurrence order. */
    onWarning?: (message: string) => void;
}

export interface TranslateResult {
    /** `spTree` children. */
    shapesXml: string;
    /** The first unused shape id. */
    nextId: number;
    /** `RRGGBB` of the background rect, when there is one. */
    background?: string;
    groupCount: number;
}

// ---- Matrices ------------------------------------------------------------------

/** `[a b c d e f]`: x' = a x + c y + e, y' = b x + d y + f. */
type Matrix = readonly [number, number, number, number, number, number];

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

function multiply(m: Matrix, n: Matrix): Matrix {
    return [
        m[0] * n[0] + m[2] * n[1],
        m[1] * n[0] + m[3] * n[1],
        m[0] * n[2] + m[2] * n[3],
        m[1] * n[2] + m[3] * n[3],
        m[0] * n[4] + m[2] * n[5] + m[4],
        m[1] * n[4] + m[3] * n[5] + m[5],
    ];
}

function apply(m: Matrix, x: number, y: number): [number, number] {
    return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

/** Uniform scale equivalent of the CTM: sqrt(abs(det)). */
function scaleOf(m: Matrix): number {
    return Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
}

type ParsedTransform = { matrix: Matrix } | { unsupported: string };

/** `translate` and `scale` compose into a matrix; any other function is unsupported. */
function parseTransform(value: string): ParsedTransform {
    const call = /\s*([a-zA-Z]+)\s*\(([^)]*)\)\s*,?/y;
    let matrix: Matrix = IDENTITY;
    let i = 0;
    const text = value.trim();
    if (text === '') return { matrix };
    while (i < text.length) {
        call.lastIndex = i;
        const m = call.exec(text);
        if (!m) return { unsupported: 'transform' };
        i = call.lastIndex;
        const fn = m[1];
        const args =
            m[2].trim() === ''
                ? []
                : m[2]
                      .trim()
                      .split(/[\s,]+/)
                      .map(Number);
        if (args.some((a) => !Number.isFinite(a))) return { unsupported: fn };
        if (fn === 'translate' && (args.length === 1 || args.length === 2)) {
            matrix = multiply(matrix, [1, 0, 0, 1, args[0], args[1] ?? 0]);
        } else if (fn === 'scale' && (args.length === 1 || args.length === 2)) {
            matrix = multiply(matrix, [args[0], 0, 0, args[1] ?? args[0], 0, 0]);
        } else {
            return { unsupported: fn };
        }
    }
    return { matrix };
}

// ---- Style ---------------------------------------------------------------------

interface Style {
    fill: string;
    stroke: string;
    strokeWidth: number;
    fillOpacity: number;
    strokeOpacity: number;
    fontSize: number;
    textAnchor: string;
    /** Multiplied down the tree; applies to both fill and stroke alpha. */
    opacity: number;
    dash: string | undefined;
    roundCap: boolean;
    roundJoin: boolean;
}

const DEFAULT_STYLE: Style = {
    fill: '#000000',
    stroke: 'none',
    strokeWidth: 1,
    fillOpacity: 1,
    strokeOpacity: 1,
    fontSize: 16,
    textAnchor: 'start',
    opacity: 1,
    dash: undefined,
    roundCap: false,
    roundJoin: false,
};

function number(value: string | undefined): number | undefined {
    if (value === undefined) return undefined;
    const n = Number.parseFloat(value);
    return Number.isFinite(n) ? n : undefined;
}

function opacity(value: string | undefined): number | undefined {
    const n = number(value);
    return n === undefined ? undefined : Math.max(0, Math.min(1, n));
}

function inherit(parent: Style, attrs: Record<string, string>): Style {
    const str = (v: string | undefined, fallback: string): string =>
        v === undefined || v === 'inherit' ? fallback : v.trim();
    return {
        fill: str(attrs.fill, parent.fill),
        stroke: str(attrs.stroke, parent.stroke),
        strokeWidth: number(attrs['stroke-width']) ?? parent.strokeWidth,
        fillOpacity: opacity(attrs['fill-opacity']) ?? parent.fillOpacity,
        strokeOpacity: opacity(attrs['stroke-opacity']) ?? parent.strokeOpacity,
        fontSize: number(attrs['font-size']) ?? parent.fontSize,
        textAnchor: str(attrs['text-anchor'], parent.textAnchor),
        opacity: parent.opacity * (opacity(attrs.opacity) ?? 1),
        dash:
            attrs['stroke-dasharray'] === undefined
                ? parent.dash
                : attrs['stroke-dasharray'].trim(),
        roundCap:
            attrs['stroke-linecap'] === undefined
                ? parent.roundCap
                : attrs['stroke-linecap'].trim() === 'round',
        roundJoin:
            attrs['stroke-linejoin'] === undefined
                ? parent.roundJoin
                : attrs['stroke-linejoin'].trim() === 'round',
    };
}

// ---- Shape tree ----------------------------------------------------------------

interface Box {
    x: number;
    y: number;
    cx: number;
    cy: number;
}

/** What a shape's `p:cNvPr` carries besides id and name. */
interface Meta {
    /** Alt text, from the `title` of the `g` the shape sits in. */
    descr?: string;
    /** The slide relationship of the `a href` the shape sits inside. */
    rid?: string;
}

interface ShapeNode {
    kind: 'shape';
    box: Box;
    meta?: Meta;
    /** Serializes the shape with the id it is handed. */
    xml: (id: number, meta: Meta) => string;
}

interface GroupNode {
    kind: 'group';
    name: string;
    meta?: Meta;
    children: TreeNode[];
}

type TreeNode = ShapeNode | GroupNode;

interface Context {
    ctm: Matrix;
    style: Style;
    /** `data-layer` of the nearest ancestor that has one. */
    layer: string | undefined;
}

/** Elements the design never draws (`defs`, `title`, `desc`) or assigns to m2.s3: skipped silently. */
const SILENT = new Set([
    'defs',
    'title',
    'desc',
    'filter',
    'marker',
    'pattern',
    'svg',
    'image',
    'ellipse',
    'polyline',
    'linearGradient',
    'radialGradient',
    'stop',
]);

const MIN_FONT_HUNDREDTHS = 100;
const MAX_FONT_HUNDREDTHS = 400000;
// Arial: ascender 1854/2048 em; hhea line height (1854 + 434 + 67)/2048 em.
const ASCENT_EM = 0.905;
const LINE_HEIGHT_EM = 1.15;
/** Drops the characters XML 1.0 cannot carry (most control characters, U+FFFE, U+FFFF). */
function stripIllegalXml(text: string): string {
    let out = '';
    for (const ch of text) {
        const code = ch.codePointAt(0) ?? 0;
        const legal =
            code === 0x9 ||
            code === 0xa ||
            code === 0xd ||
            (code >= 0x20 && code !== 0xfffe && code !== 0xffff);
        if (legal) out += ch;
    }
    return out;
}

export function translateSvg(svg: string, options: TranslateOptions): TranslateResult {
    const root = parseSvg(svg);
    const size = svgContentSize(root);
    const { emuPerPx, offsetX, offsetY } = options;

    // Notices, once each, in first-occurrence order.
    const notices = new Map<string, { count: number; message: (count: number) => string }>();
    const notice = (key: string, message: (count: number) => string): void => {
        const entry = notices.get(key);
        if (entry) entry.count++;
        else notices.set(key, { count: 1, message });
    };
    const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

    const X = (px: number): number => Math.round(offsetX + px * emuPerPx);
    const Y = (py: number): number => Math.round(offsetY + py * emuPerPx);
    const toEmu = (m: Matrix, x: number, y: number): [number, number] => {
        const [px, py] = apply(m, x, y);
        return [X(px), Y(py)];
    };

    // ---- Defs (read by id: filters, markers, patterns) ----

    const byId = new Map<string, SvgElement>();
    const indexIds = (el: SvgElement): void => {
        if (el.attrs.id !== undefined && !byId.has(el.attrs.id)) byId.set(el.attrs.id, el);
        for (const child of el.children) if (typeof child !== 'string') indexIds(child);
    };
    indexIds(root);

    /** The element a `url(#id)` reference names, when it is one of `names`. */
    const refOf = (value: string | undefined, names: string[]): SvgElement | undefined => {
        const m = value ? /^\s*url\(\s*['"]?#([^)'"]+)['"]?\s*\)/.exec(value) : null;
        const el = m ? byId.get(m[1]) : undefined;
        return el && names.includes(el.name) ? el : undefined;
    };
    const find = (el: SvgElement, name: string): SvgElement | undefined => {
        for (const child of el.children) {
            if (typeof child === 'string') continue;
            if (child.name === name) return child;
            const inner = find(child, name);
            if (inner) return inner;
        }
        return undefined;
    };

    // ---- Paint ----

    /** `RRGGBB`, or undefined for none, a `url()` or an unsupported value. */
    const paint = (raw: string): string | undefined => {
        const v = raw.trim();
        if (v === 'none' || v === 'transparent') return undefined;
        const hex = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(v);
        if (hex) {
            const h = hex[1].length === 3 ? [...hex[1]].map((c) => c + c).join('') : hex[1];
            return h.toUpperCase();
        }
        if (v.startsWith('url(')) return undefined; // gradients: m2.s3; patterns: patternOf
        notice(`paint:${v}`, () => `pptx: unsupported paint "${v}" drawn as none`);
        return undefined;
    };

    const color = (rgb: string, alpha: number): string =>
        alpha < 1
            ? `<a:srgbClr val="${rgb}"><a:alpha val="${Math.round(alpha * 100000)}"/></a:srgbClr>`
            : `<a:srgbClr val="${rgb}"/>`;

    /** A fill: a solid color, or the hatch pattern's line as foreground (`wdUpDiag`). */
    type Fill = { solid: string } | { hatch: string; alpha: number };

    const fillOf = (raw: string): Fill | undefined => {
        const pattern = refOf(raw, ['pattern']);
        if (pattern) {
            const line = find(pattern, 'line');
            const rgb = line?.attrs.stroke ? paint(line.attrs.stroke) : undefined;
            if (!line || !rgb) return undefined;
            const alpha =
                (opacity(line.attrs.opacity) ?? 1) * (opacity(line.attrs['stroke-opacity']) ?? 1);
            return { hatch: rgb, alpha };
        }
        const solid = paint(raw);
        return solid ? { solid } : undefined;
    };

    interface Paints {
        fill: Fill | undefined;
        stroke: string | undefined;
    }
    const paintsOf = (style: Style): Paints => ({
        fill: fillOf(style.fill),
        stroke: style.strokeWidth > 0 ? paint(style.stroke) : undefined,
    });

    const fillXml = (style: Style, paints: Paints): string => {
        const f = paints.fill;
        if (!f) return '<a:noFill/>';
        const alpha = style.fillOpacity * style.opacity;
        if ('solid' in f) return `<a:solidFill>${color(f.solid, alpha)}</a:solidFill>`;
        return (
            `<a:pattFill prst="wdUpDiag"><a:fgClr>${color(f.hatch, f.alpha * alpha)}</a:fgClr>` +
            `<a:bgClr><a:srgbClr val="FFFFFF"><a:alpha val="0"/></a:srgbClr></a:bgClr></a:pattFill>`
        );
    };

    // `stroke-dasharray` over the stroke width: a preset when the ratios match.
    const DASH_PRESETS: ReadonlyArray<readonly [number, number, string]> = [
        [1, 1, 'sysDot'],
        [3, 1, 'sysDash'],
        [1, 3, 'dot'],
        [4, 3, 'dash'],
        [8, 3, 'lgDash'],
    ];
    const dashXml = (style: Style): string => {
        if (!style.dash || style.dash === 'none' || !(style.strokeWidth > 0)) return '';
        const nums = style.dash
            .split(/[\s,]+/)
            .filter(Boolean)
            .map(Number);
        if (nums.length === 0 || nums.some((n) => !Number.isFinite(n) || n < 0)) return '';
        const list = nums.length % 2 === 1 ? [...nums, ...nums] : nums;
        if (list.reduce((a, b) => a + b, 0) <= 0) return '';
        const w = style.strokeWidth;
        if (list.length === 2) {
            const d = list[0] / w;
            const g = list[1] / w;
            const hit = DASH_PRESETS.find(
                ([pd, pg]) => Math.abs(d - pd) < 0.01 && Math.abs(g - pg) < 0.01,
            );
            if (hit) return `<a:prstDash val="${hit[2]}"/>`;
        }
        let ds = '';
        for (let i = 0; i < list.length; i += 2) {
            ds += `<a:ds d="${Math.round((list[i] / w) * 100000)}" sp="${Math.round((list[i + 1] / w) * 100000)}"/>`;
        }
        return `<a:custDash>${ds}</a:custDash>`;
    };

    // `a:ln` children in schema order: fill, dash, join, headEnd, tailEnd.
    const lineXml = (el: SvgElement, style: Style, paints: Paints, s: number): string => {
        if (!paints.stroke) return '<a:ln><a:noFill/></a:ln>';
        const w = Math.max(1, Math.round(style.strokeWidth * s * emuPerPx));
        const cap = style.roundCap ? ' cap="rnd"' : '';
        const join = style.roundJoin ? '<a:round/>' : '';
        const tail = refOf(el.attrs['marker-end'], ['marker'])
            ? '<a:tailEnd type="triangle" w="lg" len="lg"/>'
            : '';
        return (
            `<a:ln w="${w}"${cap}><a:solidFill>${color(paints.stroke, style.strokeOpacity * style.opacity)}</a:solidFill>` +
            `${dashXml(style)}${join}${tail}</a:ln>`
        );
    };

    /** The renderer's shadow filter as `a:effectLst`: blur 2 sigma, offset as distance and angle, slope as alpha. */
    const effectXml = (el: SvgElement, s: number): string => {
        const filter = refOf(el.attrs.filter, ['filter']);
        if (!filter) return '';
        const blur = find(filter, 'feGaussianBlur');
        const offset = find(filter, 'feOffset');
        const func = find(filter, 'feFuncA');
        const sigma = number(blur?.attrs.stdDeviation) ?? 0;
        const dx = number(offset?.attrs.dx) ?? 0;
        const dy = number(offset?.attrs.dy) ?? 0;
        const slope = number(func?.attrs.slope) ?? 1;
        const px = s * emuPerPx;
        const blurRad = Math.round(2 * sigma * px);
        const dist = Math.round(Math.hypot(dx, dy) * px);
        let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
        if (deg < 0) deg += 360;
        const dir = Math.round(deg * 60000) % 21600000;
        const alpha = Math.max(0, Math.min(100000, Math.round(slope * 100000)));
        return (
            `<a:effectLst><a:outerShdw blurRad="${blurRad}" dist="${dist}" dir="${dir}" rotWithShape="0">` +
            `<a:srgbClr val="000000"><a:alpha val="${alpha}"/></a:srgbClr></a:outerShdw></a:effectLst>`
        );
    };

    // ---- Shapes ----

    const xfrmXml = (b: Box, flip = ''): string =>
        `<a:xfrm${flip}><a:off x="${b.x}" y="${b.y}"/><a:ext cx="${b.cx}" cy="${b.cy}"/></a:xfrm>`;

    /** `p:cNvPr` with alt text and the hyperlink the shape sits inside. */
    const cNvPr = (id: number, name: string, meta: Meta): string => {
        const descr = meta.descr ? ` descr="${escapeAttr(meta.descr)}"` : '';
        const open = `<p:cNvPr id="${id}" name="${escapeAttr(name)}"${descr}`;
        return meta.rid ? `${open}><a:hlinkClick r:id="${meta.rid}"/></p:cNvPr>` : `${open}/>`;
    };

    const spXml = (id: number, name: string, spPr: string, meta: Meta): string =>
        `<p:sp><p:nvSpPr>${cNvPr(id, name, meta)}<p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${spPr}</p:spPr></p:sp>`;

    /** A box from two corners in SVG space, through the CTM, endpoints rounded. */
    const boxOf = (m: Matrix, x0: number, y0: number, x1: number, y1: number): Box => {
        const [ax, ay] = toEmu(m, x0, y0);
        const [bx, by] = toEmu(m, x1, y1);
        return {
            x: Math.min(ax, bx),
            y: Math.min(ay, by),
            cx: Math.abs(bx - ax),
            cy: Math.abs(by - ay),
        };
    };

    /** Fill, line and effects: the tail of every drawn `p:spPr`. */
    const paintXml = (el: SvgElement, ctx: Context, paints: Paints): string => {
        const s = scaleOf(ctx.ctm);
        return `${fillXml(ctx.style, paints)}${lineXml(el, ctx.style, paints, s)}${effectXml(el, s)}`;
    };

    const rectShape = (
        el: SvgElement,
        ctx: Context,
        nameOf: (id: number) => string,
    ): ShapeNode | undefined => {
        const x = number(el.attrs.x) ?? 0;
        const y = number(el.attrs.y) ?? 0;
        const w = number(el.attrs.width);
        const h = number(el.attrs.height);
        if (w === undefined || h === undefined || w <= 0 || h <= 0) return undefined;
        const paints = paintsOf(ctx.style);
        if (!paints.fill && !paints.stroke) return undefined;
        const s = scaleOf(ctx.ctm);
        const box = boxOf(ctx.ctm, x, y, x + w, y + h);
        const rx = number(el.attrs.rx) ?? number(el.attrs.ry) ?? 0;
        const minSide = Math.min(w, h) * s;
        let geometry = '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>';
        if (rx > 0 && minSide > 0) {
            const adj = Math.round((Math.min(rx * s, minSide / 2) / minSide) * 100000);
            geometry = `<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val ${adj}"/></a:avLst></a:prstGeom>`;
        }
        const tail = paintXml(el, ctx, paints);
        return {
            kind: 'shape',
            box,
            xml: (id, meta) => spXml(id, nameOf(id), `${xfrmXml(box)}${geometry}${tail}`, meta),
        };
    };

    const lineShape = (el: SvgElement, ctx: Context): ShapeNode | undefined => {
        const paints = paintsOf(ctx.style);
        if (!paints.stroke) return undefined;
        const [x1, y1] = apply(ctx.ctm, number(el.attrs.x1) ?? 0, number(el.attrs.y1) ?? 0);
        const [x2, y2] = apply(ctx.ctm, number(el.attrs.x2) ?? 0, number(el.attrs.y2) ?? 0);
        const [ax, ay, bx, by] = [X(x1), Y(y1), X(x2), Y(y2)];
        const box: Box = {
            x: Math.min(ax, bx),
            y: Math.min(ay, by),
            cx: Math.abs(bx - ax),
            cy: Math.abs(by - ay),
        };
        const flip = `${bx < ax ? ' flipH="1"' : ''}${by < ay ? ' flipV="1"' : ''}`;
        const s = scaleOf(ctx.ctm);
        const ln = `${lineXml(el, ctx.style, paints, s)}${effectXml(el, s)}`;
        return {
            kind: 'shape',
            box,
            xml: (id, meta) =>
                `<p:cxnSp><p:nvCxnSpPr>${cNvPr(id, `line ${id}`, meta)}<p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr>` +
                `<p:spPr>${xfrmXml(box, flip)}<a:prstGeom prst="line"><a:avLst/></a:prstGeom>${ln}</p:spPr></p:cxnSp>`,
        };
    };

    const circleShape = (el: SvgElement, ctx: Context): ShapeNode | undefined => {
        const r = number(el.attrs.r);
        if (r === undefined || r <= 0) return undefined;
        const paints = paintsOf(ctx.style);
        if (!paints.fill && !paints.stroke) return undefined;
        const cx = number(el.attrs.cx) ?? 0;
        const cy = number(el.attrs.cy) ?? 0;
        const box = boxOf(ctx.ctm, cx - r, cy - r, cx + r, cy + r);
        const tail = paintXml(el, ctx, paints);
        return {
            kind: 'shape',
            box,
            xml: (id, meta) =>
                spXml(
                    id,
                    `circle ${id}`,
                    `${xfrmXml(box)}<a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom>${tail}`,
                    meta,
                ),
        };
    };

    const freeformShape = (
        label: string,
        el: SvgElement,
        segs: Seg[],
        ctx: Context,
    ): ShapeNode | undefined => {
        const paints = paintsOf(ctx.style);
        if (!paints.fill && !paints.stroke) return undefined;
        const geom = customGeometry(segs, (x, y) => toEmu(ctx.ctm, x, y));
        if (!geom) return undefined;
        const box: Box = { x: geom.x, y: geom.y, cx: geom.cx, cy: geom.cy };
        const tail = paintXml(el, ctx, paints);
        return {
            kind: 'shape',
            box,
            xml: (id, meta) =>
                spXml(id, `${label} ${id}`, `${xfrmXml(box)}${geom.xml}${tail}`, meta),
        };
    };

    /** The characters of a `text`, its `tspan`s joined into one run (m1). */
    const textOf = (el: SvgElement): string => {
        let out = '';
        for (const child of el.children) {
            if (typeof child === 'string') out += child;
            else if (child.name === 'tspan') out += textOf(child);
        }
        return out;
    };

    let clampedLow = 0;
    let clampedHigh = 0;

    const textShape = (el: SvgElement, ctx: Context): ShapeNode | undefined => {
        const content = stripIllegalXml(textOf(el))
            .replace(/[\t\n\r]/g, ' ')
            .replace(/ +/g, ' ')
            .trim();
        if (content === '') return undefined;
        const fill = paint(ctx.style.fill);
        if (!fill) return undefined;
        const s = scaleOf(ctx.ctm);
        const fs = ctx.style.fontSize * s;
        if (!(fs > 0)) return undefined;
        const first = (v: string | undefined): number => number(v?.trim().split(/[\s,]+/)[0]) ?? 0;
        const [bx, by] = apply(ctx.ctm, first(el.attrs.x), first(el.attrs.y));
        const width = estimateTextWidth(content, fs);
        const anchor = ctx.style.textAnchor;
        const left = anchor === 'middle' ? bx - width / 2 : anchor === 'end' ? bx - width : bx;
        const algn = anchor === 'middle' ? 'ctr' : anchor === 'end' ? 'r' : 'l';
        const top = by - ASCENT_EM * fs;
        const box: Box = {
            x: X(left),
            y: Y(top),
            cx: X(left + width) - X(left),
            cy: Y(top + LINE_HEIGHT_EM * fs) - Y(top),
        };
        let sz = Math.round((ctx.style.fontSize * s * emuPerPx) / 127);
        if (sz < MIN_FONT_HUNDREDTHS) {
            sz = MIN_FONT_HUNDREDTHS;
            clampedLow++;
        } else if (sz > MAX_FONT_HUNDREDTHS) {
            sz = MAX_FONT_HUNDREDTHS;
            clampedHigh++;
        }
        const run =
            `<a:r><a:rPr sz="${sz}"><a:solidFill>${color(fill, ctx.style.fillOpacity * ctx.style.opacity)}</a:solidFill>` +
            `<a:latin typeface="Arial"/></a:rPr><a:t>${escapeXml(content)}</a:t></a:r>`;
        return {
            kind: 'shape',
            box,
            xml: (id, meta) =>
                `<p:sp><p:nvSpPr>${cNvPr(id, `text ${id}`, meta)}<p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>` +
                `<p:spPr>${xfrmXml(box)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></p:spPr>` +
                '<p:txBody><a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t" rtlCol="0"><a:noAutofit/></a:bodyPr>' +
                `<a:lstStyle/><a:p><a:pPr algn="${algn}"/>${run}</a:p></p:txBody></p:sp>`,
        };
    };

    const textShapes = (el: SvgElement, ctx: Context): ShapeNode[] => {
        const node = textShape(el, ctx);
        return node ? [node] : [];
    };

    // ---- The walk ----

    const walk = (el: SvgElement, parent: Context, out: TreeNode[]): void => {
        const name = el.name;
        if (SILENT.has(name)) return;

        let ctm = parent.ctm;
        if (el.attrs.transform !== undefined) {
            const t = parseTransform(el.attrs.transform);
            if ('unsupported' in t) {
                const fn = t.unsupported;
                notice(
                    `transform:${fn}`,
                    (n) =>
                        `pptx: dropped ${n} ${plural(n, 'element', 'elements')} with transform ${fn}()`,
                );
                return;
            }
            ctm = multiply(ctm, t.matrix);
        }
        const ctx: Context = {
            ctm,
            style: inherit(parent.style, el.attrs),
            layer: el.attrs['data-layer'] ?? parent.layer,
        };

        let nodes: TreeNode[] = [];
        switch (name) {
            case 'a':
            case 'g': {
                const dataId = name === 'g' ? el.attrs['data-id'] : undefined;
                if (dataId === undefined) {
                    for (const child of el.children) {
                        if (typeof child !== 'string') walk(child, ctx, out);
                    }
                } else {
                    const group: GroupNode = {
                        kind: 'group',
                        name: stripIllegalXml(`${ctx.layer ?? 'group'}:${dataId}`),
                        children: [],
                    };
                    for (const child of el.children) {
                        if (typeof child !== 'string') walk(child, ctx, group.children);
                    }
                    out.push(group);
                }
                return;
            }
            case 'rect': {
                const node = rectShape(el, ctx, (id) => `rect ${id}`);
                if (node) nodes = [node];
                break;
            }
            case 'line': {
                const node = lineShape(el, ctx);
                if (node) nodes = [node];
                break;
            }
            case 'circle': {
                const node = circleShape(el, ctx);
                if (node) nodes = [node];
                break;
            }
            case 'path': {
                const node = freeformShape('path', el, parsePathData(el.attrs.d ?? ''), ctx);
                if (node) nodes = [node];
                break;
            }
            case 'polygon': {
                const node = freeformShape(
                    'polygon',
                    el,
                    pointsToSegments(parsePoints(el.attrs.points ?? ''), true),
                    ctx,
                );
                if (node) nodes = [node];
                break;
            }
            case 'text':
                nodes = textShapes(el, ctx);
                break;
            case 'tspan':
                return; // only meaningful inside a text, where segmentsOf reads it
            default:
                notice(
                    `element:${name}`,
                    (n) =>
                        `pptx: dropped ${n} <${name}> ${plural(n, 'element', 'elements')}: no PowerPoint equivalent`,
                );
                return;
        }
        for (const node of nodes) {
            out.push(node);
        }
    };

    // The root: viewBox to viewport (identity for the renderer's own output),
    // then the first root rect that covers the canvas is the background.
    let rootMatrix: Matrix = IDENTITY;
    const viewBox = parseViewBox(root.attrs.viewBox);
    if (
        viewBox &&
        (viewBox.width !== size.width || viewBox.height !== size.height || viewBox.x || viewBox.y)
    ) {
        const k = Math.min(size.width / viewBox.width, size.height / viewBox.height);
        rootMatrix = [
            k,
            0,
            0,
            k,
            (size.width - viewBox.width * k) / 2 - viewBox.x * k,
            (size.height - viewBox.height * k) / 2 - viewBox.y * k,
        ];
    }
    const rootCtx: Context = {
        ctm: rootMatrix,
        style: inherit(DEFAULT_STYLE, root.attrs),
        layer: root.attrs['data-layer'],
    };

    const tree: TreeNode[] = [];
    let background: string | undefined;
    let backgroundChecked = false;
    for (const child of root.children) {
        if (typeof child === 'string') continue;
        if (child.name === 'rect' && !backgroundChecked) {
            backgroundChecked = true;
            const covers =
                Math.abs(number(child.attrs.x) ?? 0) < 0.5 &&
                Math.abs(number(child.attrs.y) ?? 0) < 0.5 &&
                (number(child.attrs.width) ?? 0) >= size.width - 0.5 &&
                (number(child.attrs.height) ?? 0) >= size.height - 0.5;
            if (covers) {
                const style = inherit(rootCtx.style, child.attrs);
                const fill = paint(style.fill);
                const shape = rectShape(child, { ...rootCtx, style }, () => 'background');
                if (shape) tree.push(shape);
                background = fill;
                continue;
            }
        }
        walk(child, rootCtx, tree);
    }

    // ---- Serialize: prune empty groups, then ids in pre-order ----

    const prune = (nodes: TreeNode[]): TreeNode[] => {
        const kept: TreeNode[] = [];
        for (const node of nodes) {
            if (node.kind === 'group') {
                node.children = prune(node.children);
                if (node.children.length === 0) continue;
            }
            kept.push(node);
        }
        return kept;
    };

    const boxOfNode = (node: TreeNode): Box => {
        if (node.kind === 'shape') return node.box;
        let x0 = Number.POSITIVE_INFINITY;
        let y0 = Number.POSITIVE_INFINITY;
        let x1 = Number.NEGATIVE_INFINITY;
        let y1 = Number.NEGATIVE_INFINITY;
        for (const child of node.children) {
            const b = boxOfNode(child);
            x0 = Math.min(x0, b.x);
            y0 = Math.min(y0, b.y);
            x1 = Math.max(x1, b.x + b.cx);
            y1 = Math.max(y1, b.y + b.cy);
        }
        return { x: x0, y: y0, cx: Math.max(1, x1 - x0), cy: Math.max(1, y1 - y0) };
    };

    let nextId = options.firstId ?? 2;
    let groupCount = 0;
    const serialize = (node: TreeNode): string => {
        if (node.kind === 'shape') return node.xml(nextId++, node.meta ?? {});
        const id = nextId++;
        groupCount++;
        const inner = node.children.map(serialize).join('');
        const b = boxOfNode(node);
        return (
            `<p:grpSp><p:nvGrpSpPr>${cNvPr(id, node.name, node.meta ?? {})}<p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
            `<p:grpSpPr><a:xfrm><a:off x="${b.x}" y="${b.y}"/><a:ext cx="${b.cx}" cy="${b.cy}"/>` +
            `<a:chOff x="${b.x}" y="${b.y}"/><a:chExt cx="${b.cx}" cy="${b.cy}"/></a:xfrm></p:grpSpPr>${inner}</p:grpSp>`
        );
    };
    const shapesXml = prune(tree).map(serialize).join('');

    if (clampedLow > 0) {
        notice(
            'font:low',
            () =>
                `pptx: ${clampedLow} text ${plural(clampedLow, 'label', 'labels')} below PowerPoint's 1 pt minimum ${plural(clampedLow, 'was', 'were')} set to 1 pt; try --page-size content`,
        );
    }
    if (clampedHigh > 0) {
        notice(
            'font:high',
            () =>
                `pptx: ${clampedHigh} text ${plural(clampedHigh, 'label', 'labels')} above PowerPoint's 4000 pt maximum ${plural(clampedHigh, 'was', 'were')} set to 4000 pt`,
        );
    }
    for (const entry of notices.values()) options.onWarning?.(entry.message(entry.count));

    return { shapesXml, nextId, background, groupCount };
}
