// Diagnostic severity alignment (specs/dsl.md § Diagnostic severity): each mistake below is a
// warning, and the output is exactly that of the file without the offending term.
import { existsSync, promises as fs } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { packageRoot, runCliBuilt, withTempDir } from '../helpers.js';

const distEntry = path.join(packageRoot, 'dist', 'index.js');
const describeBuilt = existsSync(distEntry) ? describe : describe.skip;

const NO_LOCALE_ENV = { LC_ALL: '', LC_MESSAGES: '', LANG: '' };

// [what, file with the mistake, the same file without the offending term]
const CASES: Array<[string, string, string]> = [
    [
        'NL.E1106',
        'nowline v1\nroadmap r "R" start:2026-01-05\nanchor kick date:2026-01-05\nwave w1 "W1"\nwave w2 "W2" after:[kick, a]\nswimlane s\n  item a "A" duration:1w wave:w1\n  item b "B" duration:1w wave:w2\n',
        'nowline v1\nroadmap r "R" start:2026-01-05\nanchor kick date:2026-01-05\nwave w1 "W1"\nwave w2 "W2" after:[kick]\nswimlane s\n  item a "A" duration:1w wave:w1\n  item b "B" duration:1w wave:w2\n',
    ],
    [
        'NL.E0905',
        'nowline v1\nconfig\nnon-working long every:[sat, sat]\nroadmap r "R" start:2026-01-05\nswimlane s\n  item a "A" duration:2w\n',
        'nowline v1\nconfig\nnon-working long every:[sat]\nroadmap r "R" start:2026-01-05\nswimlane s\n  item a "A" duration:2w\n',
    ],
    [
        'NL.E0803',
        'nowline v1\nconfig\nstyle loud\n  bg: red\n  bgg: blue\n\nroadmap r "R" start:2026-01-05\nswimlane s\n  item a "A" duration:2w style:loud\n',
        'nowline v1\nconfig\nstyle loud\n  bg: red\n\nroadmap r "R" start:2026-01-05\nswimlane s\n  item a "A" duration:2w style:loud\n',
    ],
    [
        'NL.E0809',
        'nowline v1\nconfig\nsymbol coin unicode:"$" colour:red\nroadmap r "R" start:2026-01-05\nswimlane s\n  item a "A" duration:2w icon:coin\n',
        'nowline v1\nconfig\nsymbol coin unicode:"$"\nroadmap r "R" start:2026-01-05\nswimlane s\n  item a "A" duration:2w icon:coin\n',
    ],
    [
        'NL.E0817',
        'nowline v1\nconfig\ncolor brand "Brand" light:#2f855a dark:#48bb78 lite:#ffffff\nstyle st\n  bg: brand\n\nroadmap r "R" start:2026-01-05\nswimlane s\n  item a "A" duration:2w style:st\n',
        'nowline v1\nconfig\ncolor brand "Brand" light:#2f855a dark:#48bb78\nstyle st\n  bg: brand\n\nroadmap r "R" start:2026-01-05\nswimlane s\n  item a "A" duration:2w style:st\n',
    ],
    [
        'NL.E0901',
        'nowline v1\nconfig\nnon-working h date:2026-01-12 label:"Presidents"\nroadmap r "R" start:2026-01-05\nswimlane s\n  item a "A" duration:2w\n',
        'nowline v1\nconfig\nnon-working h date:2026-01-12\nroadmap r "R" start:2026-01-05\nswimlane s\n  item a "A" duration:2w\n',
    ],
    [
        'unknown calendar property',
        'nowline v1\nconfig\ncalendar\n  days-per-week: 5\n  days-per-month: 20\n  days-per-quarter: 60\n  days-per-year: 240\n  bogus: 1\n\nroadmap r "R" start:2026-01-05 calendar:custom\nswimlane s\n  item a "A" duration:2w\n',
        'nowline v1\nconfig\ncalendar\n  days-per-week: 5\n  days-per-month: 20\n  days-per-quarter: 60\n  days-per-year: 240\n\nroadmap r "R" start:2026-01-05 calendar:custom\nswimlane s\n  item a "A" duration:2w\n',
    ],
    [
        'NL.E0804',
        'nowline v1\nroadmap r "R" start:2026-01-05\nswimlane s\n  item a "A" duration:2w bg:red\n',
        'nowline v1\nroadmap r "R" start:2026-01-05\nswimlane s\n  item a "A" duration:2w\n',
    ],
    [
        'NL.E0804 with an invalid value',
        'nowline v1\nroadmap r "R" start:2026-01-05\nmilestone m date:2026-02-02 hide:bogus\nswimlane s\n  item a "A" duration:2w border:wavy bg:nope\n',
        'nowline v1\nroadmap r "R" start:2026-01-05\nmilestone m date:2026-02-02\nswimlane s\n  item a "A" duration:2w\n',
    ],
    [
        'NL.E1104',
        'nowline v1\nroadmap r "R" start:2026-01-05\nwave w1 "W1"\nswimlane s wave:w1\n  item a "A" duration:2w wave:w1\n',
        'nowline v1\nroadmap r "R" start:2026-01-05\nwave w1 "W1"\nswimlane s\n  item a "A" duration:2w wave:w1\n',
    ],
    [
        'NL.E1105',
        'nowline v1\nroadmap r "R" start:2026-01-05\nanchor x date:2026-02-02\nwave w1 "W1" before:x date:2026-03-01 length:3w capacity:4 wave:w1\nswimlane s\n  item a "A" duration:2w wave:w1\n',
        'nowline v1\nroadmap r "R" start:2026-01-05\nanchor x date:2026-02-02\nwave w1 "W1"\nswimlane s\n  item a "A" duration:2w wave:w1\n',
    ],
    [
        'NL.E1201',
        'nowline v1\nroadmap r "R" start:2026-01-05\nswimlane s\n  item a "A" duration:4w\n    break after:1w duration:1w size:3w\n',
        'nowline v1\nroadmap r "R" start:2026-01-05\nswimlane s\n  item a "A" duration:4w\n    break after:1w duration:1w\n',
    ],
    [
        'NL.E0413',
        'nowline v1\nroadmap r "R" start:2026-01-05\nswimlane s\n  item a "A" duration:2w after:2025-12-01\n',
        'nowline v1\nroadmap r "R" start:2026-01-05\nswimlane s\n  item a "A" duration:2w\n',
    ],
    [
        'NL.E0104',
        'nowline v1 locale:zzzzzz\nroadmap r "R" start:2026-01-05\nswimlane s\n  item a "A" duration:2w\n',
        'nowline v1\nroadmap r "R" start:2026-01-05\nswimlane s\n  item a "A" duration:2w\n',
    ],
    [
        'NL.E0408',
        'nowline v1\nroadmap r "R" start:2026-01-05\nswimlane s\n  item a "A" duration:2w\n  item b "B" duration:1w after:[]\n',
        'nowline v1\nroadmap r "R" start:2026-01-05\nswimlane s\n  item a "A" duration:2w\n  item b "B" duration:1w\n',
    ],
    [
        'NL.W0710',
        'nowline v1\nroadmap r "R" start:2026-01-05\nperson sam "Sam"\nfootnote n1 "Note" on:[a, sam]\nswimlane s\n  item a "A" duration:2w\n',
        'nowline v1\nroadmap r "R" start:2026-01-05\nperson sam "Sam"\nfootnote n1 "Note" on:[a]\nswimlane s\n  item a "A" duration:2w\n',
    ],
    [
        'footnote: on an entity',
        'nowline v1\nroadmap r "R" start:2026-01-05\nfootnote n1 "Note" on:a\nswimlane s\n  item a "A" duration:2w footnote:n1\n',
        'nowline v1\nroadmap r "R" start:2026-01-05\nfootnote n1 "Note" on:a\nswimlane s\n  item a "A" duration:2w\n',
    ],
    [
        'size/duration on a group',
        'nowline v1\nroadmap r "R" start:2026-01-05\nswimlane s\n  group g duration:9w remaining:50%\n    item a "A" duration:2w\n    item c "C" duration:1w\n',
        'nowline v1\nroadmap r "R" start:2026-01-05\nswimlane s\n  group g\n    item a "A" duration:2w\n    item c "C" duration:1w\n',
    ],
    [
        'duration on a parallel',
        'nowline v1\nroadmap r "R" start:2026-01-05\nswimlane s\n  parallel p duration:9w\n    item a "A" duration:2w\n    item c "C" duration:1w\n',
        'nowline v1\nroadmap r "R" start:2026-01-05\nswimlane s\n  parallel p\n    item a "A" duration:2w\n    item c "C" duration:1w\n',
    ],
    [
        'banned key on a default line',
        'nowline v1\nconfig\ndefault item duration:3w\nroadmap r "R" start:2026-01-05\nswimlane s\n  item a "A" duration:2w\n',
        'nowline v1\nconfig\ndefault item\nroadmap r "R" start:2026-01-05\nswimlane s\n  item a "A" duration:2w\n',
    ],
    [
        'wave: on a default line',
        'nowline v1\nconfig\ndefault item wave:w1\nroadmap r "R" start:2026-01-05\nwave w1 "W1"\nswimlane s\n  item a "A" duration:2w\n',
        'nowline v1\nconfig\ndefault item\nroadmap r "R" start:2026-01-05\nwave w1 "W1"\nswimlane s\n  item a "A" duration:2w\n',
    ],
    [
        'NL.W0711',
        'nowline v1\nroadmap r "R" start:2026-01-05\nperson sam "Sam"\nswimlane s\n  item a "A" duration:2w\n  item b "B" duration:4w\n    break after:[a, sam] duration:1w\n',
        'nowline v1\nroadmap r "R" start:2026-01-05\nperson sam "Sam"\nswimlane s\n  item a "A" duration:2w\n  item b "B" duration:4w\n    break after:[a] duration:1w\n',
    ],
];

