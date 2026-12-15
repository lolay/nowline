// SVG path data to absolute move/line/cubic segments, and those segments to a
// DrawingML `a:custGeom`.
//
// Spec: specs/pptx-export.md § Design > Paths. The parser handles every
// command (`MmLlHhVvCcSsQqTtAaZz`), implicit repeats, compact numbers and
// packed arc flags. Quadratics are raised to cubics exactly and arcs are split
// into cubics of at most 90 degrees (SVG 1.1 appendix F.6.5), so the output
// only ever holds `moveTo`, `lnTo`, `cubicBezTo` and `close`, the forms every
// consumer supports.

export type Seg =
    | { t: 'M' | 'L'; x: number; y: number }
    | { t: 'C'; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
    | { t: 'Z' };

const NUMBER = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/y;

class Scanner {
    i = 0;
    constructor(readonly s: string) {}

    skipSpace(): void {
        while (this.i < this.s.length && /\s/.test(this.s[this.i])) this.i++;
    }

    /** Whitespace and at most one comma, between arguments. */
    skipSeparator(): void {
        this.skipSpace();
        if (this.s[this.i] === ',') {
            this.i++;
            this.skipSpace();
        }
    }

    atEnd(): boolean {
        this.skipSpace();
        return this.i >= this.s.length;
    }

    number(): number | undefined {
        this.skipSeparator();
        NUMBER.lastIndex = this.i;
        const m = NUMBER.exec(this.s);
        if (!m) return undefined;
        this.i = NUMBER.lastIndex;
        return Number.parseFloat(m[0]);
    }

    /** An arc flag: one `0` or `1` character, which may be packed against the next. */
    flag(): 0 | 1 | undefined {
        this.skipSeparator();
        const ch = this.s[this.i];
        if (ch !== '0' && ch !== '1') return undefined;
        this.i++;
        return ch === '1' ? 1 : 0;
    }

    command(): string | undefined {
        this.skipSpace();
        const ch = this.s[this.i];
        if (ch !== undefined && /[MmLlHhVvCcSsQqTtAaZz]/.test(ch)) {
            this.i++;
            return ch;
        }
        return undefined;
    }
}

function angle(ux: number, uy: number, vx: number, vy: number): number {
    const sign = ux * vy - uy * vx < 0 ? -1 : 1;
    const dot = ux * vx + uy * vy;
    const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    return sign * Math.acos(Math.max(-1, Math.min(1, dot / len)));
}

/** One elliptical arc as cubic segments (SVG 1.1 appendix F.6.5). */
export function arcToSegments(
    x0: number,
    y0: number,
    rxIn: number,
    ryIn: number,
    rotationDeg: number,
    largeArc: number,
    sweep: number,
    x: number,
    y: number,
): Seg[] {
    if (x0 === x && y0 === y) return [];
    let rx = Math.abs(rxIn);
    let ry = Math.abs(ryIn);
    if (rx === 0 || ry === 0) return [{ t: 'L', x, y }];
    const phi = (rotationDeg * Math.PI) / 180;
    const cosPhi = Math.cos(phi);
    const sinPhi = Math.sin(phi);
    const dx2 = (x0 - x) / 2;
    const dy2 = (y0 - y) / 2;
    const x1p = cosPhi * dx2 + sinPhi * dy2;
    const y1p = -sinPhi * dx2 + cosPhi * dy2;
    const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
    if (lambda > 1) {
        const scale = Math.sqrt(lambda);
        rx *= scale;
        ry *= scale;
    }
    const rx2 = rx * rx;
    const ry2 = ry * ry;
    const denom = rx2 * y1p * y1p + ry2 * x1p * x1p;
    const sign = largeArc === sweep ? -1 : 1;
    const coef = denom === 0 ? 0 : sign * Math.sqrt(Math.max(0, (rx2 * ry2 - denom) / denom));
    const cxp = (coef * rx * y1p) / ry;
    const cyp = (-coef * ry * x1p) / rx;
    const cx = cosPhi * cxp - sinPhi * cyp + (x0 + x) / 2;
    const cy = sinPhi * cxp + cosPhi * cyp + (y0 + y) / 2;
    const theta1 = angle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
    let delta = angle((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
    if (!sweep && delta > 0) delta -= 2 * Math.PI;
    else if (sweep && delta < 0) delta += 2 * Math.PI;

    const n = Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 2) - 1e-9));
    const step = delta / n;
    const handle = (4 / 3) * Math.tan(step / 4);
    const toPoint = (px: number, py: number): [number, number] => [
        cx + rx * cosPhi * px - ry * sinPhi * py,
        cy + rx * sinPhi * px + ry * cosPhi * py,
    ];
    const out: Seg[] = [];
    for (let k = 0; k < n; k++) {
        const a1 = theta1 + k * step;
        const a2 = a1 + step;
        const [c1x, c1y] = toPoint(
            Math.cos(a1) - handle * Math.sin(a1),
            Math.sin(a1) + handle * Math.cos(a1),
        );
        const [c2x, c2y] = toPoint(
            Math.cos(a2) + handle * Math.sin(a2),
            Math.sin(a2) - handle * Math.cos(a2),
        );
        const [ex, ey] = k === n - 1 ? [x, y] : toPoint(Math.cos(a2), Math.sin(a2));
        out.push({ t: 'C', x1: c1x, y1: c1y, x2: c2x, y2: c2y, x: ex, y: ey });
    }
    return out;
}

