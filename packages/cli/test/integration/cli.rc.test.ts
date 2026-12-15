import { existsSync, promises as fs } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { packageRoot, runCliBuilt, withTempDir } from '../helpers.js';

const distEntry = path.join(packageRoot, 'dist', 'index.js');
const hasBuild = existsSync(distEntry);
const describeBuilt = hasBuild ? describe : describe.skip;

const SAMPLE = 'nowline v1\n\nroadmap r "R"\n\nswimlane a "A"\n  item x duration:1w\n';

/**
 * Writes `sample.nowline` and a `.nowlinerc` with `rc` into a temp dir, then
 * renders the sample to stdout with `extraArgs`. The rc sits next to the
 * input, so it is the nearest one the walk-up finds.
 */
async function renderWithRc(rc: string, extraArgs: string[] = []) {
    return withTempDir(async (dir) => {
        await fs.writeFile(path.join(dir, 'sample.nowline'), SAMPLE);
        await fs.writeFile(path.join(dir, '.nowlinerc'), rc);
        return runCliBuilt(['sample.nowline', '-o', '-', ...extraArgs], { cwd: dir });
    });
}

describeBuilt('.nowlinerc render keys (requires `pnpm build`)', () => {
    it('rc theme: dark renders dark with no -t', async () => {
        const r = await renderWithRc('theme: dark\n');
        expect(r.exitCode).toBe(0);
        expect(r.stdout).toContain('data-theme="dark"');
    });

    it('-t light overrides the rc theme', async () => {
        const r = await renderWithRc('theme: dark\n', ['-t', 'light']);
        expect(r.exitCode).toBe(0);
        expect(r.stdout).toContain('data-theme="light"');
    });

    it('rc theme: greyscale (UK alias) canonicalizes to grayscale', async () => {
        const r = await renderWithRc('{"theme": "Greyscale"}');
        expect(r.exitCode).toBe(0);
        expect(r.stdout).toContain('data-theme="grayscale"');
    });

    it('an invalid rc theme is an input error naming .nowlinerc', async () => {
        const r = await renderWithRc('theme: sepia\n');
        expect(r.exitCode).toBe(2);
        expect(r.stderr).toContain(
            'invalid .nowlinerc theme "sepia". Expected light, dark, or grayscale.',
        );
    });

    it('a valid -t wins over an invalid rc theme', async () => {
        const r = await renderWithRc('theme: sepia\n', ['-t', 'dark']);
        expect(r.exitCode).toBe(0);
        expect(r.stdout).toContain('data-theme="dark"');
    });

    it('an invalid rc width is an input error naming .nowlinerc', async () => {
        const r = await renderWithRc('width: 100\n');
        expect(r.exitCode).toBe(2);
        expect(r.stderr).toContain('invalid .nowlinerc width "100". Must be an integer ≥ 320.');
    });

    const PDF = ['-f', 'pdf', '--headless'];

    it('an invalid rc pdf: orientation is an input error naming .nowlinerc', async () => {
        const r = await renderWithRc('pdf:\n  orientation: sideways\n', PDF);
        expect(r.exitCode).toBe(2);
        expect(r.stderr).toContain('invalid .nowlinerc pdf.orientation "sideways".');
    });

    it('an invalid rc pdf: margin is an input error naming .nowlinerc', async () => {
        const r = await renderWithRc('pdf:\n  margin: wide\n', PDF);
        expect(r.exitCode).toBe(2);
        expect(r.stderr).toContain('invalid .nowlinerc pdf.margin "wide"');
    });

    it('an invalid rc pdf: page-size is an input error naming .nowlinerc', async () => {
        const r = await renderWithRc('pdf:\n  page-size: huge\n', PDF);
        expect(r.exitCode).toBe(2);
        expect(r.stderr).toContain('invalid .nowlinerc pdf.page-size "huge": expected preset');
    });

    it('a page block is read only for its own format', async () => {
        const svg = await renderWithRc('pdf:\n  page-size: huge\n');
        expect(svg.exitCode).toBe(0);
        const pdf = await renderWithRc('pptx:\n  page-size: huge\n', PDF);
        expect(pdf.exitCode).toBe(0);
    });

    it('a valid --page-size wins over an invalid rc pdf: page-size', async () => {
        const r = await renderWithRc('pdf:\n  page-size: huge\n', [...PDF, '--page-size', 'a4']);
        expect(r.exitCode).toBe(0);
    });

    // Removed and misplaced keys (specs/paged-export.md D11).
    it('a renamed key is an input error naming the file and every replacement', async () => {
        const r = await renderWithRc('defaultFormat: svg\npdfPageSize: a4\ntheme: dark\n');
        expect(r.exitCode).toBe(2);
        expect(r.stderr).toMatch(
            /^nowline: .*\.nowlinerc: renamed keys: defaultFormat is now format; pdfPageSize is now pdf: page-size\.\n$/,
        );
    });

    it('a page key at the top level and an unknown block key are input errors, one line each', async () => {
        const r = await renderWithRc('margin: 1in\npptx:\n  orientation: portrait\n');
        expect(r.exitCode).toBe(2);
        const lines = r.stderr.trimEnd().split('\n');
        expect(lines).toHaveLength(2);
        expect(lines[0]).toMatch(/\.nowlinerc: margin goes under pdf: or pptx:\.$/);
        expect(lines[1]).toMatch(
            /\.nowlinerc: unknown key pptx: orientation\. Keys under pptx: are page-size, margin\.$/,
        );
    });

    it('the renamed format key sets the default format', async () => {
        const r = await renderWithRc('format: mermaid\n');
        expect(r.exitCode).toBe(0);
        expect(r.stdout).toContain('```mermaid');
    });

    // A rc that exists but cannot be parsed is a usage error, not an ignored
    // file (specs/cli.md): the user would otherwise render with settings they
    // believe they changed.
    it('a malformed YAML .nowlinerc is a usage error naming the file and reason', async () => {
        const r = await withTempDir(async (dir) => {
            await fs.writeFile(path.join(dir, 'sample.nowline'), SAMPLE);
            await fs.writeFile(path.join(dir, '.nowlinerc'), 'theme: [dark\n');
            const result = await runCliBuilt(['sample.nowline', '-o', '-'], { cwd: dir });
            return { ...result, rcPath: path.join(dir, '.nowlinerc') };
        });
        expect(r.exitCode).toBe(2);
        expect(r.stderr).toContain('nowline: invalid .nowlinerc: Invalid YAML in');
        expect(r.stderr).toContain(r.rcPath);
        expect(r.stdout).toBe('');
    });

    it('a malformed JSON .nowlinerc is a usage error naming the file and reason', async () => {
        const r = await renderWithRc('{"theme": "dark",}');
        expect(r.exitCode).toBe(2);
        expect(r.stderr).toContain('nowline: invalid .nowlinerc: Invalid JSON in');
        expect(r.stderr).toContain('.nowlinerc');
    });

    it('a .nowlinerc whose top level is not an object is a usage error', async () => {
        const r = await renderWithRc('- dark\n- light\n');
        expect(r.exitCode).toBe(2);
        expect(r.stderr).toContain('nowline: invalid .nowlinerc: Invalid .nowlinerc: top-level');
    });

    it('a missing .nowlinerc still renders', async () => {
        const r = await withTempDir(async (dir) => {
            await fs.writeFile(path.join(dir, 'sample.nowline'), SAMPLE);
            return runCliBuilt(['sample.nowline', '-o', '-'], { cwd: dir });
        });
        expect(r.exitCode).toBe(0);
        expect(r.stdout).toContain('<svg');
    });
});
