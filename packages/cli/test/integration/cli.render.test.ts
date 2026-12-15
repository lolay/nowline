import { existsSync, promises as fs } from 'node:fs';
import * as path from 'node:path';
import { tr } from '@nowline/core';
import { describe, expect, it } from 'vitest';
import { examplesDir, packageRoot, runCliBuilt, withTempDir } from '../helpers.js';

const distEntry = path.join(packageRoot, 'dist', 'index.js');
const hasBuild = existsSync(distEntry);
const describeBuilt = hasBuild ? describe : describe.skip;

describeBuilt('verbless render (requires `pnpm build`)', () => {
    it('writes <input-base>.svg to cwd by default', async () => {
        await withTempDir(async (dir) => {
            const r = await runCliBuilt([path.join(examplesDir, 'minimal.nowline')], { cwd: dir });
            expect(r.exitCode).toBe(0);
            const out = path.join(dir, 'minimal.svg');
            expect(existsSync(out)).toBe(true);
            const contents = await fs.readFile(out, 'utf-8');
            expect(contents.startsWith('<svg')).toBe(true);
        });
    });

    it('-o - writes SVG to stdout', async () => {
        const r = await runCliBuilt([path.join(examplesDir, 'minimal.nowline'), '-o', '-']);
        expect(r.exitCode).toBe(0);
        expect(r.stdout.startsWith('<svg')).toBe(true);
        expect(r.stdout).toContain('</svg>');
    });

    it('-o <file> overwrites existing files silently (no --force)', async () => {
        await withTempDir(async (dir) => {
            const output = path.join(dir, 'roadmap.svg');
            const first = await runCliBuilt([
                path.join(examplesDir, 'minimal.nowline'),
                '-o',
                output,
            ]);
            expect(first.exitCode).toBe(0);
            const firstContents = await fs.readFile(output, 'utf-8');
            expect(firstContents.startsWith('<svg')).toBe(true);

            const second = await runCliBuilt([
                path.join(examplesDir, 'minimal.nowline'),
                '-o',
                output,
            ]);
            expect(second.exitCode).toBe(0);
            const secondContents = await fs.readFile(output, 'utf-8');
            expect(secondContents.startsWith('<svg')).toBe(true);
        });
    });

    it('accepts stdin via `-` and writes ./roadmap.svg', async () => {
        const dsl = 'nowline v1\n\nroadmap r1 "R"\n\nswimlane a "A"\n  item x duration:1w\n';
        await withTempDir(async (dir) => {
            const r = await runCliBuilt(['-'], { stdin: dsl, cwd: dir });
            expect(r.exitCode).toBe(0);
            const out = path.join(dir, 'roadmap.svg');
            expect(existsSync(out)).toBe(true);
            const contents = await fs.readFile(out, 'utf-8');
            expect(contents).toContain('data-layer="item"');
        });
    });

    it('-o - with stdin still goes to stdout', async () => {
        const dsl = 'nowline v1\n\nroadmap r1 "R"\n\nswimlane a "A"\n  item x duration:1w\n';
        const r = await runCliBuilt(['-', '-o', '-'], { stdin: dsl });
        expect(r.exitCode).toBe(0);
        expect(r.stdout).toContain('data-layer="item"');
    });

    it('-f png renders a PNG file (m2c)', async () => {
        await withTempDir(async (dir) => {
            const r = await runCliBuilt(
                [path.join(examplesDir, 'minimal.nowline'), '-f', 'png', '--headless'],
                { cwd: dir },
            );
            expect(r.exitCode).toBe(0);
            const out = path.join(dir, 'minimal.png');
            expect(existsSync(out)).toBe(true);
        });
    });

    // The PNG IHDR holds the pixel size as big-endian uint32s: width at byte
    // 16, height at byte 20. The SVG's own width attribute is the 1x size.
    const pngWidth = (bytes: Buffer): number => bytes.readUInt32BE(16);

    it('-f png with no --scale renders at the SVG size (default scale 1, r1.f17)', async () => {
        await withTempDir(async (dir) => {
            const source = path.join(examplesDir, 'minimal.nowline');
            const svg = await runCliBuilt([source, '-o', '-']);
            expect(svg.exitCode).toBe(0);
            const svgWidth = Number(/<svg[^>]*\swidth="([\d.]+)"/.exec(svg.stdout)?.[1]);
            expect(svgWidth).toBeGreaterThan(0);

            const r = await runCliBuilt([source, '-f', 'png', '--headless'], { cwd: dir });
            expect(r.exitCode).toBe(0);
            const defaultPng = await fs.readFile(path.join(dir, 'minimal.png'));
            expect(pngWidth(defaultPng)).toBe(svgWidth);

            const doubled = await runCliBuilt(
                [source, '-f', 'png', '--headless', '--scale', '2', '-o', path.join(dir, 'x2.png')],
                { cwd: dir },
            );
            expect(doubled.exitCode).toBe(0);
            const doubledPng = await fs.readFile(path.join(dir, 'x2.png'));
            expect(pngWidth(doubledPng)).toBe(svgWidth * 2);
        });
    });

    it('--now places the now-line in the output', async () => {
        await withTempDir(async (dir) => {
            const source = path.join(dir, 'sample.nowline');
            await fs.writeFile(
                source,
                [
                    'nowline v1',
                    '',
                    'roadmap r1 "R" start:2026-01-01 length:26w',
                    '',
                    'swimlane a "A"',
                    '  item x duration:1w',
                    '',
                ].join('\n'),
            );
            const r = await runCliBuilt([source, '--now', '2026-02-01', '-o', '-'], { cwd: dir });
            expect(r.exitCode).toBe(0);
            expect(r.stdout).toContain('data-layer="nowline"');
            // m2d: pill label reads the short-form "now" rather than "Today".
            expect(r.stdout).toContain('>now<');
        });
    });

    it('--now - suppresses the now-line even though today is in range', async () => {
        await withTempDir(async (dir) => {
            const source = path.join(dir, 'sample.nowline');
            // Use a length that comfortably contains "today" so we know the
            // suppression came from `--now -`, not a date-window cutoff.
            await fs.writeFile(
                source,
                [
                    'nowline v1',
                    '',
                    'roadmap r1 "R" start:2020-01-01 length:520w',
                    '',
                    'swimlane a "A"',
                    '  item x duration:1w',
                    '',
                ].join('\n'),
            );
            const r = await runCliBuilt([source, '--now', '-', '-o', '-'], { cwd: dir });
            expect(r.exitCode).toBe(0);
            expect(r.stdout).not.toContain('data-layer="nowline"');
        });
    });

    it('default (no --now) draws the now-line at today when in range', async () => {
        await withTempDir(async (dir) => {
            const source = path.join(dir, 'sample.nowline');
            await fs.writeFile(
                source,
                [
                    'nowline v1',
                    '',
                    'roadmap r1 "R" start:2020-01-01 length:520w',
                    '',
                    'swimlane a "A"',
                    '  item x duration:1w',
                    '',
                ].join('\n'),
            );
            const r = await runCliBuilt([source, '-o', '-'], { cwd: dir });
            expect(r.exitCode).toBe(0);
            expect(r.stdout).toContain('data-layer="nowline"');
        });
    });

    it('produces deterministic output for the same input', async () => {
        const a = await runCliBuilt([path.join(examplesDir, 'minimal.nowline'), '-o', '-']);
        const b = await runCliBuilt([path.join(examplesDir, 'minimal.nowline'), '-o', '-']);
        expect(a.exitCode).toBe(0);
        expect(a.stdout).toBe(b.stdout);
    });

    it('--width caps a wide canvas and leaves a narrow one alone', async () => {
        const canvasWidth = (svg: string): number =>
            Number(/viewBox="0 0 ([\d.]+) /.exec(svg)?.[1] ?? Number.NaN);
        const wide = path.join(examplesDir, 'long.nowline');
        const natural = await runCliBuilt([wide, '-o', '-']);
        const capped = await runCliBuilt([wide, '-w', '900', '-o', '-']);
        expect(natural.exitCode).toBe(0);
        expect(capped.exitCode).toBe(0);
        expect(canvasWidth(natural.stdout)).toBeGreaterThan(2000);
        expect(canvasWidth(capped.stdout)).toBeLessThanOrEqual(900);

        // `--now` pinned: a later today widens the canvas to reach it,
        // past the 4000 px cap.
        const narrow = path.join(examplesDir, 'minimal.nowline');
        const fit = await runCliBuilt([narrow, '--now', '2026-03-01', '-o', '-']);
        const roomy = await runCliBuilt([narrow, '--now', '2026-03-01', '-w', '4000', '-o', '-']);
        expect(roomy.stdout).toBe(fit.stdout);
    });

    it('--theme dark emits dark-theme marker', async () => {
        const light = await runCliBuilt([
            path.join(examplesDir, 'minimal.nowline'),
            '--theme',
            'light',
            '-o',
            '-',
        ]);
        const dark = await runCliBuilt([
            path.join(examplesDir, 'minimal.nowline'),
            '--theme',
            'dark',
            '-o',
            '-',
        ]);
        expect(light.stdout).toContain('data-theme="light"');
        expect(dark.stdout).toContain('data-theme="dark"');
        expect(light.stdout).not.toBe(dark.stdout);
    });

    // A `color` declaration (specs/dsl.md § Config Section, Colors) gives one
    // source a value per theme: the same file renders `brand` as its light:
    // hex under --theme light and its dark: hex under --theme dark. A theme it
    // leaves out (grayscale here) keeps the default.
    it('--theme resolves a declared color to its value for that theme', async () => {
        const dsl = [
            'nowline v1',
            'config',
            'color brand light:#2f855a dark:#48bb78',
            'style chip',
            '  bg: brand',
            'roadmap r "R"',
            'swimlane a "A"',
            '  item x "X" duration:1w style:chip',
            '',
        ].join('\n');
        const render = (theme: string) =>
            runCliBuilt(['-', '--theme', theme, '-o', '-'], { stdin: dsl });
        const [light, dark, grayscale] = await Promise.all([
            render('light'),
            render('dark'),
            render('grayscale'),
        ]);
        for (const r of [light, dark, grayscale]) expect(r.exitCode).toBe(0);
        expect(light.stdout).toContain('#2f855a');
        expect(light.stdout).not.toContain('#48bb78');
        expect(dark.stdout).toContain('#48bb78');
        expect(dark.stdout).not.toContain('#2f855a');
        expect(grayscale.stdout).not.toContain('#2f855a');
        expect(grayscale.stdout).not.toContain('#48bb78');
    });

    it('--theme grayscale is accepted and emits grayscale marker', async () => {
        const r = await runCliBuilt([
            path.join(examplesDir, 'minimal.nowline'),
            '--theme',
            'grayscale',
            '-o',
            '-',
        ]);
        expect(r.exitCode).toBe(0);
        expect(r.stdout).toContain('data-theme="grayscale"');
    });

    it('--theme greyscale (UK alias) canonicalizes to the grayscale marker', async () => {
        const r = await runCliBuilt([
            path.join(examplesDir, 'minimal.nowline'),
            '--theme',
            'greyscale',
            '-o',
            '-',
        ]);
        expect(r.exitCode).toBe(0);
        expect(r.stdout).toContain('data-theme="grayscale"');
    });

    it('--theme auto is rejected with an error', async () => {
        const r = await runCliBuilt([
            path.join(examplesDir, 'minimal.nowline'),
            '--theme',
            'auto',
            '-o',
            '-',
        ]);
        expect(r.exitCode).not.toBe(0);
        expect(r.stderr).toContain('Expected light, dark, or grayscale');
    });

    it('-f json emits the JSON AST (replaces the old `convert` verb)', async () => {
        const r = await runCliBuilt([
            path.join(examplesDir, 'minimal.nowline'),
            '-f',
            'json',
            '-o',
            '-',
        ]);
        expect(r.exitCode).toBe(0);
        const parsed = JSON.parse(r.stdout);
        expect(parsed.$nowlineSchema).toBe('1');
    });

    it('-o report -f pdf auto-adds the .pdf extension', async () => {
        await withTempDir(async (dir) => {
            const r = await runCliBuilt(
                [
                    path.join(examplesDir, 'minimal.nowline'),
                    '-o',
                    'report',
                    '-f',
                    'pdf',
                    '--headless',
                ],
                { cwd: dir },
            );
            expect(r.exitCode).toBe(0);
            const out = path.join(dir, 'report.pdf');
            expect(existsSync(out)).toBe(true);
        });
    });

    it('-o report.svg writes SVG to that name', async () => {
        await withTempDir(async (dir) => {
            const r = await runCliBuilt(
                [path.join(examplesDir, 'minimal.nowline'), '-o', 'report.svg'],
                { cwd: dir },
            );
            expect(r.exitCode).toBe(0);
            const out = path.join(dir, 'report.svg');
            expect(existsSync(out)).toBe(true);
        });
    });

    it('-f infers from .pdf extension and writes a PDF', async () => {
        await withTempDir(async (dir) => {
            const r = await runCliBuilt(
                [path.join(examplesDir, 'minimal.nowline'), '-o', 'foo.pdf', '--headless'],
                { cwd: dir },
            );
            expect(r.exitCode).toBe(0);
            const out = path.join(dir, 'foo.pdf');
            expect(existsSync(out)).toBe(true);
        });
    });

    it('-o foo.xml without -f msproj fails as ambiguous', async () => {
        const r = await runCliBuilt([path.join(examplesDir, 'minimal.nowline'), '-o', 'foo.xml']);
        expect(r.exitCode).toBe(2);
        expect(r.stderr).toMatch(/msproj|xml/i);
    });
});

describeBuilt('verbless render — locale precedence (two-chain model)', () => {
    // File declares `locale:fr-CA`. Operator passes `--locale en-US`. Per
    // the two-chain model, the rendered SVG must remain in French (file
    // wins for content) while operator-facing messages use en-US. Here we
    // verify the artifact half of the rule end-to-end.
    it('file `locale:fr-CA` wins over `--locale en-US` for rendered SVG', async () => {
        await withTempDir(async (dir) => {
            const source = path.join(dir, 'fr-sample.nowline');
            await fs.writeFile(
                source,
                [
                    'nowline v1 locale:fr-CA',
                    '',
                    'roadmap r1 "R" start:2026-01-01 length:26w',
                    '',
                    'swimlane a "A"',
                    '  item x duration:1w',
                    '',
                ].join('\n'),
            );
            const r = await runCliBuilt(
                [source, '--locale', 'en-US', '--now', '2026-02-01', '-o', '-'],
                { cwd: dir },
            );
            expect(r.exitCode).toBe(0);
            // The now-pill is the headline localized string. "maint." is
            // French for "maintenant" (the short-form "now") and proves
            // the file directive's `fr-CA` won over the operator's
            // `--locale en-US`. (We don't assert absence of literal
            // "now" because the "Powered by now|line" attribution
            // contains a literal English "now" in every locale.)
            expect(r.stdout).toContain('>maint.<');
        });
    });

    // The operator chain still acts as a fallback when the file declines
    // to set its own locale. Same `--locale en-US` here, but the file has
    // no directive, so the rendered SVG is en-US.
    it('--locale fr fallback applies when the file omits locale:', async () => {
        await withTempDir(async (dir) => {
            const source = path.join(dir, 'no-directive.nowline');
            await fs.writeFile(
                source,
                [
                    'nowline v1',
                    '',
                    'roadmap r1 "R" start:2026-01-01 length:26w',
                    '',
                    'swimlane a "A"',
                    '  item x duration:1w',
                    '',
                ].join('\n'),
            );
            const r = await runCliBuilt(
                [source, '--locale', 'fr-CA', '--now', '2026-02-01', '-o', '-'],
                { cwd: dir },
            );
            expect(r.exitCode).toBe(0);
            expect(r.stdout).toContain('>maint.<');
        });
    });

    // Verbose mode prints exactly one `nowline: locale=...` line on
    // stderr after parse, naming the source so an operator can see at a
    // glance which chain won.
    it('--verbose logs the content locale source on stderr (file directive)', async () => {
        await withTempDir(async (dir) => {
            const source = path.join(dir, 'fr-sample.nowline');
            await fs.writeFile(
                source,
                [
                    'nowline v1 locale:fr-CA',
                    '',
                    'roadmap r1 "R" start:2026-01-01 length:26w',
                    '',
                    'swimlane a "A"',
                    '  item x duration:1w',
                    '',
                ].join('\n'),
            );
            const r = await runCliBuilt([source, '--verbose', '-o', '-'], { cwd: dir });
            expect(r.exitCode).toBe(0);
            expect(r.stderr).toContain('nowline: locale=fr-CA (from file directive)');
        });
    });

    it('--verbose logs the content locale source on stderr (--locale fallback)', async () => {
        await withTempDir(async (dir) => {
            const source = path.join(dir, 'no-directive.nowline');
            await fs.writeFile(
                source,
                [
                    'nowline v1',
                    '',
                    'roadmap r1 "R" start:2026-01-01 length:26w',
                    '',
                    'swimlane a "A"',
                    '  item x duration:1w',
                    '',
                ].join('\n'),
            );
            const r = await runCliBuilt([source, '--locale', 'fr-CA', '--verbose', '-o', '-'], {
                cwd: dir,
            });
            expect(r.exitCode).toBe(0);
            expect(r.stderr).toContain('nowline: locale=fr-CA (from --locale)');
        });
    });

    // The split-locale headline test: file declares `locale:fr-CA` and
    // contains a validator error, but the operator is on en-US. The
    // operator must see the diagnostic in English (operator chain wins
    // for stderr) while the rendered artifact, had it been valid, would
    // have been French. We run with a deliberately invalid roadmap to
    // exercise the diagnostic path.
    it('split-locale: operator sees en-US diagnostic even when file says fr-CA', async () => {
        await withTempDir(async (dir) => {
            const source = path.join(dir, 'bad-fr.nowline');
            // Anchor without `date:` — fires NL.E0500.
            await fs.writeFile(
                source,
                [
                    'nowline v1 locale:fr-CA',
                    '',
                    'roadmap r1 "R" start:2026-01-01 length:26w',
                    '',
                    'swimlane a "A"',
                    '  item x duration:1w',
                    '',
                    'anchor launch "Launch"',
                    '',
                ].join('\n'),
            );
            const r = await runCliBuilt([source, '--locale', 'en-US', '-o', '-'], {
                cwd: dir,
                env: { LC_ALL: '', LC_MESSAGES: '', LANG: '' },
            });
            expect(r.exitCode).not.toBe(0);
            expect(r.stderr).toMatch(/Anchor "launch" requires/);
            expect(r.stderr).not.toMatch(/L'ancre/);
        });
    });

    // Mirror of the above with the operator on fr — even when no file
    // directive is present, the operator's locale governs diagnostics.
    it('split-locale: operator sees fr diagnostic when --locale fr (no file directive)', async () => {
        await withTempDir(async (dir) => {
            const source = path.join(dir, 'bad-en.nowline');
            await fs.writeFile(
                source,
                [
                    'nowline v1',
                    '',
                    'roadmap r1 "R" start:2026-01-01 length:26w',
                    '',
                    'swimlane a "A"',
                    '  item x duration:1w',
                    '',
                    'anchor launch "Launch"',
                    '',
                ].join('\n'),
            );
            const r = await runCliBuilt([source, '--locale', 'fr', '-o', '-'], {
                cwd: dir,
                env: { LC_ALL: '', LC_MESSAGES: '', LANG: '' },
            });
            expect(r.exitCode).not.toBe(0);
            expect(r.stderr).toMatch(/L'ancre/);
        });
    });

    it('--verbose logs the content locale source on stderr (default en-US)', async () => {
        await withTempDir(async (dir) => {
            const source = path.join(dir, 'no-directive.nowline');
            await fs.writeFile(
                source,
                [
                    'nowline v1',
                    '',
                    'roadmap r1 "R" start:2026-01-01 length:26w',
                    '',
                    'swimlane a "A"',
                    '  item x duration:1w',
                    '',
                ].join('\n'),
            );
            // No --locale, no env override. The verbose line should
            // report the `default` source, not pretend a flag was set.
            const r = await runCliBuilt([source, '--verbose', '-o', '-'], {
                cwd: dir,
                env: { LC_ALL: '', LC_MESSAGES: '', LANG: '' },
            });
            expect(r.exitCode).toBe(0);
            expect(r.stderr).toContain('nowline: locale=en-US (default)');
        });
    });
});

// Wave-rule include diagnostics (specs/waves.md §6.1) are validation
// diagnostics: file and 1-based line, localized, in the one JSON document,
// exit 1. Uncoded include errors keep exit 3 and their message.
describeBuilt('render: include diagnostics', () => {
    const NO_LOCALE_ENV = { LC_ALL: '', LC_MESSAGES: '', LANG: '' };

    // The include is on line 3; the parent declares waves w1 and w2.
    const parent = (include: string) =>
        [
            'nowline v1',
            '',
            include,
            '',
            'roadmap r "R" start:2026-01-05',
            '',
            'wave w1 "One"',
            'wave w2 "Two"',
            '',
            'swimlane a "A"',
            '  item x duration:1w wave:w1',
            '',
        ].join('\n');
    const childWithWaves = (lane: string[], config: string[] = []) =>
        [...config, 'wave w1 "One"', 'wave w2 "Two"', '', ...lane, ''].join('\n');
    const childNoneArgs = {
        reason: 'child-none' as const,
        path: './child.nowline',
        parent: ['w1', 'w2'],
    };

    async function writeFiles(dir: string, files: Record<string, string>): Promise<void> {
        for (const [name, text] of Object.entries(files)) {
            const file = path.join(dir, name);
            await fs.mkdir(path.dirname(file), { recursive: true });
            await fs.writeFile(file, text);
        }
    }

    it('a parent with waves including a child without them fails with NL.E0202 (exit 1)', async () => {
        await withTempDir(async (dir) => {
            await writeFiles(dir, {
                'parent.nowline': parent('include "./child.nowline"'),
                'child.nowline': 'swimlane c "C"\n  item y duration:1w\n',
            });
            const r = await runCliBuilt(['parent.nowline', '-o', '-'], {
                cwd: dir,
                env: NO_LOCALE_ENV,
            });
            expect(r.exitCode).toBe(1);
            expect(r.stdout).toBe('');
            expect(r.stderr).toContain(
                `parent.nowline:3:1 error: ${tr('en-US', 'NL.E0202', childNoneArgs)}`,
            );
            expect(r.stderr).not.toContain('export failed');
        });
    });

    it('--diagnostic-format json reports NL.E0202 in the one document', async () => {
        await withTempDir(async (dir) => {
            await writeFiles(dir, {
                'parent.nowline': parent('include "./child.nowline"'),
                'child.nowline': 'swimlane c "C"\n  item y duration:1w\n',
            });
            const r = await runCliBuilt(
                ['parent.nowline', '-o', '-', '--diagnostic-format', 'json'],
                { cwd: dir, env: NO_LOCALE_ENV },
            );
            expect(r.exitCode).toBe(1);
            const doc = JSON.parse(r.stderr);
            expect(doc.$nowlineDiagnostics).toBe('1');
            expect(doc.diagnostics).toEqual([
                {
                    file: 'parent.nowline',
                    line: 3,
                    column: 1,
                    severity: 'error',
                    code: 'NL.E0202',
                    message: tr('en-US', 'NL.E0202', childNoneArgs),
                    // The span covers the include line.
                    span: {
                        start: { line: 3, column: 1 },
                        end: { line: 3, column: 'include "./child.nowline"'.length + 1 },
                    },
                },
            ]);
        });
    });

    it('--locale fr localizes NL.E0202', async () => {
        await withTempDir(async (dir) => {
            await writeFiles(dir, {
                'parent.nowline': parent('include "./child.nowline"'),
                'child.nowline': 'swimlane c "C"\n  item y duration:1w\n',
            });
            const r = await runCliBuilt(['parent.nowline', '-o', '-', '--locale', 'fr'], {
                cwd: dir,
                env: NO_LOCALE_ENV,
            });
            expect(r.exitCode).toBe(1);
            const fr = tr('fr', 'NL.E0202', childNoneArgs);
            expect(fr).not.toBe(tr('en-US', 'NL.E0202', childNoneArgs));
            expect(r.stderr).toContain(`parent.nowline:3:1 error: ${fr}`);
        });
    });

    it('reports NL.E1101 in a child at the child path and line', async () => {
        await withTempDir(async (dir) => {
            await writeFiles(dir, {
                'parent.nowline': parent('include "./teams/child.nowline"'),
                'teams/child.nowline': childWithWaves([
                    'swimlane c "C"',
                    '  item y duration:1w wave:w9',
                ]),
            });
            const r = await runCliBuilt(['parent.nowline', '-o', '-'], {
                cwd: dir,
                env: NO_LOCALE_ENV,
            });
            expect(r.exitCode).toBe(1);
            const message = tr('en-US', 'NL.E1101', {
                reason: 'unknown',
                value: 'w9',
                declared: ['w1', 'w2'],
            });
            expect(r.stderr).toContain(
                `${path.join('teams', 'child.nowline')}:5:22 error: ${message}`,
            );
        });
    });

    it('WV8 in a child is a warning (exit 0), at the child file', async () => {
        await withTempDir(async (dir) => {
            await writeFiles(dir, {
                'parent.nowline': parent('include "./child.nowline"'),
                'child.nowline': childWithWaves(
                    ['swimlane c "C"', '  item y duration:1w wave:w1'],
                    ['config', 'default item wave:w1', ''],
                ),
            });
            const r = await runCliBuilt(['parent.nowline', '-o', '-'], {
                cwd: dir,
                env: NO_LOCALE_ENV,
            });
            expect(r.exitCode).toBe(0);
            expect(r.stderr).toContain(
                'child.nowline:2:14 warning: "wave" cannot be set on "default item".',
            );
        });
    });

    it('merges validator and resolver warnings into one JSON document (exit 0)', async () => {
        await withTempDir(async (dir) => {
            // No waves anywhere: `wave:` is ignored with NL.W0702, from the
            // validator in the parent and from the resolver in the child.
            await writeFiles(dir, {
                'parent.nowline': [
                    'include "./child.nowline"',
                    'roadmap r "R" start:2026-01-05',
                    'swimlane a "A"',
                    '  item x duration:1w wave:w1',
                    '',
                ].join('\n'),
                'child.nowline': 'swimlane c "C"\n  item y duration:1w wave:w1\n',
            });
            const r = await runCliBuilt(
                ['parent.nowline', '-o', '-', '--diagnostic-format', 'json'],
                { cwd: dir, env: NO_LOCALE_ENV },
            );
            expect(r.exitCode).toBe(0);
            expect(r.stdout.startsWith('<svg')).toBe(true);
            const doc = JSON.parse(r.stderr);
            expect(
                doc.diagnostics.map((d: { file: string; line: number; code: string }) => [
                    d.file,
                    d.line,
                    d.code,
                ]),
            ).toEqual([
                ['parent.nowline', 4, 'NL.W0702'],
                ['child.nowline', 2, 'NL.W0702'],
            ]);
        });
    });

    it('text mode prints warnings on a successful run', async () => {
        await withTempDir(async (dir) => {
            await writeFiles(dir, {
                'parent.nowline':
                    'include "./child.nowline"\nroadmap r "R"\nswimlane a "A"\n  item x duration:1w\n',
                'child.nowline': 'swimlane c "C"\n  item y duration:1w wave:w1\n',
            });
            const r = await runCliBuilt(['parent.nowline', '-o', '-'], {
                cwd: dir,
                env: NO_LOCALE_ENV,
            });
            expect(r.exitCode).toBe(0);
            expect(r.stderr).toContain('child.nowline');
            expect(r.stderr).toContain('warning:');
        });
    });

    // Include rule 13: an included file's syntax error is reported in that
    // file, exactly as checking the file on its own reports it.
    describe('an included file that fails to parse', () => {
        const host = (options = '') =>
            [
                'nowline v1',
                '',
                `include "./child.nowline"${options}`,
                '',
                'roadmap host "Host" start:2026-01-05',
                '',
                'swimlane core "Core"',
                '  item api "API" duration:3w',
                '',
            ].join('\n');
        const child = [
            'nowline v1',
            '',
            'roadmap child "Child" start:2026-01-05',
            '',
            'swimlane plugin "Plugin"',
            '  item alpha "Plugin alpha" duration:3w',
            'swimlane "unterminated',
            '',
        ].join('\n');

        for (const mode of [['-n'], ['-o', '-']]) {
            it(`fails the host like the child (${mode.join(' ')})`, async () => {
                await withTempDir(async (dir) => {
                    await writeFiles(dir, { 'host.nowline': host(), 'child.nowline': child });
                    const own = await runCliBuilt(['child.nowline', ...mode], {
                        cwd: dir,
                        env: NO_LOCALE_ENV,
                    });
                    expect(own.exitCode).toBe(1);
                    expect(own.stderr).toContain('child.nowline:7:10 error: ');

                    const r = await runCliBuilt(['host.nowline', ...mode], {
                        cwd: dir,
                        env: NO_LOCALE_ENV,
                    });
                    expect(r.exitCode).toBe(1);
                    expect(r.stdout).toBe('');
                    expect(r.stderr).toBe(own.stderr);
                });
            });
        }

        it('--diagnostic-format json reports the child diagnostic the child reports', async () => {
            await withTempDir(async (dir) => {
                await writeFiles(dir, { 'host.nowline': host(), 'child.nowline': child });
                const args = ['-n', '--diagnostic-format', 'json'];
                const own = await runCliBuilt(['child.nowline', ...args], {
                    cwd: dir,
                    env: NO_LOCALE_ENV,
                });
                const r = await runCliBuilt(['host.nowline', ...args], {
                    cwd: dir,
                    env: NO_LOCALE_ENV,
                });
                expect(r.exitCode).toBe(1);
                const diagnostics = JSON.parse(r.stderr).diagnostics;
                expect(diagnostics).toEqual(JSON.parse(own.stderr).diagnostics);
                expect(diagnostics).toMatchObject([
                    { file: 'child.nowline', line: 7, column: 10, code: 'lex-error' },
                ]);
            });
        });

        it('fails a roadmap:ignore style library too', async () => {
            await withTempDir(async (dir) => {
                await writeFiles(dir, {
                    'host.nowline': host(' roadmap:ignore'),
                    'child.nowline': 'config\n\nstyle s "S" ,\n',
                });
                const r = await runCliBuilt(['host.nowline', '-n'], {
                    cwd: dir,
                    env: NO_LOCALE_ENV,
                });
                expect(r.exitCode).toBe(1);
                expect(r.stderr).toContain('child.nowline:3:13 error: ');
            });
        });

        it('reports the syntax error, not a start: mismatch (exit 1, not 3)', async () => {
            await withTempDir(async (dir) => {
                // The unterminated title swallows `start:`.
                await writeFiles(dir, {
                    'host.nowline': host(),
                    'child.nowline': child.replace('"Child"', '"Child'),
                });
                const r = await runCliBuilt(['host.nowline', '-n'], {
                    cwd: dir,
                    env: NO_LOCALE_ENV,
                });
                expect(r.exitCode).toBe(1);
                expect(r.stderr).toContain('child.nowline:5:18 error: ');
                expect(r.stderr).not.toContain('Both files must declare the same start date');
                expect(r.stderr).not.toContain('include error');
            });
        });
    });

    // REGRESSION: a missing include was exit 3 ("output error") with the OS
    // message, which named the absolute path. It is a source problem.
    it('REGRESSION: a missing include is exit 1 with NL.E0203 on the include line', async () => {
        await withTempDir(async (dir) => {
            const source = path.join(dir, 'parent.nowline');
            await fs.writeFile(
                source,
                'include "./missing.nowline"\nroadmap r "R"\nswimlane a "A"\n  item x duration:1w\n',
            );
            const text = await runCliBuilt([source, '-o', '-'], { cwd: dir, env: NO_LOCALE_ENV });
            expect(text.exitCode).toBe(1);
            expect(text.stdout).toBe('');
            expect(text.stderr).toContain(
                `${source}:1:9 error: Cannot read include "./missing.nowline": file not found.`,
            );
            expect(text.stderr).not.toContain('export failed');

            const json = await runCliBuilt([source, '-o', '-', '--diagnostic-format', 'json'], {
                cwd: dir,
                env: NO_LOCALE_ENV,
            });
            expect(json.exitCode).toBe(1);
            expect(JSON.parse(json.stderr).diagnostics).toEqual([
                {
                    file: source,
                    line: 1,
                    column: 9,
                    severity: 'error',
                    code: 'NL.E0203',
                    message: 'Cannot read include "./missing.nowline": file not found.',
                    span: { start: { line: 1, column: 9 }, end: { line: 1, column: 28 } },
                },
            ]);
        });
    });

    it('JSON mode reports validator warnings and a missing include in one document', async () => {
        await withTempDir(async (dir) => {
            const source = path.join(dir, 'parent.nowline');
            await fs.writeFile(
                source,
                'include "./missing.nowline"\nroadmap r "R"\nswimlane a "A"\n  item x duration:1w sizee:l\n',
            );
            const r = await runCliBuilt([source, '-o', '-', '--diagnostic-format', 'json'], {
                cwd: dir,
                env: NO_LOCALE_ENV,
            });
            expect(r.exitCode).toBe(1);
            expect(JSON.parse(r.stderr).diagnostics.map((d: { code: string }) => d.code)).toEqual([
                'NL.W0700',
                'NL.E0203',
            ]);
        });
    });

    // An option error raised after validation still follows the warnings
    // document, and --verbose's locale line still follows it, with or
    // without includes (the resolver runs during validation).
    for (const withInclude of [false, true]) {
        it(`JSON warnings precede later option errors and the locale line (include: ${withInclude})`, async () => {
            await withTempDir(async (dir) => {
                await writeFiles(dir, {
                    'parent.nowline': [
                        ...(withInclude ? ['include "./child.nowline"'] : []),
                        'roadmap r "R" start:2026-01-05',
                        'swimlane a "A"',
                        '  item x duration:1w sizee:l',
                        '',
                    ].join('\n'),
                    'child.nowline': 'swimlane c "C"\n  item y duration:1w\n',
                });
                const base = ['parent.nowline', '-o', '-', '--diagnostic-format', 'json'];
                const ok = await runCliBuilt(base, { cwd: dir, env: NO_LOCALE_ENV });
                expect(ok.exitCode).toBe(0);
                expect(ok.stderr.startsWith('{')).toBe(true);

                const margin = await runCliBuilt([...base, '--margin', 'bogus'], {
                    cwd: dir,
                    env: NO_LOCALE_ENV,
                });
                expect(margin.exitCode).toBe(2);
                expect(margin.stderr.startsWith(ok.stderr)).toBe(true);
                expect(margin.stderr.slice(ok.stderr.length)).toMatch(
                    /^nowline: --margin applies to pdf and pptx output, not svg\.\n$/,
                );

                const pageSize = await runCliBuilt([...base, '--page-size', 'bogus'], {
                    cwd: dir,
                    env: NO_LOCALE_ENV,
                });
                expect(pageSize.exitCode).toBe(2);
                expect(pageSize.stderr.startsWith(ok.stderr)).toBe(true);
                expect(pageSize.stderr.slice(ok.stderr.length)).toMatch(
                    /^nowline: --page-size applies to pdf and pptx output, not svg\.\n$/,
                );

                const verbose = await runCliBuilt([...base, '--verbose'], {
                    cwd: dir,
                    env: NO_LOCALE_ENV,
                });
                expect(verbose.exitCode).toBe(0);
                expect(verbose.stderr).toBe(
                    `nowline: config=none\nnowline: format=svg (resolved)\n${ok.stderr}nowline: locale=en-US (default)\n`,
                );
            });
        });
    }

    // The committed renderer snapshots predate waves; the CLI writes the same
    // bytes plus a trailing newline, for a plain file and one with includes.
    for (const name of ['minimal', 'isolate-include']) {
        it(`${name}: a file with no waves renders byte-identically`, async () => {
            const snapshot = await fs.readFile(
                path.join(
                    packageRoot,
                    '..',
                    'integration-tests',
                    'test',
                    '__snapshots__',
                    `${name}.svg`,
                ),
                'utf-8',
            );
            const input = path.join(examplesDir, `${name}.nowline`);
            const r = await runCliBuilt([input, '-o', '-', '--now', '2026-02-09']);
            expect(r.exitCode).toBe(0);
            expect(r.stderr).toBe('');
            expect(r.stdout).toBe(`${snapshot}\n`);
            const json = await runCliBuilt([input, '-o', '-', '--diagnostic-format', 'json']);
            expect(json.exitCode).toBe(0);
            expect(json.stderr).toBe('');
        });
    }
});

// References never cross a file boundary (specs/dsl.md, Reference rule 1): an
// included file's unresolved `after:` is NL.E0302 at the child path and at the
// property the validator points at, exit 1, under merge and isolate.
// roadmap:ignore drops the child's content.
describeBuilt('render: unresolved references in an included file', () => {
    const NO_LOCALE_ENV = { LC_ALL: '', LC_MESSAGES: '', LANG: '' };
    const host = (mode: string) =>
        [
            'nowline v1',
            '',
            `include "./child.nowline" roadmap:${mode}`,
            '',
            'roadmap host "Host" start:2026-01-05',
            '',
            'anchor launch "Launch" date:2026-01-05',
            '',
            'swimlane core "Core"',
            '  item api "API" duration:3w after:launch',
            '',
        ].join('\n');
    const child = [
        'nowline v1',
        '',
        'roadmap child "Child" start:2026-01-05',
        '',
        'anchor kickoff "Kickoff" date:2026-01-12',
        '',
        'swimlane plugin "Plugin"',
        '  item alpha "Plugin alpha" duration:3w after:launch',
        '',
    ].join('\n');
    const message = tr('en-US', 'NL.E0302', { key: 'after', value: 'launch' });

    async function run(mode: string, extra: string[] = [], input = 'host.nowline') {
        let result: Awaited<ReturnType<typeof runCliBuilt>> | undefined;
        await withTempDir(async (dir) => {
            await fs.writeFile(path.join(dir, 'host.nowline'), host(mode));
            await fs.writeFile(path.join(dir, 'child.nowline'), child);
            result = await runCliBuilt([input, '-n', ...extra], {
                cwd: dir,
                env: NO_LOCALE_ENV,
            });
        });
        return result!;
    }

    for (const mode of ['isolate', 'merge']) {
        it(`roadmap:${mode} fails with NL.E0302 in the child (exit 1)`, async () => {
            const r = await run(mode);
            expect(r.exitCode).toBe(1);
            expect(r.stderr).toContain(`child.nowline:8:41 error: ${message}`);
        });
    }

    it('points at the same column and span as validating the child itself', async () => {
        const json = ['--diagnostic-format', 'json'];
        const routed = JSON.parse((await run('merge', json)).stderr).diagnostics;
        const validated = JSON.parse(
            (await run('merge', json, 'child.nowline')).stderr,
        ).diagnostics;
        expect(routed).toEqual(validated);
        // The span covers `after:launch`, not the whole item line.
        expect(routed[0].span).toEqual({
            start: { line: 8, column: 41 },
            end: { line: 8, column: 41 + 'after:launch'.length },
        });
        // The text frame underlines the same characters.
        const text = await run('merge');
        const frame = (await run('merge', [], 'child.nowline')).stderr;
        expect(text.stderr).toBe(frame);
    });

    it('--diagnostic-format json carries the code and the child file', async () => {
        const r = await run('merge', ['--diagnostic-format', 'json']);
        expect(r.exitCode).toBe(1);
        const doc = JSON.parse(r.stderr);
        expect(
            doc.diagnostics.map((d: { file: string; line: number; code: string }) => [
                d.file,
                d.line,
                d.code,
            ]),
        ).toEqual([['child.nowline', 8, 'NL.E0302']]);
    });

    it('roadmap:ignore stays silent (exit 0)', async () => {
        const r = await run('ignore');
        expect(r.exitCode).toBe(0);
        expect(r.stderr).toBe('');
    });
});

// The render-time non-working display (specs/working-calendar.md §4.2; m2p
// phase 4). Precedence: --non-working, then the file's
// `default roadmap non-working:` key, then hide. "Unset" is undefined, so the
// file key still applies when the flag is omitted.
describeBuilt('render: --non-working', () => {
    const BODY = [
        'roadmap r "R" start:2026-01-05 scale:1w calendar:business',
        '',
        'swimlane a "A"',
        '  item w1 "W1" duration:1w',
        '  item w2 "W2" duration:1w',
        '',
    ].join('\n');
    const PLAIN = `nowline v1\n\n${BODY}`;
    const FILE_SHOW = `nowline v1\n\nconfig\n\ndefault roadmap non-working:show\n\n${BODY}`;
    const LAYER = 'data-layer="non-working"';

    it('--non-working show adds the non-working layer', async () => {
        const r = await runCliBuilt(['-', '-o', '-', '--now', '-', '--non-working', 'show'], {
            stdin: PLAIN,
        });
        expect(r.exitCode).toBe(0);
        expect(r.stdout).toContain(LAYER);
    });

    it('a file key show with no flag has the layer', async () => {
        const r = await runCliBuilt(['-', '-o', '-', '--now', '-'], { stdin: FILE_SHOW });
        expect(r.exitCode).toBe(0);
        expect(r.stdout).toContain(LAYER);
    });

    it('a file key show with --non-working hide has no layer', async () => {
        const r = await runCliBuilt(['-', '-o', '-', '--now', '-', '--non-working', 'hide'], {
            stdin: FILE_SHOW,
        });
        expect(r.exitCode).toBe(0);
        expect(r.stdout).not.toContain(LAYER);
    });

    it('an invalid value fails with exit 2 and names the accepted values', async () => {
        const r = await runCliBuilt(['-', '-o', '-', '--non-working', 'maybe'], { stdin: PLAIN });
        expect(r.exitCode).toBe(2);
        expect(r.stderr).toContain(
            'nowline: invalid --non-working "maybe". Expected hide or show.',
        );
        expect(r.stdout).toBe('');
    });

    it('an empty value is unset, so the file key still applies', async () => {
        const r = await runCliBuilt(['-', '-o', '-', '--now', '-', '--non-working', ''], {
            stdin: FILE_SHOW,
        });
        expect(r.exitCode).toBe(0);
        expect(r.stdout).toContain(LAYER);
    });
});

describeBuilt('roadmap logo: (requires `pnpm build`)', () => {
    const logoDsl = (ref: string): string =>
        `nowline v1\n\nroadmap r "R" logo:"${ref}" start:2026-01-05\n\nswimlane a "A"\n  item x duration:1w\n`;

    it('embeds the logo scaled to logo-size, aspect ratio kept', async () => {
        await withTempDir(async (dir) => {
            await fs.writeFile(
                path.join(dir, 'acme.svg'),
                '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 100"><rect width="300" height="100"/></svg>',
            );
            await fs.writeFile(path.join(dir, 'r.nowline'), logoDsl('./acme.svg'));
            const r = await runCliBuilt(['r.nowline', '-o', '-'], { cwd: dir });
            expect(r.exitCode).toBe(0);
            expect(r.stderr).toBe('');
            expect(r.stdout).toMatch(/<svg data-layer="logo" height="36"[^>]* width="108"/);
        });
    });

    it('warns on a missing logo and renders without it', async () => {
        await withTempDir(async (dir) => {
            await fs.writeFile(path.join(dir, 'r.nowline'), logoDsl('./missing.svg'));
            const r = await runCliBuilt(['r.nowline', '-o', '-'], { cwd: dir });
            expect(r.exitCode).toBe(0);
            expect(r.stderr).toContain('warning: logo file not found: ./missing.svg');
            expect(r.stdout).toContain('</svg>');
            expect(r.stdout).not.toContain('data-layer="logo"');
        });
    });

    it('treats a URL as a path that does not resolve', async () => {
        await withTempDir(async (dir) => {
            await fs.writeFile(
                path.join(dir, 'r.nowline'),
                logoDsl('https://example.com/acme.svg'),
            );
            const r = await runCliBuilt(['r.nowline', '-o', '-'], { cwd: dir });
            expect(r.exitCode).toBe(0);
            expect(r.stderr).toContain(
                'warning: logo file not found: https://example.com/acme.svg',
            );
            expect(r.stdout).not.toContain('data-layer="logo"');
        });
    });

    it('passes --strict with an editor-saved SVG and keeps its colors', async () => {
        await withTempDir(async (dir) => {
            await fs.writeFile(
                path.join(dir, 'acme.svg'),
                '<?xml version="1.0"?>\n<svg width="120mm" height="40mm" viewBox="0 0 120 40" version="1.1" ' +
                    'xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" xmlns="http://www.w3.org/2000/svg">' +
                    '<g inkscape:groupmode="layer"><rect style="fill:#1e3a8a;stroke:none" width="120" height="40"/></g></svg>',
            );
            await fs.writeFile(path.join(dir, 'r.nowline'), logoDsl('./acme.svg'));
            const r = await runCliBuilt(['r.nowline', '-o', '-', '--strict'], { cwd: dir });
            expect(r.exitCode).toBe(0);
            expect(r.stderr).toBe('');
            expect(r.stdout).toContain('fill="#1e3a8a"');
        });
    });

    it('reports removed SVG content in one line, and fails it under --strict', async () => {
        await withTempDir(async (dir) => {
            await fs.writeFile(
                path.join(dir, 'acme.svg'),
                '<svg viewBox="0 0 3 1"><script>alert(1)</script><rect onclick="x()" width="3" height="1"/></svg>',
            );
            await fs.writeFile(path.join(dir, 'r.nowline'), logoDsl('./acme.svg'));
            const line =
                'logo ./acme.svg: removed unsupported SVG content: <script>, event handler onclick';
            const warned = await runCliBuilt(['r.nowline', '-o', '-'], { cwd: dir });
            expect(warned.exitCode).toBe(0);
            expect(warned.stderr.trim()).toBe(`warning: ${line}`);
            expect(warned.stdout).toContain('data-layer="logo"');
            const strict = await runCliBuilt(['r.nowline', '-o', '-', '--strict'], { cwd: dir });
            expect(strict.exitCode).toBe(3);
            expect(strict.stderr).toContain(line);
        });
    });

    it('fails a missing logo under --strict', async () => {
        await withTempDir(async (dir) => {
            await fs.writeFile(path.join(dir, 'r.nowline'), logoDsl('./missing.svg'));
            const r = await runCliBuilt(['r.nowline', '-o', '-', '--strict'], { cwd: dir });
            // An exporter pipeline failure (specs/cli.md § Exit codes).
            expect(r.exitCode).toBe(3);
            expect(r.stderr).toContain('logo file not found: ./missing.svg');
        });
    });
});

describeBuilt('default output that is the input (r1.f12)', () => {
    const dsl =
        '// leading comment\nnowline v1\n\nroadmap r1 "R"\n\nswimlane a "A"\n  item x duration:1w\n// trailing comment\n';

    it('exits 2 and leaves the input untouched for -f nowline in the input directory', async () => {
        await withTempDir(async (dir) => {
            const input = path.join(dir, 'x.nowline');
            await fs.writeFile(input, dsl);
            const r = await runCliBuilt(['x.nowline', '-f', 'nowline'], { cwd: dir });
            expect(r.exitCode).toBe(2);
            expect(r.stderr).toContain('-o -');
            expect(r.stderr).toContain('-o <path>');
            expect(await fs.readFile(input, 'utf-8')).toBe(dsl);
        });
    });

    it('catches ./x.nowline and an absolute path to the same file', async () => {
        await withTempDir(async (dir) => {
            const input = path.join(dir, 'x.nowline');
            await fs.writeFile(input, dsl);
            for (const arg of ['./x.nowline', input]) {
                const r = await runCliBuilt([arg, '-f', 'nowline'], { cwd: dir });
                expect(r.exitCode).toBe(2);
            }
            expect(await fs.readFile(input, 'utf-8')).toBe(dsl);
        });
    });

    // Creating a symlink needs a privilege Windows CI does not always grant.
    it.skipIf(process.platform === 'win32')(
        'catches a symlinked input whose default output is the link target',
        async () => {
            await withTempDir(async (dir) => {
                const real = path.join(dir, 'real');
                const work = path.join(dir, 'work');
                await fs.mkdir(real);
                await fs.mkdir(work);
                const target = path.join(real, 'x.nowline');
                await fs.writeFile(target, dsl);
                // The default output <work>/x.nowline is itself a symlink to the input.
                await fs.symlink(target, path.join(work, 'x.nowline'));
                const r = await runCliBuilt([target, '-f', 'nowline'], { cwd: work });
                expect(r.exitCode).toBe(2);
                expect(await fs.readFile(target, 'utf-8')).toBe(dsl);
            });
        },
    );

    it('catches a .json input rendered with -f json from its own directory', async () => {
        await withTempDir(async (dir) => {
            const conv = await runCliBuilt(['-', '-f', 'json', '-o', 'x.json'], {
                stdin: dsl,
                cwd: dir,
            });
            expect(conv.exitCode).toBe(0);
            const before = await fs.readFile(path.join(dir, 'x.json'), 'utf-8');
            const r = await runCliBuilt(['x.json', '-f', 'json'], { cwd: dir });
            expect(r.exitCode).toBe(2);
            expect(await fs.readFile(path.join(dir, 'x.json'), 'utf-8')).toBe(before);
        });
    });

    it('still renders into cwd when the input is elsewhere or the format differs', async () => {
        await withTempDir(async (dir) => {
            await fs.writeFile(path.join(dir, 'x.nowline'), dsl);
            const svg = await runCliBuilt(['x.nowline'], { cwd: dir });
            expect(svg.exitCode).toBe(0);
            expect(existsSync(path.join(dir, 'x.svg'))).toBe(true);
            const sub = path.join(dir, 'out');
            await fs.mkdir(sub);
            const other = await runCliBuilt(['../x.nowline', '-f', 'nowline'], { cwd: sub });
            expect(other.exitCode).toBe(0);
            expect(existsSync(path.join(sub, 'x.nowline'))).toBe(true);
        });
    });

    it('an explicit -o naming the input still writes it', async () => {
        await withTempDir(async (dir) => {
            const input = path.join(dir, 'x.nowline');
            await fs.writeFile(input, dsl);
            const r = await runCliBuilt(['x.nowline', '-f', 'nowline', '-o', 'x.nowline'], {
                cwd: dir,
            });
            expect(r.exitCode).toBe(0);
            expect(await fs.readFile(input, 'utf-8')).not.toContain('// leading comment');
        });
    });

    it('-o - still prints to stdout for the input directory', async () => {
        await withTempDir(async (dir) => {
            const input = path.join(dir, 'x.nowline');
            await fs.writeFile(input, dsl);
            const r = await runCliBuilt(['x.nowline', '-f', 'nowline', '-o', '-'], { cwd: dir });
            expect(r.exitCode).toBe(0);
            expect(r.stdout).toContain('roadmap r1');
            expect(await fs.readFile(input, 'utf-8')).toBe(dsl);
        });
    });

    it('--dry-run writes nothing, so it is not refused', async () => {
        await withTempDir(async (dir) => {
            await fs.writeFile(path.join(dir, 'x.nowline'), dsl);
            const r = await runCliBuilt(['x.nowline', '-f', 'nowline', '--dry-run'], {
                cwd: dir,
            });
            expect(r.exitCode).toBe(0);
        });
    });

    it('stdin is unaffected: it writes roadmap.<ext> even when that file exists', async () => {
        await withTempDir(async (dir) => {
            await fs.writeFile(path.join(dir, 'roadmap.nowline'), 'stale');
            const r = await runCliBuilt(['-', '-f', 'nowline'], { stdin: dsl, cwd: dir });
            expect(r.exitCode).toBe(0);
            expect(await fs.readFile(path.join(dir, 'roadmap.nowline'), 'utf-8')).toContain(
                'roadmap r1',
            );
        });
    });
});
