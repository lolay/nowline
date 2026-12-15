// Integration tests for the m2c export formats: html, mermaid, msproj,
// png, pdf, xlsx, pptx. Each spins up the built CLI from `dist/` and asserts the
// resulting bytes carry the format's magic / shape, the file is written
// where requested, and exit code is 0.

import { existsSync, promises as fs } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { examplesDir, packageRoot, runCliBuilt, withTempDir } from '../helpers.js';

const distEntry = path.join(packageRoot, 'dist', 'index.js');
const hasBuild = existsSync(distEntry);
const describeBuilt = hasBuild ? describe : describe.skip;

const sampleInput = path.join(examplesDir, 'minimal.nowline');

describeBuilt('m2c — HTML', () => {
    it('writes a self-contained HTML page', async () => {
        await withTempDir(async (dir) => {
            const r = await runCliBuilt([sampleInput, '-f', 'html', '-o', 'out.html'], {
                cwd: dir,
            });
            expect(r.exitCode).toBe(0);
            const html = await fs.readFile(path.join(dir, 'out.html'), 'utf-8');
            expect(html).toContain('<!DOCTYPE html>');
            expect(html).toContain('<svg');
            expect(html).toContain('id="nowline-viewport"');
        });
    });

    it('-o foo.html infers HTML format', async () => {
        await withTempDir(async (dir) => {
            const r = await runCliBuilt([sampleInput, '-o', 'foo.html'], { cwd: dir });
            expect(r.exitCode).toBe(0);
            expect(existsSync(path.join(dir, 'foo.html'))).toBe(true);
        });
    });
});

describeBuilt('m2c — Mermaid', () => {
    it('writes a markdown file with a fenced gantt block', async () => {
        await withTempDir(async (dir) => {
            const r = await runCliBuilt([sampleInput, '-f', 'mermaid', '-o', 'out.md'], {
                cwd: dir,
            });
            expect(r.exitCode).toBe(0);
            const md = await fs.readFile(path.join(dir, 'out.md'), 'utf-8');
            expect(md).toContain('```mermaid');
            expect(md).toContain('gantt');
        });
    });

    it('aliases md / markdown to mermaid', async () => {
        await withTempDir(async (dir) => {
            const r = await runCliBuilt([sampleInput, '-f', 'md', '-o', '-'], { cwd: dir });
            expect(r.exitCode).toBe(0);
            expect(r.stdout).toContain('gantt');
        });
    });
});

describeBuilt('m2c — MS Project XML', () => {
    it('-f msproj writes an MS Project XML file', async () => {
        await withTempDir(async (dir) => {
            const r = await runCliBuilt([sampleInput, '-f', 'msproj', '-o', 'plan.xml'], {
                cwd: dir,
            });
            expect(r.exitCode).toBe(0);
            const xml = await fs.readFile(path.join(dir, 'plan.xml'), 'utf-8');
            expect(xml.startsWith('<?xml')).toBe(true);
            expect(xml).toContain('<Project xmlns="http://schemas.microsoft.com/project">');
        });
    });

    it('-f ms-project (alias) writes an MS Project XML file', async () => {
        await withTempDir(async (dir) => {
            const r = await runCliBuilt([sampleInput, '-f', 'ms-project', '-o', 'plan.xml'], {
                cwd: dir,
            });
            expect(r.exitCode).toBe(0);
            const xml = await fs.readFile(path.join(dir, 'plan.xml'), 'utf-8');
            expect(xml).toContain('<Project xmlns="http://schemas.microsoft.com/project">');
        });
    });
    it('--start sets the project start date', async () => {
        const r = await runCliBuilt([
            sampleInput,
            '-f',
            'msproj',
            '-o',
            '-',
            '--start',
            '2027-03-01',
        ]);
        expect(r.exitCode).toBe(0);
        expect(r.stdout).toContain('<StartDate>2027-03-01');
    });

    // `--start` is checked with the other format-specific settings, so a bad
    // value is the same usage error whatever the format (r1.f20): it used to
    // exit 0 for svg and 3 for msproj.
    for (const format of ['svg', 'msproj', 'nowline']) {
        for (const start of ['notadate', '2026-02-30']) {
            it(`rejects --start ${start} as an input error (-f ${format})`, async () => {
                const r = await runCliBuilt([
                    sampleInput,
                    '-f',
                    format,
                    '-o',
                    '-',
                    '--start',
                    start,
                ]);
                expect(r.exitCode).toBe(2);
                expect(r.stderr).toContain(
                    `nowline: invalid --start "${start}". Expected YYYY-MM-DD, a real calendar date.`,
                );
                expect(r.stdout).toBe('');
            });
        }
    }
});