async function render(source: string, files: Record<string, string> = {}, format: string[] = []) {
    return withTempDir(async (dir) => {
        await fs.writeFile(path.join(dir, 'in.nowline'), source);
        for (const [name, contents] of Object.entries(files)) {
            await fs.writeFile(path.join(dir, name), contents);
        }
        return runCliBuilt(['in.nowline', '-o', '-', ...format], {
            cwd: dir,
            env: NO_LOCALE_ENV,
        });
    });
}

describeBuilt('warnings that drop the offending term (requires `pnpm build`)', () => {
    it.each(CASES)(
        '%s: exit 0, a warning, the output of the file without it',
        async (_what, bad, good) => {
            const withMistake = await render(bad);
            const without = await render(good);
            expect(without.exitCode).toBe(0);
            expect(withMistake.exitCode).toBe(0);
            expect(withMistake.stderr).toContain('warning:');
            expect(withMistake.stderr).not.toContain('error:');
            expect(withMistake.stdout).toBe(without.stdout);
        },
    );

    it('NL.E0205: a duplicate include is a warning and the output is that of one include', async () => {
        const inc = 'config\nstatus ok "OK"\n';
        const head = 'nowline v1\ninclude "inc.nowline"\n';
        const rest = 'roadmap r "R" start:2026-01-05\nswimlane s\n  item a "A" duration:2w\n';
        const twice = await render(`${head}include "inc.nowline"\n${rest}`, {
            'inc.nowline': `nowline v1\n${inc}`,
        });
        const once = await render(`${head}${rest}`, { 'inc.nowline': `nowline v1\n${inc}` });
        expect(twice.exitCode).toBe(0);
        expect(twice.stderr).toContain('warning:');
        expect(twice.stdout).toBe(once.stdout);
    });

    it('the errors that remain: a lone non-schedulable break term, a footnote with nothing to attach to', async () => {
        const lone = await render(
            'nowline v1\nroadmap r "R" start:2026-01-05\nperson sam "Sam"\nswimlane s\n  item a "A" duration:2w\n  item b "B" duration:4w\n    break after:sam duration:1w\n',
        );
        expect(lone.exitCode).toBe(1);
        const none = await render(
            'nowline v1\nroadmap r "R" start:2026-01-05\nperson sam "Sam"\nfootnote n1 "Note" on:sam\nswimlane s\n  item a "A" duration:2w\n',
        );
        expect(none.exitCode).toBe(1);
    });

    it('an empty list that leaves a construct underdetermined keeps that error', async () => {
        const size = await render(
            'nowline v1\nroadmap r "R" start:2026-01-05\nswimlane s\n  item a "A" size:[]\n',
        );
        expect(size.exitCode).toBe(1);
        expect(size.stderr).toContain('requires a "size:" or "duration:"');
        const on = await render(
            'nowline v1\nroadmap r "R" start:2026-01-05\nfootnote n1 "N" on:[]\nswimlane s\n  item a "A" duration:2w\n',
        );
        expect(on.exitCode).toBe(1);
        expect(on.stderr).toContain('requires an "on:"');
    });
});

