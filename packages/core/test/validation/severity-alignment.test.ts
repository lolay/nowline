// Diagnostic severity alignment (specs/dsl.md § Diagnostic severity): the
// codes below are warnings, and a list of references drops a bad term with a
// warning only while a good one remains.
import { describe, expect, it } from 'vitest';
import { isItemDeclaration } from '../../src/generated/ast.js';
import { breakStatus, breaksOf } from '../../src/language/breaks.js';
import { usableLocale } from '../../src/language/value-tables.js';
import { parse } from '../helpers.js';

type Coded = { code?: string };
const sev = async (source: string): Promise<string[]> => {
    const r = await parse(source);
    return r.diagnostics.map(
        (d) => `${d.severity === 1 ? 'error' : 'warning'} ${(d.data as Coded | undefined)?.code}`,
    );
};
const HEAD = 'nowline v1\nroadmap r "R" start:2026-01-05\nperson sam "Sam"\n';

describe('warnings that drop the offending term', () => {
    it.each([
        [
            'NL.E1106',
            `${HEAD}anchor k date:2026-01-05\nwave w1\nwave w2 after:[k, a]\nswimlane s\n  item a duration:1w wave:w1\n`,
        ],
        [
            'NL.E0803',
            'nowline v1\nconfig\nstyle st\n  bgg: red\nroadmap r "R" start:2026-01-05\nswimlane s\n  item a duration:1w\n',
        ],
        [
            'NL.E0905',
            'nowline v1\nconfig\nnon-working n every:[sat, sat]\nroadmap r "R" start:2026-01-05\nswimlane s\n  item a duration:1w\n',
        ],
        ['NL.E0804', `${HEAD}swimlane s\n  item a duration:1w bg:red\n`],
        ['NL.E0413', `${HEAD}swimlane s\n  item a duration:1w after:2025-12-01\n`],
        ['NL.E0408', `${HEAD}swimlane s\n  item a duration:1w after:[]\n`],
        [
            'NL.E1201',
            `${HEAD}swimlane s\n  item a duration:4w\n    break after:1w duration:1w size:2w\n`,
        ],
    ])('%s is a warning', async (code, source) => {
        expect(await sev(source)).toEqual([`warning ${code}`]);
    });

    it('NL.E0104: an invalid locale is a warning, and reads as no locale', async () => {
        expect(
            await sev(
                'nowline v1 locale:englishUS\nroadmap r "R"\nswimlane s\n  item a duration:1w\n',
            ),
        ).toEqual(['warning NL.E0104']);
        expect(usableLocale('englishUS')).toBeUndefined();
        expect(usableLocale('fr-CA')).toBe('fr-CA');
    });
});

describe('a bad term in a list of references', () => {
    it('footnote on:[a, sam] is a warning, on:sam is the error', async () => {
        expect(
            await sev(`${HEAD}footnote f "F" on:[a, sam]\nswimlane s\n  item a duration:1w\n`),
        ).toEqual(['warning NL.W0710']);
        expect(
            await sev(`${HEAD}footnote f "F" on:sam\nswimlane s\n  item a duration:1w\n`),
        ).toEqual(['error NL.E0506']);
    });

    it('break after:[a, sam] is a warning, after:sam is the error', async () => {
        const body = (after: string) =>
            `${HEAD}swimlane s\n  item a duration:1w\n  item b duration:4w\n    break after:${after} duration:1w\n`;
        expect(await sev(body('[a, sam]'))).toEqual(['warning NL.W0711']);
        expect(await sev(body('sam'))).toEqual(['error NL.E1205']);
    });
});

describe('an empty list that unsets a key', () => {
    it('leaves the construct underdetermined: the existing errors fire on their own', async () => {
        expect(await sev(`${HEAD}swimlane s\n  item a size:[]\n`)).toEqual([
            'error NL.E0600',
            'warning NL.E0408',
        ]);
        expect(
            await sev(`${HEAD}footnote f "F" on:[]\nswimlane s\n  item a duration:1w\n`),
        ).toEqual(['error NL.E0505', 'warning NL.E0408']);
    });
});

describe('breakStatus', () => {
    it('a break with only the NL.E1201 warning is not errored; a dropped list term is reported', async () => {
        const { ast } = await parse(
            `${HEAD}swimlane s\n  item a duration:1w\n  item b duration:4w\n    break after:[a, sam] duration:1w size:2w\n`,
        );
        const walk = (nodes: unknown[]): unknown[] =>
            nodes.flatMap((n) => [
                n,
                ...walk(((n as { children?: unknown[] }).children as unknown[]) ?? []),
            ]);
        const lane = ast.roadmapEntries.find(
            (e) => e.$type === 'SwimlaneDeclaration',
        ) as unknown as {
            content: unknown[];
        };
        const item = walk(lane.content).find(
            (n) => isItemDeclaration(n as never) && (n as { name?: string }).name === 'b',
        ) as never;
        const lookup = (id: string) =>
            (ast.roadmapEntries as unknown as Array<{ name?: string }>).find(
                (e) => e.name === id,
            ) as never;
        const status = breakStatus(
            item,
            { ids: new Map(), names: [], waveOf: new WeakMap() },
            lookup,
        );
        expect(status.errored.size).toBe(0);
        const [brk] = breaksOf(item);
        expect([...(status.ignored.get(brk) ?? [])]).toEqual(['sam']);
    });
});