describeBuilt('m2c — PNG', () => {
    it('-f png renders a PNG (PK signature)', async () => {
        await withTempDir(async (dir) => {
            const r = await runCliBuilt([sampleInput, '-f', 'png', '-o', 'pic.png', '--headless'], {
                cwd: dir,
            });
            expect(r.exitCode).toBe(0);
            const bytes = await fs.readFile(path.join(dir, 'pic.png'));
            expect(bytes[0]).toBe(0x89);
            expect(bytes[1]).toBe(0x50); // P
            expect(bytes[2]).toBe(0x4e); // N
            expect(bytes[3]).toBe(0x47); // G
        });
    });

    it('refuses PNG to a TTY stdout', async () => {
        // We can't easily simulate a TTY in spawn, but `-o -` non-TTY should
        // still write bytes. Verify the no-TTY path here.
        const r = await runCliBuilt([sampleInput, '-f', 'png', '-o', '-', '--headless']);
        expect(r.exitCode).toBe(0);
    });
});

describeBuilt('m2c — PDF', () => {
    it('-f pdf writes a PDF (header %PDF-)', async () => {
        await withTempDir(async (dir) => {
            const r = await runCliBuilt([sampleInput, '-f', 'pdf', '-o', 'doc.pdf', '--headless'], {
                cwd: dir,
            });
            expect(r.exitCode).toBe(0);
            const bytes = await fs.readFile(path.join(dir, 'doc.pdf'));
            expect(bytes.toString('latin1', 0, 5)).toBe('%PDF-');
        });
    });

    it('--page-size a4 + --orientation portrait flows through', async () => {
        await withTempDir(async (dir) => {
            const r = await runCliBuilt(
                [
                    sampleInput,
                    '-f',
                    'pdf',
                    '-o',
                    'a4.pdf',
                    '--page-size',
                    'a4',
                    '--orientation',
                    'portrait',
                    '--headless',
                ],
                { cwd: dir },
            );
            expect(r.exitCode).toBe(0);
            const bytes = await fs.readFile(path.join(dir, 'a4.pdf'));
            const text = bytes.toString('latin1');
            expect(text).toMatch(/\/MediaBox \[0 0 595\.\d+ 841\.\d+\]/);
        });
    });

    it('--margin parses unit-tagged lengths', async () => {
        await withTempDir(async (dir) => {
            const r = await runCliBuilt(
                [sampleInput, '-f', 'pdf', '-o', 'm.pdf', '--margin', '0.25in', '--headless'],
                { cwd: dir },
            );
            expect(r.exitCode).toBe(0);
        });
    });

    it('exits with code 3 (OutputError) when margin is too big', async () => {
        await withTempDir(async (dir) => {
            const r = await runCliBuilt(
                [sampleInput, '-f', 'pdf', '-o', 'big.pdf', '--margin', '4000pt', '--headless'],
                { cwd: dir },
            );
            expect(r.exitCode).toBe(3);
            expect(r.stderr).toMatch(/consumes the entire/i);
        });
    });
});

describeBuilt('m2c — XLSX', () => {
    it('-f xlsx writes a zip-format workbook (PK signature)', async () => {
        await withTempDir(async (dir) => {
            const r = await runCliBuilt([sampleInput, '-f', 'xlsx', '-o', 'data.xlsx'], {
                cwd: dir,
            });
            expect(r.exitCode).toBe(0);
            const bytes = await fs.readFile(path.join(dir, 'data.xlsx'));
            expect(bytes[0]).toBe(0x50); // P
            expect(bytes[1]).toBe(0x4b); // K
            expect(bytes[2]).toBe(0x03);
            expect(bytes[3]).toBe(0x04);
        });
    });

    it('-o report.xlsx infers xlsx format', async () => {
        await withTempDir(async (dir) => {
            const r = await runCliBuilt([sampleInput, '-o', 'report.xlsx'], { cwd: dir });
            expect(r.exitCode).toBe(0);
            expect(existsSync(path.join(dir, 'report.xlsx'))).toBe(true);
        });
    });
});

