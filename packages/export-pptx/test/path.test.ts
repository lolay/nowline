import { describe, expect, it } from 'vitest';
import {
    arcToSegments,
    customGeometry,
    parsePathData,
    parsePoints,
    pointsToSegments,
    type Seg,
} from '../src/path.js';

const close = (a: number, b: number, eps = 1e-9): void => {
    expect(Math.abs(a - b)).toBeLessThan(eps);
};

function ends(segs: Seg[]): Array<[string, number?, number?]> {
    return segs.map((s) => (s.t === 'Z' ? ['Z'] : [s.t, s.x, s.y]));
}

describe('parsePathData', () => {
    it('reads absolute M L H V Z and a lower-case z', () => {
        expect(ends(parsePathData('M 1 2 L 3 4 H 9 V 8 Z'))).toEqual([
            ['M', 1, 2],
            ['L', 3, 4],
            ['L', 9, 4],
            ['L', 9, 8],
            ['Z'],
        ]);
        expect(parsePathData('M0 0L1 1z').at(-1)).toEqual({ t: 'Z' });
    });

    it('reads relative commands from the current point', () => {
        expect(ends(parsePathData('m 10 10 l 5 0 h 5 v 5 z m 1 1 l 1 1'))).toEqual([
            ['M', 10, 10],
            ['L', 15, 10],
            ['L', 20, 10],
            ['L', 20, 15],
            ['Z'],
            ['M', 11, 11],
            ['L', 12, 12],
        ]);
    });

    it('treats extra pairs after M as lineto, and repeats other commands implicitly', () => {
        expect(ends(parsePathData('M 0 0 10 0 10 10'))).toEqual([
            ['M', 0, 0],
            ['L', 10, 0],
            ['L', 10, 10],
        ]);
        expect(ends(parsePathData('m 1 1 2 0 0 2'))).toEqual([
            ['M', 1, 1],
            ['L', 3, 1],
            ['L', 3, 3],
        ]);
        expect(ends(parsePathData('M0 0 H 5 6 7'))).toEqual([
            ['M', 0, 0],
            ['L', 5, 0],
            ['L', 6, 0],
            ['L', 7, 0],
        ]);
    });

    it('reads compact numbers, exponents and commas', () => {
        expect(ends(parsePathData('M-3.48.67-.01,1.17L1e1-2E-1'))).toEqual([
            ['M', -3.48, 0.67],
            ['L', -0.01, 1.17],
            ['L', 10, -0.2],
        ]);
    });

    it('reads cubics, with S reflecting the previous control point', () => {
        const segs = parsePathData('M0 0 C 1 2 3 4 5 6 S 9 8 10 10');
        expect(segs[1]).toEqual({ t: 'C', x1: 1, y1: 2, x2: 3, y2: 4, x: 5, y: 6 });
        expect(segs[2]).toEqual({ t: 'C', x1: 7, y1: 8, x2: 9, y2: 8, x: 10, y: 10 });
        // S with no previous cubic uses the current point.
        expect(parsePathData('M0 0 S 2 2 4 4')[1]).toEqual({
            t: 'C',
            x1: 0,
            y1: 0,
            x2: 2,
            y2: 2,
            x: 4,
            y: 4,
        });
        expect(parsePathData('M1 1 c 1 1 2 2 3 3')[1]).toEqual({
            t: 'C',
            x1: 2,
            y1: 2,
            x2: 3,
            y2: 3,
            x: 4,
            y: 4,
        });
    });

    it('raises Q to a cubic and reflects for T', () => {
        const q = parsePathData('M0 0 Q 3 0 3 3')[1];
        expect(q).toEqual({ t: 'C', x1: 2, y1: 0, x2: 3, y2: 1, x: 3, y: 3 });
        const t = parsePathData('M0 0 Q 3 0 3 3 T 6 6')[2];
        // The reflected control of (3,0) about (3,3) is (3,6).
        expect(t).toEqual({ t: 'C', x1: 3, y1: 5, x2: 4, y2: 6, x: 6, y: 6 });
        const lone = parsePathData('M0 0 T 3 3')[1];
        expect(lone).toEqual({ t: 'C', x1: 0, y1: 0, x2: 1, y2: 1, x: 3, y: 3 });
    });

    it('reads arcs, including flags packed against the next number', () => {
        const packed = parsePathData('M0 10 a10 10 0 011 -10');
        // flags 0 and 1, then the x of the end point
        expect(packed.length).toBeGreaterThan(1);
        const last = packed.at(-1) as { x: number; y: number };
        close(last.x, 1);
        close(last.y, 0);
        const sep = parsePathData('M0 10 A 10 10 0 0 1 10 0');
        expect(sep.at(-1)).toMatchObject({ x: 10, y: 0 });
    });

    it('starts a new subpath at the old start after Z', () => {
        expect(ends(parsePathData('M5 5 L10 5 Z L 20 20'))).toEqual([
            ['M', 5, 5],
            ['L', 10, 5],
            ['Z'],
            ['M', 5, 5],
            ['L', 20, 20],
        ]);
    });

    it('keeps what it read before malformed data, and rejects data without a leading M', () => {
        expect(ends(parsePathData('M0 0 L 5 5 L 7'))).toEqual([
            ['M', 0, 0],
            ['L', 5, 5],
        ]);
        expect(parsePathData('L 1 1')).toEqual([]);
        expect(parsePathData('')).toEqual([]);
        expect(parsePathData('M0 0 Z 5 5')).toEqual([{ t: 'M', x: 0, y: 0 }, { t: 'Z' }]);
    });
});

