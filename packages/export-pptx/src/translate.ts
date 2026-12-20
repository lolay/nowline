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

import { fontTextWidth } from './font-width.js';
import { escapeAttr, escapeXml } from './ooxml.js';
import {
    arcToSegments,
    customGeometry,
    parsePathData,
    parsePoints,
    pointsToSegments,
    type Seg,
} from './path.js';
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

/**
 * `translate` and `scale` compose into a matrix; `rotate`, `skewX`, `skewY` and
 * `matrix` do too when `affine` is set (nested svg content: icons and logos),
 * and are unsupported otherwise. Any other function is unsupported.
 */
function parseTransform(value: string, affine: boolean): ParsedTransform {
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
        } else if (affine && fn === 'rotate' && (args.length === 1 || args.length === 3)) {
            const a = (args[0] * Math.PI) / 180;
            const [cx, cy] = [args[1] ?? 0, args[2] ?? 0];
            const [cos, sin] = [Math.cos(a), Math.sin(a)];
            matrix = multiply(matrix, [1, 0, 0, 1, cx, cy]);
            matrix = multiply(matrix, [cos, sin, -sin, cos, 0, 0]);
            matrix = multiply(matrix, [1, 0, 0, 1, -cx, -cy]);
        } else if (affine && fn === 'skewX' && args.length === 1) {
            matrix = multiply(matrix, [1, 0, Math.tan((args[0] * Math.PI) / 180), 1, 0, 0]);
        } else if (affine && fn === 'skewY' && args.length === 1) {
            matrix = multiply(matrix, [1, Math.tan((args[0] * Math.PI) / 180), 0, 1, 0, 0]);
        } else if (affine && fn === 'matrix' && args.length === 6) {
            matrix = multiply(matrix, args as unknown as Matrix);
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
    fontWeight: number;
    italic: boolean;
    mono: boolean;
    dash: string | undefined;
    roundCap: boolean;
    roundJoin: boolean;
    /** The `color` property `currentColor` resolves to. */
    color: string;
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
    fontWeight: 400,
    italic: false,
    mono: false,
    dash: undefined,
    roundCap: false,
    roundJoin: false,
    color: '#000000',
};

function fontWeightOf(value: string | undefined, fallback: number): number {
    if (value === undefined) return fallback;
    const v = value.trim();
    if (v === 'bold') return 700;
    if (v === 'normal') return 400;
    if (v === 'bolder') return Math.min(900, fallback + 300);
    if (v === 'lighter') return Math.max(100, fallback - 300);
    return number(v) ?? fallback;
}

function number(value: string | undefined): number | undefined {
    if (value === undefined) return undefined;
    const n = Number.parseFloat(value);
    return Number.isFinite(n) ? n : undefined;
}

function opacity(value: string | undefined): number | undefined {
    const n = number(value);
    return n === undefined ? undefined : Math.max(0, Math.min(1, n));
}

/** The element's attributes with its `style="prop:value;..."` declarations laid over them. */
function withStyleAttr(attrs: Record<string, string>): Record<string, string> {
    if (attrs.style === undefined) return attrs;
    const merged = { ...attrs };
    for (const decl of attrs.style.split(';')) {
        const at = decl.indexOf(':');
        if (at < 0) continue;
        const key = decl.slice(0, at).trim();
        const value = decl.slice(at + 1).trim();
        if (key && value) merged[key] = value;
    }
    return merged;
}