describeBuilt('m2c — PPTX', () => {
    it('-f pptx writes a one-slide zip package (PK signature)', async () => {
        await withTempDir(async (dir) => {
            const r = await runCliBuilt([sampleInput, '-f', 'pptx', '-o', 'deck.pptx'], {
                cwd: dir,
            });
            expect(r.exitCode).toBe(0);
            const bytes = await fs.readFile(path.join(dir, 'deck.pptx'));
            expect(bytes[0]).toBe(0x50); // P
            expect(bytes[1]).toBe(0x4b); // K
            expect(bytes[2]).toBe(0x03);
            expect(bytes[3]).toBe(0x04);
            expect(Buffer.from(bytes).includes('ppt/slides/slide1.xml')).toBe(true);
        });
    });

    it('-o deck.pptx infers pptx format, and -f powerpoint names it', async () => {
        await withTempDir(async (dir) => {
            const inferred = await runCliBuilt([sampleInput, '-o', 'deck.pptx'], { cwd: dir });
            expect(inferred.exitCode).toBe(0);
            expect(existsSync(path.join(dir, 'deck.pptx'))).toBe(true);
            const aliased = await runCliBuilt([sampleInput, '-f', 'powerpoint', '-o', 'a'], {
                cwd: dir,
            });
            expect(aliased.exitCode).toBe(0);
            expect(existsSync(path.join(dir, 'a.pptx'))).toBe(true);
        });
    });

    it('--page-size changes the slide', async () => {
        await withTempDir(async (dir) => {
            const def = await runCliBuilt([sampleInput, '-o', 'def.pptx'], { cwd: dir });
            const std = await runCliBuilt(
                [sampleInput, '-o', 'std.pptx', '--page-size', 'standard'],
                { cwd: dir },
            );
            const wide = await runCliBuilt(
                [sampleInput, '-o', 'wide.pptx', '--page-size', '16:9', '--margin', 'blank'],
                { cwd: dir },
            );
            expect(def.exitCode).toBe(0);
            expect(std.exitCode).toBe(0);
            expect(wide.exitCode).toBe(0);
            const defBytes = await fs.readFile(path.join(dir, 'def.pptx'));
            const stdBytes = await fs.readFile(path.join(dir, 'std.pptx'));
            const wideBytes = await fs.readFile(path.join(dir, 'wide.pptx'));
            expect(stdBytes.equals(defBytes)).toBe(false);
            // widescreen and blank are the defaults: the same bytes.
            expect(wideBytes.equals(defBytes)).toBe(true);
        });
    });

    it('a PDF preset is not a slide size (exit 2, listing the slide forms)', async () => {
        await withTempDir(async (dir) => {
            const r = await runCliBuilt(
                [sampleInput, '-f', 'pptx', '-o', 'a4.pptx', '--page-size', 'a4'],
                { cwd: dir },
            );
            expect(r.exitCode).toBe(2);
            expect(r.stderr).toContain(
                'nowline: invalid --page-size "a4" for pptx. Expected widescreen (16:9), standard (4:3), 16:10, google, a ratio like 3:2, WxH with a unit, or content.',
            );
            expect(existsSync(path.join(dir, 'a4.pptx'))).toBe(false);
        });
    });

    it('a slide outside 1 to 56 in is an input error (exit 2), not an output error', async () => {
        await withTempDir(async (dir) => {
            const r = await runCliBuilt(
                [sampleInput, '-f', 'pptx', '-o', 'huge.pptx', '--page-size', '60x10in'],
                { cwd: dir },
            );
            expect(r.exitCode).toBe(2);
            expect(r.stderr).toContain(
                'nowline: invalid --page-size "60x10in": the slide would be 60x10in; each side must be 1 to 56 in',
            );
            expect(existsSync(path.join(dir, 'huge.pptx'))).toBe(false);
        });
    });
});

describeBuilt('m2c — flags', () => {
    it('rejects invalid --orientation', async () => {
        const r = await runCliBuilt([
            sampleInput,
            '-f',
            'pdf',
            '-o',
            '-',
            '--orientation',
            'sideways',
            '--headless',
        ]);
        expect(r.exitCode).toBe(2);
        expect(r.stderr).toMatch(/orientation/i);
    });

    it('rejects invalid --margin', async () => {
        const r = await runCliBuilt([
            sampleInput,
            '-f',
            'pdf',
            '-o',
            '-',
            '--margin',
            'not-a-length',
            '--headless',
        ]);
        expect(r.exitCode).toBe(2);
        expect(r.stderr).toMatch(/margin/i);
    });

    it('rejects invalid --page-size as an input error (-f pdf)', async () => {
        const r = await runCliBuilt([
            sampleInput,
            '-f',
            'pdf',
            '-o',
            '-',
            '--page-size',
            'huge',
            '--headless',
        ]);
        expect(r.exitCode).toBe(2);
        expect(r.stderr).toContain(
            'nowline: invalid --page-size "huge" for pdf. Expected letter (default), legal,',
        );
    });

    // specs/paged-export.md Q3: a page flag with a format that doesn't page is
    // an error, even when its value is valid.
    for (const [flag, value, formats] of [
        ['--page-size', 'letter', 'pdf and pptx'],
        ['--margin', '1in', 'pdf and pptx'],
        ['--orientation', 'auto', 'pdf'],
    ] as const) {
        it(`rejects ${flag} with -f svg`, async () => {
            const r = await runCliBuilt([sampleInput, '-f', 'svg', '-o', '-', flag, value]);
            expect(r.exitCode).toBe(2);
            expect(r.stderr).toBe(`nowline: ${flag} applies to ${formats} output, not svg.\n`);
        });
    }

    it('rejects --orientation with -f pptx', async () => {
        const r = await runCliBuilt([
            sampleInput,
            '-f',
            'pptx',
            '-o',
            '-',
            '--orientation',
            'landscape',
        ]);
        expect(r.exitCode).toBe(2);
        expect(r.stderr).toContain(
            "nowline: --orientation applies to pdf only; a PowerPoint slide's shape comes from --page-size.",
        );
    });

    it('rejects invalid --scale', async () => {
        const r = await runCliBuilt([
            sampleInput,
            '-f',
            'png',
            '-o',
            '-',
            '--scale',
            '-1',
            '--headless',
        ]);
        expect(r.exitCode).toBe(2);
        expect(r.stderr).toMatch(/scale/i);
    });
});