describe('arcToSegments', () => {
    const point = (s: Seg): [number, number] => {
        if (s.t === 'Z') throw new Error('no point');
        return [s.x, s.y];
    };

    it('draws a quarter circle as one cubic with the 0.5523 handle', () => {
        const segs = arcToSegments(10, 0, 10, 10, 0, 0, 1, 0, 10); // (10,0) -> (0,10), sweep clockwise in y-down
        expect(segs).toHaveLength(1);
        const c = segs[0] as Extract<Seg, { t: 'C' }>;
        close(c.x, 0);
        close(c.y, 10);
        const k = (4 / 3) * Math.tan(Math.PI / 8);
        close(Math.abs(c.x1 - 10), 0);
        close(Math.abs(c.y1 - 10 * k), 0, 1e-9);
        close(Math.abs(c.y2 - 10), 0);
        close(Math.abs(c.x2 - 10 * k), 0, 1e-9);
    });

    it('splits by 90 degrees and ends exactly at the end point', () => {
        expect(arcToSegments(0, 0, 10, 10, 0, 0, 1, 20, 0)).toHaveLength(2);
        expect(arcToSegments(0, 0, 10, 10, 0, 1, 1, 10, 10)).toHaveLength(3); // 270 degrees
        const segs = arcToSegments(0, 0, 10, 10, 0, 0, 1, 20, 0);
        expect(point(segs.at(-1) as Seg)).toEqual([20, 0]);
    });

    it('stays on the circle', () => {
        const segs = arcToSegments(0, 0, 10, 10, 0, 1, 0, 10, 10);
        // Center is (0,10) or (10,0); every anchor is 10 from it.
        let [cx, cy] = [0, 10];
        for (const s of segs) {
            const [x, y] = point(s);
            const d = Math.hypot(x - cx, y - cy);
            if (Math.abs(d - 10) > 1e-6) [cx, cy] = [10, 0];
            close(Math.hypot(x - cx, y - cy), 10, 1e-6);
        }
    });

    it('scales radii up when they are too small, and honors rotation', () => {
        const segs = arcToSegments(0, 0, 1, 1, 0, 0, 1, 20, 0); // radius grows to 10: a half circle
        expect(segs).toHaveLength(2);
        const rotated = arcToSegments(0, 0, 20, 10, 90, 0, 1, 10, 20);
        expect(point(rotated.at(-1) as Seg)).toEqual([10, 20]);
    });

    it('draws a zero radius as a line, and a point arc as nothing', () => {
        expect(arcToSegments(0, 0, 0, 5, 0, 0, 1, 5, 5)).toEqual([{ t: 'L', x: 5, y: 5 }]);
        expect(arcToSegments(3, 3, 5, 5, 0, 0, 1, 3, 3)).toEqual([]);
    });
});

describe('points', () => {
    it('parses a points list with commas, spaces and an odd tail', () => {
        expect(parsePoints('0,0 10,5 20 7 3')).toEqual([
            [0, 0],
            [10, 5],
            [20, 7],
        ]);
    });

    it('builds closed and open segment lists', () => {
        expect(
            pointsToSegments(
                [
                    [0, 0],
                    [1, 1],
                ],
                true,
            ).at(-1),
        ).toEqual({ t: 'Z' });
        expect(
            pointsToSegments(
                [
                    [0, 0],
                    [1, 1],
                ],
                false,
            ),
        ).toHaveLength(2);
        expect(pointsToSegments([[0, 0]], true)).toEqual([]);
    });
});

describe('customGeometry', () => {
    it('returns undefined when nothing is drawn', () => {
        expect(customGeometry([{ t: 'M', x: 0, y: 0 }], (x, y) => [x, y])).toBeUndefined();
    });

    it('boxes the control points too', () => {
        const g = customGeometry(parsePathData('M0 0 C 0 -10 10 -10 10 0'), (x, y) => [
            x * 1000,
            y * 1000,
        ]);
        expect(g).toMatchObject({ x: 0, y: -10000, cx: 10000, cy: 10000 });
    });
});