const HEAD = 'nowline v1\nroadmap r "R" start:2026-01-05\n';
const LANE = 'swimlane s\n  item a "A" duration:2w\n';

describeBuilt('an empty list counts as not written in every presence check (NL.E0408)', () => {
    it.each([
        ['anchor date:[]', `${HEAD}anchor k date:[]\n${LANE}`, 'requires a "date:"'],
        [
            'roadmap start:[] with an inline date (NL.E0412)',
            'nowline v1\nroadmap r "R" start:[]\nswimlane s\n  item a "A" duration:2w after:2026-02-02\n',
            'requires the roadmap to declare',
        ],
        ['milestone date:[] and no after:', `${HEAD}milestone m date:[]\n${LANE}`, 'requires'],
        [
            'non-working start:[] end:',
            `nowline v1\nconfig\nnon-working h start:[] end:2026-01-20\n${HEAD.slice(10)}${LANE}`,
            'a non-working declaration takes',
        ],
        [
            'non-working date:[] alone',
            `nowline v1\nconfig\nnon-working h date:[]\n${HEAD.slice(10)}${LANE}`,
            'a non-working declaration takes',
        ],
        [
            'non-working every:[] alone',
            `nowline v1\nconfig\nnon-working h every:[]\n${HEAD.slice(10)}${LANE}`,
            'a non-working declaration takes',
        ],
    ])('%s still errors', async (_what, source, needle) => {
        const out = await render(source);
        expect(out.exitCode).toBe(1);
        expect(out.stderr).toContain('error:');
        expect(out.stderr.toLowerCase()).toContain(needle.toLowerCase());
    });
});