function inherit(parent: Style, raw: Record<string, string>): Style {
    const attrs = withStyleAttr(raw);
    const str = (v: string | undefined, fallback: string): string =>
        v === undefined || v === 'inherit' ? fallback : v.trim();
    const color = str(attrs.color, parent.color);
    const paintOf = (v: string | undefined, fallback: string): string => {
        const p = str(v, fallback);
        return p.toLowerCase() === 'currentcolor' ? color : p;
    };
    return {
        color,
        fill: paintOf(attrs.fill, parent.fill),
        stroke: paintOf(attrs.stroke, parent.stroke),
        strokeWidth: number(attrs['stroke-width']) ?? parent.strokeWidth,
        fillOpacity: opacity(attrs['fill-opacity']) ?? parent.fillOpacity,
        strokeOpacity: opacity(attrs['stroke-opacity']) ?? parent.strokeOpacity,
        fontSize: number(attrs['font-size']) ?? parent.fontSize,
        textAnchor: str(attrs['text-anchor'], parent.textAnchor),
        opacity: parent.opacity * (opacity(attrs.opacity) ?? 1),
        fontWeight: fontWeightOf(attrs['font-weight'], parent.fontWeight),
        italic:
            attrs['font-style'] === undefined
                ? parent.italic
                : /^(italic|oblique)/.test(attrs['font-style'].trim()),
        mono:
            attrs['font-family'] === undefined
                ? parent.mono
                : /monospace|\bmono\b|courier|consolas|menlo/i.test(attrs['font-family']),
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
    /** The `a href` the element sits inside; `rid` is handed out on first use. */
    link?: { url: string; rid?: string };
    /** Alt text of a titled `g` without `data-id`: every shape it yields carries it. */
    descr?: string;
    /** The size, in the current user units, a nested `svg` without a size fills. */
    viewport: { width: number; height: number };
    /** Inside an icon or logo group: further `svg`s flatten and general affine transforms apply. */
    nested?: boolean;
    /** The visible x range, in the same space as a text's anchor, of the `caption-clip` group the element sits in. */
    clip?: { x0: number; x1: number };
}

/**
 * The renderer's shadows (`data-shadow`) as a PowerPoint shadow: offset in px,
 * Gaussian blur sigma in px, black at `opacity`. The same numbers as
 * `SHADOW_PARAMS` in `@nowline/layout`, which a test holds this table to
 * (the exporter reads the SVG and takes no runtime dependency on layout).
 */
export const SHADOWS: Record<
    string,
    { dx: number; dy: number; stdDeviation: number; opacity: number }
> = {
    subtle: { dx: 0, dy: 1, stdDeviation: 1.5, opacity: 0.2 },
    hard: { dx: 2, dy: 2, stdDeviation: 0, opacity: 0.45 },
};

/** Elements the design never draws, only reads by id (`defs`, `title`, `desc`, paint servers): skipped silently. */
const SILENT = new Set([
    'defs',
    'title',
    'desc',
    'filter',
    'marker',
    'pattern',
    'linearGradient',
    'radialGradient',
    'stop',
]);

/** Elements that draw nothing, so one ahead of the canvas rect does not stop it being the background. */
const NON_DRAWING = new Set([...SILENT, 'style', 'metadata', 'script']);

/** A length attribute in user units: a number, or a percentage of `reference`. */
function lengthOf(value: string | undefined, reference: number): number | undefined {
    const n = number(value);
    if (n === undefined) return undefined;
    return value?.trim().endsWith('%') ? (n / 100) * reference : n;
}

/** The viewBox-to-viewport matrix of SVG 1.1 section 7.8: align, then meet or slice. */
function viewBoxMatrix(
    vb: { x: number; y: number; width: number; height: number },
    width: number,
    height: number,
    preserveAspectRatio: string | undefined,
): Matrix {
    const parts = (preserveAspectRatio ?? '').trim().split(/\s+/).filter(Boolean);
    if (parts[0] === 'defer') parts.shift();
    const align = parts[0] ?? 'xMidYMid';
    let kx = width / vb.width;
    let ky = height / vb.height;
    let tx = 0;
    let ty = 0;
    if (align !== 'none') {
        const k = parts[1] === 'slice' ? Math.max(kx, ky) : Math.min(kx, ky);
        kx = k;
        ky = k;
        const frac = (a: string): number => (a === 'Min' ? 0 : a === 'Max' ? 1 : 0.5);
        const m = /^x(Min|Mid|Max)Y(Min|Mid|Max)$/.exec(align);
        tx = (width - vb.width * k) * frac(m?.[1] ?? 'Mid');
        ty = (height - vb.height * k) * frac(m?.[2] ?? 'Mid');
    }
    return [kx, 0, 0, ky, tx - vb.x * kx, ty - vb.y * ky];
}

/** Rotation or skew: the matrix no longer maps a box to a box. */
function turned(m: Matrix): boolean {
    return Math.abs(m[1]) > 1e-9 || Math.abs(m[2]) > 1e-9;
}

/** A rect's outline in its own space: four corners, or four arcs and lines when rounded. */
function rectSegments(x: number, y: number, w: number, h: number, r: number): Seg[] {
    if (!(r > 0)) {
        return pointsToSegments(
            [
                [x, y],
                [x + w, y],
                [x + w, y + h],
                [x, y + h],
            ],
            true,
        );
    }
    return [
        { t: 'M', x: x + r, y },
        { t: 'L', x: x + w - r, y },
        ...arcToSegments(x + w - r, y, r, r, 0, 0, 1, x + w, y + r),
        { t: 'L', x: x + w, y: y + h - r },
        ...arcToSegments(x + w, y + h - r, r, r, 0, 0, 1, x + w - r, y + h),
        { t: 'L', x: x + r, y: y + h },
        ...arcToSegments(x + r, y + h, r, r, 0, 0, 1, x, y + h - r),
        { t: 'L', x, y: y + r },
        ...arcToSegments(x, y + r, r, r, 0, 0, 1, x + r, y),
        { t: 'Z' },
    ];
}

/** An ellipse's outline in its own space: four quarter arcs. */
function ellipseSegments(cx: number, cy: number, rx: number, ry: number): Seg[] {
    return [
        { t: 'M', x: cx + rx, y: cy },
        ...arcToSegments(cx + rx, cy, rx, ry, 0, 0, 1, cx, cy + ry),
        ...arcToSegments(cx, cy + ry, rx, ry, 0, 0, 1, cx - rx, cy),
        ...arcToSegments(cx - rx, cy, rx, ry, 0, 0, 1, cx, cy - ry),
        ...arcToSegments(cx, cy - ry, rx, ry, 0, 0, 1, cx + rx, cy),
        { t: 'Z' },
    ];
}

/** Slack, in px, when testing whether a character lies inside a clip range. */
const CLIP_EPSILON = 0.01;

const MIN_FONT_HUNDREDTHS = 100;
const MAX_FONT_HUNDREDTHS = 400000;
/** Offsets the Office apps' automatic shrink of superscript and subscript runs. */
const SHIFTED_RUN_SCALE = 1.6;
// Arial: ascender 1854/2048 em; hhea line height (1854 + 434 + 67)/2048 em.
const ASCENT_EM = 0.905;
const LINE_HEIGHT_EM = 1.15;
/** Text box width over the text's measured width, so rounding never wraps a line in Google Slides. */
const WRAP_SLACK = 1.05;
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

/** The characters under an element, tags dropped. */
function plainText(el: SvgElement): string {
    return el.children.map((c) => (typeof c === 'string' ? c : plainText(c))).join('');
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

    /** A gradient's first `stop` color as `RRGGBB`, following `href` chains for stops. */
    const gradientColor = (gradient: SvgElement): string | undefined => {
        const seen = new Set<SvgElement>();
        for (let g: SvgElement | undefined = gradient; g && !seen.has(g); ) {
            seen.add(g);
            const stop = g.children.find(
                (c): c is SvgElement => typeof c !== 'string' && c.name === 'stop',
            );
            if (stop) return paint(withStyleAttr(stop.attrs)['stop-color'] ?? '#000000');
            const href: string | undefined = g.attrs.href ?? g.attrs['xlink:href'];
            const next: SvgElement | undefined = href?.startsWith('#')
                ? byId.get(href.slice(1))
                : undefined;
            g =
                next && (next.name === 'linearGradient' || next.name === 'radialGradient')
                    ? next
                    : undefined;
        }
        return undefined;
    };

    /**
     * `RRGGBB` and an alpha in 0..1, or undefined for none, a pattern or an
     * unsupported value. `#rgba` and `#rrggbbaa` carry their own alpha. A
     * gradient is its first stop (its alpha is dropped).
     */
    const parsePaint = (raw: string): { rgb: string; alpha: number } | undefined => {
        const v = raw.trim();
        if (v === 'none' || v === 'transparent') return undefined;
        const hex = /^#([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.exec(v);
        if (hex) {
            const digits = hex[1].length <= 4 ? [...hex[1]].map((c) => c + c).join('') : hex[1];
            const alpha = digits.length === 8 ? Number.parseInt(digits.slice(6), 16) / 255 : 1;
            return { rgb: digits.slice(0, 6).toUpperCase(), alpha };
        }
        if (v.startsWith('url(')) {
            const gradient = refOf(v, ['linearGradient', 'radialGradient']);
            const rgb = gradient ? gradientColor(gradient) : undefined; // patterns: fillOf
            return rgb ? { rgb, alpha: 1 } : undefined;
        }
        notice(`paint:${v}`, () => `pptx: unsupported paint "${v}" drawn as none`);
        return undefined;
    };

    /** `RRGGBB` of a paint, its alpha ignored: a gradient stop, a hatch line, the slide background. */
    const paint = (raw: string): string | undefined => parsePaint(raw)?.rgb;

    const color = (rgb: string, alpha: number): string =>
        alpha < 1
            ? `<a:srgbClr val="${rgb}"><a:alpha val="${Math.round(alpha * 100000)}"/></a:srgbClr>`
            : `<a:srgbClr val="${rgb}"/>`;

    /** A fill: a solid color, or the hatch pattern's line as foreground (`wdUpDiag`). */
    type Fill = { solid: string; alpha: number } | { hatch: string; alpha: number };

    const fillOf = (raw: string): Fill | undefined => {
        const pattern = refOf(raw, ['pattern']);
        if (pattern) {
            const line = find(pattern, 'line');
            const ink = line?.attrs.stroke ? parsePaint(line.attrs.stroke) : undefined;
            if (!line || !ink) return undefined;
            const alpha =
                (opacity(line.attrs.opacity) ?? 1) *
                (opacity(line.attrs['stroke-opacity']) ?? 1) *
                ink.alpha;
            return { hatch: ink.rgb, alpha };
        }
        const solid = parsePaint(raw);
        return solid ? { solid: solid.rgb, alpha: solid.alpha } : undefined;
    };

    interface Paints {
        fill: Fill | undefined;
        stroke: { rgb: string; alpha: number } | undefined;
    }
    const paintsOf = (style: Style): Paints => ({
        fill: fillOf(style.fill),
        stroke: style.strokeWidth > 0 ? parsePaint(style.stroke) : undefined,
    });

    const fillXml = (style: Style, paints: Paints): string => {
        const f = paints.fill;
        if (!f) return '<a:noFill/>';
        const alpha = style.fillOpacity * style.opacity;
        if ('solid' in f) return `<a:solidFill>${color(f.solid, alpha * f.alpha)}</a:solidFill>`;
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
            `<a:ln w="${w}"${cap}><a:solidFill>${color(paints.stroke.rgb, style.strokeOpacity * style.opacity * paints.stroke.alpha)}</a:solidFill>` +
            `${dashXml(style)}${join}${tail}</a:ln>`
        );
    };

    /**
     * The renderer's shadow as `a:effectLst`: the shape names it in
     * `data-shadow` (its copies, in a `data-layer="shadow"` group before it,
     * are skipped). Blur is 2 sigma, the offset is distance and angle, the
     * opacity is alpha. Any other filter is a logo's own and has no form.
     */
    const effectXml = (el: SvgElement, s: number): string => {
        const kind = el.attrs['data-shadow'];
        const shadow =
            kind !== undefined && Object.hasOwn(SHADOWS, kind) ? SHADOWS[kind] : undefined;
        if (!shadow) {
            if (refOf(el.attrs.filter, ['filter'])) {
                notice(
                    'filter',
                    (n) =>
                        `pptx: dropped ${n} ${plural(n, 'filter', 'filters')}: no PowerPoint equivalent`,
                );
            }
            return '';
        }
        const px = s * emuPerPx;
        const blurRad = Math.round(2 * shadow.stdDeviation * px);
        const dist = Math.round(Math.hypot(shadow.dx, shadow.dy) * px);
        let deg = (Math.atan2(shadow.dy, shadow.dx) * 180) / Math.PI;
        if (deg < 0) deg += 360;
        const dir = Math.round(deg * 60000) % 21600000;
        const alpha = Math.max(0, Math.min(100000, Math.round(shadow.opacity * 100000)));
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
        if (turned(ctx.ctm)) {
            // Under rotation or skew a rect is no longer a box: draw its outline.
            const rx = Math.min(number(el.attrs.rx) ?? number(el.attrs.ry) ?? 0, w / 2, h / 2);
            return freeformShape('rect', el, rectSegments(x, y, w, h, rx), ctx);
        }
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

    /** An ellipse (a `circle` has rx = ry): a preset box, or an outline once rotation or skew turns it. */
    const ellipseShape = (el: SvgElement, ctx: Context): ShapeNode | undefined => {
        const isCircle = el.name === 'circle';
        const rx = number(isCircle ? el.attrs.r : el.attrs.rx);
        const ry = isCircle ? rx : number(el.attrs.ry);
        if (rx === undefined || ry === undefined || rx <= 0 || ry <= 0) return undefined;
        const paints = paintsOf(ctx.style);
        if (!paints.fill && !paints.stroke) return undefined;
        const cx = number(el.attrs.cx) ?? 0;
        const cy = number(el.attrs.cy) ?? 0;
        if (turned(ctx.ctm)) {
            return freeformShape(el.name, el, ellipseSegments(cx, cy, rx, ry), ctx);
        }
        const box = boxOf(ctx.ctm, cx - rx, cy - ry, cx + rx, cy + ry);
        const tail = paintXml(el, ctx, paints);
        return {
            kind: 'shape',
            box,
            xml: (id, meta) =>
                spXml(
                    id,
                    `${el.name} ${id}`,
                    `${xfrmXml(box)}<a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom>${tail}`,
                    meta,
                ),
        };
    };

    /** A raster `image` as `p:pic`: its bytes go to the slide through `imageRel`. */
    const imageShape = (el: SvgElement, ctx: Context): ShapeNode | undefined => {
        const href = (el.attrs.href ?? el.attrs['xlink:href'] ?? '').trim();
        const m = /^data:image\/(png|jpe?g|webp);base64,([\s\S]*)$/i.exec(href);
        const kind = m?.[1].toLowerCase();
        if (kind === 'webp') {
            notice(
                'image:webp',
                (n) =>
                    `pptx: dropped ${n} WebP ${plural(n, 'image', 'images')}: PowerPoint and Google Slides do not all read WebP; use PNG or JPEG`,
            );
            return undefined;
        }
        let bytes: Uint8Array | undefined;
        if (m && options.imageRel) {
            try {
                bytes = Uint8Array.from(atob(m[2].replace(/\s+/g, '')), (c) => c.charCodeAt(0));
            } catch {
                bytes = undefined;
            }
        }
        if (!m || !bytes || bytes.length === 0 || !options.imageRel) {
            notice(
                'image:other',
                (n) =>
                    `pptx: dropped ${n} ${plural(n, 'image', 'images')}: only embedded PNG and JPEG data are drawn`,
            );
            return undefined;
        }
        const w = number(el.attrs.width);
        const h = number(el.attrs.height);
        if (w === undefined || h === undefined || w <= 0 || h <= 0) return undefined;
        if (turned(ctx.ctm)) {
            notice(
                'image:turned',
                (n) =>
                    `pptx: dropped ${n} ${plural(n, 'image', 'images')} under rotation or skew: no PowerPoint equivalent`,
            );
            return undefined;
        }
        const x = number(el.attrs.x) ?? 0;
        const y = number(el.attrs.y) ?? 0;
        const box = boxOf(ctx.ctm, x, y, x + w, y + h);
        const rid = options.imageRel(bytes, kind === 'png' ? 'png' : 'jpeg');
        const alpha =
            ctx.style.opacity < 1
                ? `<a:alphaModFix amt="${Math.round(ctx.style.opacity * 100000)}"/>`
                : '';
        const name = el.attrs['data-layer'] === 'logo' ? 'logo' : undefined;
        return {
            kind: 'shape',
            box,
            xml: (id, meta) =>
                `<p:pic><p:nvPicPr>${cNvPr(id, name ?? `image ${id}`, meta)}<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>` +
                `<p:blipFill><a:blip r:embed="${rid}">${alpha}</a:blip><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
                `<p:spPr>${xfrmXml(box)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`,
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

    let clampedLow = 0;
    let clampedHigh = 0;

    /** One styled stretch of a paragraph. */
    interface Run {
        text: string;
        style: Style;
        /** `dx` in px, turned into leading spaces. */
        dx: number;
        /** Superscript/subscript in hundred-thousandths of the font size, 0 for none. */
        baseline: number;
    }

    /** A text box: runs that share a paragraph, anchored at one point. */
    interface Segment {
        x: number;
        y: number;
        style: Style;
        runs: Run[];
    }

    const first = (v: string | undefined): number | undefined =>
        number(v?.trim().split(/[\s,]+/)[0]);

    /**
     * A `text`'s segments. A `tspan` with an absolute `x` or `y` starts a new
     * text box at its own anchor; every other `tspan` is a run in the current
     * paragraph with its own style (Design: Styled runs).
     */
    const segmentsOf = (el: SvgElement, style: Style): Segment[] => {
        const segments: Segment[] = [];
        let cur: Segment = {
            x: first(el.attrs.x) ?? 0,
            y: first(el.attrs.y) ?? 0,
            style,
            runs: [],
        };
        segments.push(cur);
        const visit = (node: SvgElement, st: Style, parentFs: number): void => {
            for (const child of node.children) {
                if (typeof child === 'string') {
                    cur.runs.push({ text: child, style: st, dx: 0, baseline: 0 });
                    continue;
                }
                if (child.name !== 'tspan') continue;
                const sub = inherit(st, child.attrs);
                if (child.attrs.x !== undefined || child.attrs.y !== undefined) {
                    cur = {
                        x: first(child.attrs.x) ?? cur.x,
                        y: first(child.attrs.y) ?? cur.y,
                        style: sub,
                        runs: [],
                    };
                    segments.push(cur);
                    visit(child, sub, sub.fontSize);
                    continue;
                }
                const dy = first(child.attrs.dy) ?? 0;
                const dx = first(child.attrs.dx) ?? 0;
                const at = cur.runs.length;
                visit(child, sub, sub.fontSize);
                // dx and dy belong to the tspan's first run.
                if (cur.runs.length > at) {
                    cur.runs[at].dx = dx;
                    cur.runs[at].baseline =
                        dy !== 0 && parentFs > 0 ? Math.round((-dy / parentFs) * 100000) : 0;
                }
            }
        };
        visit(el, style, style.fontSize);
        return segments;
    };

    /**
     * `runs` cut to the characters whose advance lies fully inside `clip`, or
     * undefined when all of them do. `x` is where the first kept character
     * starts; the text is laid out from `bx` under `anchor` first.
     */
    const clipRuns = (
        runs: Run[],
        bx: number,
        anchor: Style['textAnchor'],
        scale: number,
        clip: { x0: number; x1: number },
    ): { runs: Run[]; x: number } | undefined => {
        const chars: { run: Run; ch: string; start: number; end: number }[] = [];
        let total = 0;
        for (const run of runs) {
            for (const ch of run.text) {
                const adv = fontTextWidth(
                    ch,
                    run.style.fontSize * scale,
                    run.style.fontWeight >= 600,
                    run.style.mono,
                );
                chars.push({ run, ch, start: total, end: total + adv });
                total += adv;
            }
        }
        const origin = anchor === 'middle' ? bx - total / 2 : anchor === 'end' ? bx - total : bx;
        let lo = 0;
        let hi = chars.length;
        while (lo < hi && origin + chars[lo].start < clip.x0 - CLIP_EPSILON) lo++;
        while (hi > lo && origin + chars[hi - 1].end > clip.x1 + CLIP_EPSILON) hi--;
        if (lo === 0 && hi === chars.length) return undefined;
        // A combining mark whose base was dropped is not left behind.
        while (lo > 0 && lo < hi && chars[lo].end === chars[lo].start) lo++;
        if (lo >= hi) return { runs: [], x: bx };
        const kept: Run[] = [];
        let source: Run | undefined;
        for (const c of chars.slice(lo, hi)) {
            if (c.run === source) kept[kept.length - 1].text += c.ch;
            else kept.push({ ...c.run, text: c.ch });
            source = c.run;
        }
        return { runs: kept, x: origin + chars[lo].start };
    };

    const textShapes = (el: SvgElement, ctx: Context): ShapeNode[] => {
        const out: ShapeNode[] = [];
        if (turned(ctx.ctm)) {
            notice(
                'text:turned',
                (n) =>
                    `pptx: dropped ${n} <text> ${plural(n, 'element', 'elements')} under rotation or skew: no PowerPoint equivalent`,
            );
            return out;
        }
        const s = scaleOf(ctx.ctm);
        /** A run's `sz` in hundredths of a point, clamped, and which bound clamped it. */
        const runSz = (run: Run): { sz: number; clamp?: 'low' | 'high' } => {
            let sz = Math.round((run.style.fontSize * s * emuPerPx) / 127);
            let clamp: 'low' | 'high' | undefined;
            if (sz < MIN_FONT_HUNDREDTHS) {
                sz = MIN_FONT_HUNDREDTHS;
                clamp = 'low';
            } else if (sz > MAX_FONT_HUNDREDTHS) {
                sz = MAX_FONT_HUNDREDTHS;
                clamp = 'high';
            }
            // Office apps draw a shifted run at about 60 % of its size
            // (LibreOffice 58 %, PowerPoint about two thirds), so a bare
            // 8 px footnote number came out unreadable; scale it back up.
            if (run.baseline !== 0) {
                sz = Math.min(MAX_FONT_HUNDREDTHS, Math.round(sz * SHIFTED_RUN_SCALE));
            }
            return { sz, clamp };
        };
        for (const seg of segmentsOf(el, ctx.style)) {
            // SVG's default whitespace: tabs and newlines to spaces, runs of
            // spaces collapse (across run boundaries), the ends are trimmed.
            let runs: Run[] = [];
            let prevSpace = true; // trims the start
            for (const run of seg.runs) {
                let t = stripIllegalXml(run.text)
                    .replace(/[\t\n\r]/g, ' ')
                    .replace(/ +/g, ' ');
                if (prevSpace && t.startsWith(' ')) t = t.slice(1);
                if (t === '') continue;
                prevSpace = t.endsWith(' ');
                runs.push({ ...run, text: t });
            }
            const last = runs[runs.length - 1];
            if (last) last.text = last.text.replace(/ $/, '');
            if (last && last.text === '') runs.pop();
            if (runs.length === 0) continue;
            for (const run of runs) {
                if (run.dx > 0) {
                    const n = Math.max(1, Math.round(run.dx / (0.278 * run.style.fontSize)));
                    run.text = ' '.repeat(n) + run.text;
                }
            }

            const fs = seg.style.fontSize * s;
            if (!(fs > 0)) continue;
            let [bx, by] = apply(ctx.ctm, seg.x, seg.y);
            let anchor = seg.style.textAnchor;
            if (ctx.clip) {
                // No text clipping in PowerPoint: keep the whole characters
                // that fit, no ellipsis, and start the text where the first
                // kept character does.
                const clipped = clipRuns(runs, bx, anchor, s, ctx.clip);
                if (clipped) {
                    if (clipped.runs.length === 0) continue;
                    runs = clipped.runs;
                    bx = clipped.x;
                    anchor = 'start';
                }
            }
            // The real width in the font the run names, at the size it is
            // written (clamped, and a shifted run unshrunk so the box errs
            // wide), with slack: Google Slides wraps at the box edge whatever
            // `wrap` says.
            const width =
                runs.reduce(
                    (w, r) =>
                        w +
                        fontTextWidth(
                            r.text,
                            (runSz(r).sz * 127) / emuPerPx,
                            r.style.fontWeight >= 600,
                            r.style.mono,
                        ),
                    0,
                ) * WRAP_SLACK;
            const left = anchor === 'middle' ? bx - width / 2 : anchor === 'end' ? bx - width : bx;
            const algn = anchor === 'middle' ? 'ctr' : anchor === 'end' ? 'r' : 'l';
            const top = by - ASCENT_EM * fs;
            const box: Box = {
                x: X(left),
                y: Y(top),
                cx: X(left + width) - X(left),
                cy: Y(top + LINE_HEIGHT_EM * fs) - Y(top),
            };

            let runsXml = '';
            let low = false;
            let high = false;
            for (const run of runs) {
                const fill = parsePaint(run.style.fill);
                if (!fill) continue;
                const { sz, clamp } = runSz(run);
                if (clamp === 'low') low = true;
                if (clamp === 'high') high = true;
                const attrs =
                    `sz="${sz}"${run.style.fontWeight >= 600 ? ' b="1"' : ''}` +
                    `${run.style.italic ? ' i="1"' : ''}` +
                    `${run.baseline !== 0 ? ` baseline="${run.baseline}"` : ''}`;
                const face = run.style.mono ? 'Courier New' : 'Arial';
                runsXml +=
                    `<a:r><a:rPr ${attrs}><a:solidFill>${color(fill.rgb, run.style.fillOpacity * run.style.opacity * fill.alpha)}</a:solidFill>` +
                    `<a:latin typeface="${face}"/></a:rPr><a:t>${escapeXml(run.text)}</a:t></a:r>`;
            }
            if (runsXml === '') continue;
            if (low) clampedLow++;
            if (high) clampedHigh++;
            out.push({
                kind: 'shape',
                box,
                xml: (id, meta) =>
                    `<p:sp><p:nvSpPr>${cNvPr(id, `text ${id}`, meta)}<p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>` +
                    `<p:spPr>${xfrmXml(box)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></p:spPr>` +
                    '<p:txBody><a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t" rtlCol="0"><a:noAutofit/></a:bodyPr>' +
                    `<a:lstStyle/><a:p><a:pPr algn="${algn}"/>${runsXml}</a:p></p:txBody></p:sp>`,
            });
        }
        return out;
    };

    // ---- The walk ----

    /**
     * Whether a shape's box lies wholly inside a caption clip. PowerPoint has
     * no clipping, so a non-text shape the clip would slice is dropped whole.
     */
    const insideClip = (box: Box, clip: { x0: number; x1: number }): boolean => {
        const slack = CLIP_EPSILON * emuPerPx;
        return box.x >= X(clip.x0) - slack && box.x + box.cx <= X(clip.x1) + slack;
    };

    /** The `clipPath` elements a `caption-clip` group has consumed: skipped silently. */
    const handledClipPaths = new Set<SvgElement>();

    /**
     * The visible x range of a `g` clipped by `clip-path="url(#ID)"` when its
     * `clipPath` child ID holds one plain `rect`: the rect's x extent through
     * `ctm`, the space a text's anchor is in. Anything else is not handled.
     */
    const captionClip = (
        el: SvgElement,
        ctm: Matrix,
    ): { x0: number; x1: number; clipPath: SvgElement } | undefined => {
        if (el.name !== 'g' || el.attrs['data-layer'] !== 'caption-clip' || turned(ctm)) {
            return undefined;
        }
        const id = /^\s*url\(\s*#([^)\s]+)\s*\)\s*$/.exec(el.attrs['clip-path'] ?? '')?.[1];
        if (id === undefined) return undefined;
        const clipPath = el.children.find(
            (c): c is SvgElement =>
                typeof c !== 'string' && c.name === 'clipPath' && c.attrs.id === id,
        );
        if (!clipPath || clipPath.attrs.transform !== undefined) return undefined;
        const shapes = clipPath.children.filter((c): c is SvgElement => typeof c !== 'string');
        if (shapes.length !== 1 || shapes[0].name !== 'rect' || shapes[0].attrs.transform) {
            return undefined;
        }
        const rect = shapes[0];
        const x = number(rect.attrs.x) ?? 0;
        const w = number(rect.attrs.width);
        if (w === undefined || !(w > 0)) return undefined;
        const [a] = apply(ctm, x, 0);
        const [b] = apply(ctm, x + w, 0);
        return { x0: Math.min(a, b), x1: Math.max(a, b), clipPath };
    };

    const walk = (el: SvgElement, parent: Context, out: TreeNode[]): void => {
        const name = el.name;
        if (SILENT.has(name) || handledClipPaths.has(el)) return;
        // The renderer's shadow copies: the shape after them carries the shadow.
        if (name === 'g' && el.attrs['data-layer'] === 'shadow') return;

        let ctm = parent.ctm;
        if (el.attrs.transform !== undefined) {
            const t = parseTransform(el.attrs.transform, parent.nested === true);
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
            link: parent.link,
            descr: parent.descr,
            viewport: parent.viewport,
            nested: parent.nested,
            clip: parent.clip,
        };

        // A caption clipped at a cut line: its text is cut at the last whole
        // character that fits (see textShapes), and a non-text shape (an icon,
        // the status dot) the clip would slice is dropped whole, since
        // PowerPoint cannot clip a shape either.
        const caption = captionClip(el, ctm);
        if (caption) {
            handledClipPaths.add(caption.clipPath);
            ctx.clip = {
                x0: Math.max(caption.x0, parent.clip?.x0 ?? Number.NEGATIVE_INFINITY),
                x1: Math.min(caption.x1, parent.clip?.x1 ?? Number.POSITIVE_INFINITY),
            };
        }

        // Clipping and masking have no DrawingML form; the content is drawn unclipped.
        for (const [attr, label] of [
            ['clip-path', 'clipPath'],
            ['mask', 'mask'],
        ] as const) {
            if (attr === 'clip-path' && caption) continue;
            if (/^\s*url\(/.test(el.attrs[attr] ?? '')) {
                notice(
                    label,
                    (n) =>
                        `pptx: ignored ${n} ${label} ${plural(n, 'reference', 'references')}: no PowerPoint equivalent`,
                );
            }
        }

        /** The cNvPr extras for a shape made under `ctx`; a link's rId is handed out on first use. */
        const metaOf = (): Meta => {
            const meta: Meta = {};
            if (ctx.descr) meta.descr = ctx.descr;
            if (ctx.link && options.linkRel) {
                ctx.link.rid ??= options.linkRel(ctx.link.url);
                meta.rid = ctx.link.rid;
            }
            return meta;
        };

        const titleOf = (): string | undefined => {
            const title = el.children.find(
                (c): c is SvgElement => typeof c !== 'string' && c.name === 'title',
            );
            if (!title) return undefined;
            const text = stripIllegalXml(plainText(title)).replace(/\s+/g, ' ').trim();
            return text === '' ? undefined : text;
        };

        let nodes: TreeNode[] = [];
        switch (name) {
            case 'a': {
                const href = el.attrs.href ?? el.attrs['xlink:href'];
                if (href !== undefined && href.trim() !== '') {
                    // The same `a` element hands one rId to every shape inside it.
                    ctx.link = { url: href.trim() };
                }
                for (const child of el.children) {
                    if (typeof child !== 'string') walk(child, ctx, out);
                }
                return;
            }
            case 'g': {
                const dataId = el.attrs['data-id'];
                const title = titleOf();
                if (dataId === undefined) {
                    if (title !== undefined) ctx.descr = title;
                    for (const child of el.children) {
                        if (typeof child !== 'string') walk(child, ctx, out);
                    }
                } else {
                    const group: GroupNode = {
                        kind: 'group',
                        name: stripIllegalXml(`${ctx.layer ?? 'group'}:${dataId}`),
                        children: [],
                    };
                    // The group carries the alt text; its children don't repeat it.
                    ctx.descr = title ?? ctx.descr;
                    group.meta = metaOf();
                    ctx.descr = undefined;
                    for (const child of el.children) {
                        if (typeof child !== 'string') walk(child, ctx, group.children);
                    }
                    out.push(group);
                }
                return;
            }
            case 'svg': {
                // A nested svg is a viewport: x/y/width/height place it, viewBox
                // and preserveAspectRatio scale its content, baked into the CTM.
                const vp = parent.viewport;
                const x = lengthOf(el.attrs.x, vp.width) ?? 0;
                const y = lengthOf(el.attrs.y, vp.height) ?? 0;
                const w = lengthOf(el.attrs.width, vp.width) ?? vp.width;
                const h = lengthOf(el.attrs.height, vp.height) ?? vp.height;
                if (!(w > 0 && h > 0)) return;
                let m: Matrix = [1, 0, 0, 1, x, y];
                ctx.viewport = { width: w, height: h };
                const vb = parseViewBox(el.attrs.viewBox);
                if (vb) {
                    m = multiply(m, viewBoxMatrix(vb, w, h, el.attrs.preserveAspectRatio));
                    ctx.viewport = { width: vb.width, height: vb.height };
                }
                ctx.ctm = multiply(ctm, m);
                if (parent.nested) {
                    // An svg inside an icon or logo is only a coordinate system.
                    for (const child of el.children) {
                        if (typeof child !== 'string') walk(child, ctx, out);
                    }
                    return;
                }
                // An icon is one thing: whole inside the clip or not drawn. Judged by
                // its viewport, before any child is walked, so a dropped icon takes
                // no link relationship with it.
                if (ctx.clip && !insideClip(boxOf(ctm, x, y, x + w, y + h), ctx.clip)) return;
                ctx.nested = true;
                const isLogo = el.attrs['data-layer'] === 'logo';
                const group: GroupNode = {
                    kind: 'group',
                    name: isLogo ? 'logo' : stripIllegalXml(`${ctx.layer ?? 'group'}:icon`),
                    children: [],
                };
                // Icons are decorative (aria-hidden) and a logo is no titled group: no alt text.
                ctx.descr = undefined;
                group.meta = metaOf();
                for (const child of el.children) {
                    if (typeof child !== 'string') walk(child, ctx, group.children);
                }
                out.push(group);
                return;
            }
            case 'image': {
                const node = imageShape(el, ctx);
                if (node) nodes = [node];
                break;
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
            case 'circle':
            case 'ellipse': {
                const node = ellipseShape(el, ctx);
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
            case 'polyline': {
                const node = freeformShape(
                    'polyline',
                    el,
                    pointsToSegments(parsePoints(el.attrs.points ?? ''), false),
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
            if (node.kind === 'shape') {
                // Text keeps its whole-characters rule; the shapes of an icon go with their group.
                if (ctx.clip && name !== 'text' && !ctx.nested && !insideClip(node.box, ctx.clip)) {
                    continue;
                }
                node.meta = metaOf();
            }
            out.push(node);
        }
    };

    // The root: viewBox to viewport (identity for the renderer's own output),
    // then the first drawn root element, if it is a rect that covers the canvas, is the background.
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
        viewport: viewBox ? { width: viewBox.width, height: viewBox.height } : size,
    };

    const tree: TreeNode[] = [];
    let background: string | undefined;
    let backgroundChecked = false;
    for (const child of root.children) {
        if (typeof child === 'string') continue;
        // Only the first drawn element can be the background, so a render
        // with none (`--background none`) never takes a later canvas-sized
        // rect for it.
        if (!backgroundChecked && !NON_DRAWING.has(child.name)) {
            backgroundChecked = true;
            const covers =
                Math.abs(number(child.attrs.x) ?? 0) < 0.5 &&
                Math.abs(number(child.attrs.y) ?? 0) < 0.5 &&
                (number(child.attrs.width) ?? 0) >= size.width - 0.5 &&
                (number(child.attrs.height) ?? 0) >= size.height - 0.5;
            if (child.name === 'rect' && covers) {
                const style = inherit(rootCtx.style, child.attrs);
                const ink = parsePaint(style.fill);
                const shape = rectShape(child, { ...rootCtx, style }, () => 'background');
                if (shape) tree.push(shape);
                // A translucent background has no solid color to set the slide to.
                background = ink && ink.alpha === 1 ? ink.rgb : undefined;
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