/**
 * Parse path data into absolute segments. On malformed data the segments read
 * so far are kept (SVG's own error handling), so the result may be empty.
 */
export function parsePathData(d: string): Seg[] {
    const sc = new Scanner(d);
    const out: Seg[] = [];
    let cmd = '';
    let cx = 0;
    let cy = 0;
    let startX = 0;
    let startY = 0;
    // The last control point, for S and T reflection.
    let lastCubic: [number, number] | undefined;
    let lastQuad: [number, number] | undefined;
    let needMove = false;

    const nums = (count: number): number[] | undefined => {
        const v: number[] = [];
        for (let k = 0; k < count; k++) {
            const n = sc.number();
            if (n === undefined) return undefined;
            v.push(n);
        }
        return v;
    };

    for (;;) {
        if (sc.atEnd()) break;
        const next = sc.command();
        if (next !== undefined) cmd = next;
        else if (cmd === '' || cmd === 'Z' || cmd === 'z') break;
        const rel = cmd === cmd.toLowerCase();
        const upper = cmd.toUpperCase();
        // Path data must open with a moveto; otherwise nothing renders.
        if (out.length === 0 && upper !== 'M') break;
        const ox = rel ? cx : 0;
        const oy = rel ? cy : 0;

        if (upper === 'Z') {
            out.push({ t: 'Z' });
            cx = startX;
            cy = startY;
            lastCubic = lastQuad = undefined;
            needMove = true;
            continue;
        }
        // A drawing command after `Z` starts a new subpath at the old start.
        if (upper !== 'M' && needMove) {
            out.push({ t: 'M', x: cx, y: cy });
            startX = cx;
            startY = cy;
            needMove = false;
        }

        if (upper === 'M') {
            const v = nums(2);
            if (!v) break;
            cx = ox + v[0];
            cy = oy + v[1];
            startX = cx;
            startY = cy;
            needMove = false;
            out.push({ t: 'M', x: cx, y: cy });
            cmd = rel ? 'l' : 'L'; // further pairs are implicit lineto
            lastCubic = lastQuad = undefined;
        } else if (upper === 'L') {
            const v = nums(2);
            if (!v) break;
            cx = ox + v[0];
            cy = oy + v[1];
            out.push({ t: 'L', x: cx, y: cy });
            lastCubic = lastQuad = undefined;
        } else if (upper === 'H') {
            const v = nums(1);
            if (!v) break;
            cx = ox + v[0];
            out.push({ t: 'L', x: cx, y: cy });
            lastCubic = lastQuad = undefined;
        } else if (upper === 'V') {
            const v = nums(1);
            if (!v) break;
            cy = oy + v[0];
            out.push({ t: 'L', x: cx, y: cy });
            lastCubic = lastQuad = undefined;
        } else if (upper === 'C' || upper === 'S') {
            let x1: number;
            let y1: number;
            let v: number[] | undefined;
            if (upper === 'C') {
                v = nums(6);
                if (!v) break;
                x1 = ox + v[0];
                y1 = oy + v[1];
                v = v.slice(2);
            } else {
                v = nums(4);
                if (!v) break;
                x1 = lastCubic ? 2 * cx - lastCubic[0] : cx;
                y1 = lastCubic ? 2 * cy - lastCubic[1] : cy;
            }
            const x2 = ox + v[0];
            const y2 = oy + v[1];
            const x = ox + v[2];
            const y = oy + v[3];
            out.push({ t: 'C', x1, y1, x2, y2, x, y });
            lastCubic = [x2, y2];
            lastQuad = undefined;
            cx = x;
            cy = y;
        } else if (upper === 'Q' || upper === 'T') {
            let qx: number;
            let qy: number;
            let v: number[] | undefined;
            if (upper === 'Q') {
                v = nums(4);
                if (!v) break;
                qx = ox + v[0];
                qy = oy + v[1];
                v = v.slice(2);
            } else {
                v = nums(2);
                if (!v) break;
                qx = lastQuad ? 2 * cx - lastQuad[0] : cx;
                qy = lastQuad ? 2 * cy - lastQuad[1] : cy;
            }
            const x = ox + v[0];
            const y = oy + v[1];
            // Quadratic to cubic, exactly: c1 = p0 + 2/3 (q - p0), c2 = p + 2/3 (q - p).
            out.push({
                t: 'C',
                x1: cx + ((qx - cx) * 2) / 3,
                y1: cy + ((qy - cy) * 2) / 3,
                x2: x + ((qx - x) * 2) / 3,
                y2: y + ((qy - y) * 2) / 3,
                x,
                y,
            });
            lastQuad = [qx, qy];
            lastCubic = undefined;
            cx = x;
            cy = y;
        } else if (upper === 'A') {
            const rx = sc.number();
            const ry = sc.number();
            const rot = sc.number();
            const fa = sc.flag();
            const fs = sc.flag();
            const x = sc.number();
            const y = sc.number();
            if (
                rx === undefined ||
                ry === undefined ||
                rot === undefined ||
                fa === undefined ||
                fs === undefined ||
                x === undefined ||
                y === undefined
            ) {
                break;
            }
            const ex = ox + x;
            const ey = oy + y;
            out.push(...arcToSegments(cx, cy, rx, ry, rot, fa, fs, ex, ey));
            cx = ex;
            cy = ey;
            lastCubic = lastQuad = undefined;
        }
    }
    return out;
}