describeBuilt('a dropped inline date in a break (NL.E0413)', () => {
    const swim = (brk: string) =>
        `${HEAD}swimlane s\n  item a "A" duration:2w\n  item b "B" duration:4w\n    ${brk}\n`;

    it('a break left with one term is NL.E1200, as for any break with too few', async () => {
        const out = await render(swim('break after:2025-12-01 duration:1w'));
        expect(out.exitCode).toBe(1);
        expect(out.stderr).toContain('error:');
        expect(out.stderr).toContain('2025-12-01');
    });

    it('a date dropped from a list leaves the break as if it were not written', async () => {
        const bad = await render(swim('break after:[a, 2025-12-01] duration:1w'));
        const good = await render(swim('break after:[a] duration:1w'));
        expect(bad.exitCode).toBe(0);
        expect(bad.stderr).toContain('warning:');
        expect(bad.stdout).toBe(good.stdout);
    });

    it('a dropped before: date leaves the break as if it were not written', async () => {
        const bad = await render(swim('break after:1w duration:1w before:2025-12-01'));
        const good = await render(swim('break after:1w duration:1w'));
        expect(bad.exitCode).toBe(0);
        expect(bad.stdout).toBe(good.stdout);
    });
});

describeBuilt('NL.W0711 on the roadmap id', () => {
    it('a break naming the roadmap id drops that term instead of collapsing', async () => {
        const lane = 'swimlane s\n  item a "A" duration:2w\n  item b "B" duration:4w\n    ';
        const bad = await render(`${HEAD}${lane}break after:[a, r] duration:1w\n`);
        const good = await render(`${HEAD}${lane}break after:[a] duration:1w\n`);
        expect(bad.exitCode).toBe(0);
        expect(bad.stderr).toContain('warning:');
        expect(bad.stdout).toBe(good.stdout);
    });
});

describeBuilt('a dropped inline date in the Mermaid export (NL.E0413)', () => {
    it('item a after:<date before the start> exports as if the term were not written', async () => {
        const bad = await render(
            `${HEAD}swimlane s\n  item a "A" duration:2w after:2025-12-01\n`,
            {},
            ['-f', 'mermaid'],
        );
        const good = await render(`${HEAD}swimlane s\n  item a "A" duration:2w\n`, {}, [
            '-f',
            'mermaid',
        ]);
        expect(bad.exitCode).toBe(0);
        expect(bad.stdout).not.toContain('2025-12-01');
        expect(bad.stdout).toBe(good.stdout);
    });
});

describeBuilt('NL.E0804 in an included file', () => {
    it('a raw style key is ignored and reported as a warning in the included file', async () => {
        const child = (item: string) =>
            `nowline v1\nroadmap r "R" start:2026-01-05\nswimlane s\n  ${item}\n`;
        const root = 'nowline v1\ninclude "child.nowline"\nroadmap r "R" start:2026-01-05\n';
        const bad = await render(root, { 'child.nowline': child('item a "A" duration:2w bg:red') });
        const good = await render(root, { 'child.nowline': child('item a "A" duration:2w') });
        expect(bad.exitCode).toBe(0);
        expect(bad.stderr).toContain('child.nowline');
        expect(bad.stderr).toContain('warning:');
        expect(bad.stderr).toContain('"bg"');
        expect(bad.stdout).toBe(good.stdout);
    });
});

describeBuilt('review follow-ups: included values, surviving break terms, inherited start', () => {
    const root = 'nowline v1\ninclude "child.nowline"\nroadmap r "R" start:2026-01-05\n';

    it('an included roadmap declaration still gets the per-property value checks (NL.E0400)', async () => {
        const child =
            'nowline v1\nroadmap r "R" start:2026-01-05\nswimlane s\n  item a duration:wat\n';
        const alone = await render(child);
        const included = await render(root, { 'child.nowline': child });
        expect(alone.stderr).toContain('Invalid duration "wat"');
        expect(included.exitCode).toBe(1);
        expect(included.stderr).toContain('child.nowline');
        expect(included.stderr).toContain('Invalid duration "wat"');
    });

    it('a list whose only other term is a dropped date has no surviving term (NL.E1205)', async () => {
        const out = await render(
            `${HEAD}person sam "Sam"\nswimlane s\n  item a "A" duration:2w\n  item b "B" duration:4w\n    break after:[sam, 2025-12-01] duration:1w\n`,
        );
        expect(out.exitCode).toBe(1);
        expect(out.stderr).toContain('error: after:sam');
        expect(out.stderr).toContain('which nothing schedules against');
    });

    it('an included file with no roadmap line judges its breaks against the parent start', async () => {
        const out = await render(root, {
            'child.nowline':
                'nowline v1\nswimlane s\n  item a "A" duration:2w\n    break after:2025-12-01 duration:1w\n',
        });
        expect(out.exitCode).toBe(1);
        expect(out.stderr).toContain('child.nowline');
        expect(out.stderr).toContain('is before roadmap start 2026-01-05');
        expect(out.stderr).toContain('error: A break needs exactly two');
    });
});