/** Segments for a polygon (closed) or polyline (open) through `points`. */
export function pointsToSegments(points: ReadonlyArray<[number, number]>, close: boolean): Seg[] {
    if (points.length < 2) return [];
    const out: Seg[] = points.map(([x, y], i): Seg => ({ t: i === 0 ? 'M' : 'L', x, y }));
    if (close) out.push({ t: 'Z' });
    return out;
}

/** Parse an SVG `points` list into pairs; an odd trailing number is dropped. */
export function parsePoints(value: string): Array<[number, number]> {
    const nums = value.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g)?.map(Number) ?? [];
    const out: Array<[number, number]> = [];
    for (let i = 0; i + 1 < nums.length; i += 2) out.push([nums[i], nums[i + 1]]);
    return out;
}

export interface CustomGeometry {
    /** Box around every anchor and control point, in the caller's EMU. */
    x: number;
    y: number;
    cx: number;
    cy: number;
    /** `<a:custGeom>…</a:custGeom>`, its points relative to (x, y). */
    xml: string;
}

/**
 * `a:custGeom` for `segs`, one `a:path` with a `moveTo` per subpath. `map`
 * takes a point of the segments' own space to absolute integer EMU. The path's
 * `w`/`h` equal the shape's `ext` (at least 1: a horizontal arrow has zero
 * height, and a zero `h` divides by zero in consumers), so path units are EMU.
 * Returns undefined when the segments draw nothing.
 */
export function customGeometry(
    segs: readonly Seg[],
    map: (x: number, y: number) => [number, number],
): CustomGeometry | undefined {
    if (!segs.some((s) => s.t === 'L' || s.t === 'C')) return undefined;
    const pts: Array<[number, number]> = [];
    const mapped: Array<Array<[number, number]>> = segs.map((s) => {
        let list: Array<[number, number]>;
        if (s.t === 'Z') list = [];
        else if (s.t === 'C') list = [map(s.x1, s.y1), map(s.x2, s.y2), map(s.x, s.y)];
        else list = [map(s.x, s.y)];
        pts.push(...list);
        return list;
    });
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const [px, py] of pts) {
        minX = Math.min(minX, px);
        minY = Math.min(minY, py);
        maxX = Math.max(maxX, px);
        maxY = Math.max(maxY, py);
    }
    const cx = Math.max(1, maxX - minX);
    const cy = Math.max(1, maxY - minY);
    const pt = ([px, py]: [number, number]): string => `<a:pt x="${px - minX}" y="${py - minY}"/>`;
    let body = '';
    segs.forEach((s, i) => {
        const list = mapped[i];
        if (s.t === 'M') body += `<a:moveTo>${pt(list[0])}</a:moveTo>`;
        else if (s.t === 'L') body += `<a:lnTo>${pt(list[0])}</a:lnTo>`;
        else if (s.t === 'C') body += `<a:cubicBezTo>${list.map(pt).join('')}</a:cubicBezTo>`;
        else body += '<a:close/>';
    });
    return {
        x: minX,
        y: minY,
        cx,
        cy,
        xml:
            '<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="l" t="t" r="r" b="b"/>' +
            `<a:pathLst><a:path w="${cx}" h="${cy}">${body}</a:path></a:pathLst></a:custGeom>`,
    };
}
