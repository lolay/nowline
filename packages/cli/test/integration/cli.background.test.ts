// `--background` through the built CLI (specs/cli.md "Leaving out the
// background"): `none` leaves the canvas background out of svg, png and pptx,
// every other format refuses an explicit flag and ignores the config key, and
// every error is a usage error (exit 2).

import { existsSync, promises as fs } from 'node:fs';
import * as path from 'node:path';
import { inflateRawSync, inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { packageRoot, runCliBuilt, withTempDir } from '../helpers.js';

const distEntry = path.join(packageRoot, 'dist', 'index.js');
const describeBuilt = existsSync(distEntry) ? describe : describe.skip;

const SOURCE = [
    'nowline v1',
    '',
    'roadmap r "R" start:2026-03-02',
    '',
    'swimlane a "A"',
    '  item one duration:2w',
    '',
].join('\n');
const NOW = ['--now', '2026-03-09'];
const NONE_PDF = 'nowline: --background none applies to svg, png and pptx, not pdf.';

function isolatedEnv(dir: string): NodeJS.ProcessEnv {
    return {
        HOME: path.join(dir, 'home'),
        USERPROFILE: path.join(dir, 'home'),
        XDG_CONFIG_HOME: path.join(dir, 'home', '.config'),
        APPDATA: path.join(dir, 'home', '.config'),
    };
}

async function run(args: string[], config?: string) {
    return withTempDir(async (dir) => {
        await fs.writeFile(path.join(dir, 'r.nowline'), SOURCE);
        if (config !== undefined) {
            await fs.mkdir(path.join(dir, '.config'), { recursive: true });
            await fs.writeFile(path.join(dir, '.config', 'nowline.yaml'), config);
        }
        const r = await runCliBuilt(['r.nowline', ...NOW, ...args], {
            cwd: dir,
            env: isolatedEnv(dir),
        });
        return { ...r, bytes: r.stdoutBytes };
    });
}

/** The top-left pixel of an 8-bit RGBA PNG: canvas, never drawing. */
function topLeftPixel(png: Buffer): { r: number; g: number; b: number; a: number } {
    expect([png[24], png[25]]).toEqual([8, 6]); // bit depth 8, color type RGBA
    const idat: Buffer[] = [];
    for (let at = 8; at < png.length; ) {
        const length = png.readUInt32BE(at);
        if (png.toString('latin1', at + 4, at + 8) === 'IDAT') {
            idat.push(png.subarray(at + 8, at + 8 + length));
        }
        at += 12 + length;
    }
    const raw = inflateSync(Buffer.concat(idat));
    return { r: raw[1], g: raw[2], b: raw[3], a: raw[4] };
}

/** The first slide's XML, read through the zip's central directory. */
function slideXml(bytes: Buffer): string {
    const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    const count = bytes.readUInt16LE(end + 10);
    let at = bytes.readUInt32LE(end + 16);
    for (let i = 0; i < count; i++) {
        const method = bytes.readUInt16LE(at + 10);
        const size = bytes.readUInt32LE(at + 20);
        const nameLen = bytes.readUInt16LE(at + 28);
        const extraLen = bytes.readUInt16LE(at + 30);
        const commentLen = bytes.readUInt16LE(at + 32);
        const local = bytes.readUInt32LE(at + 42);
        const name = bytes.toString('utf8', at + 46, at + 46 + nameLen);
        at += 46 + nameLen + extraLen + commentLen;
        if (name !== 'ppt/slides/slide1.xml') continue;
        const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
        const data = bytes.subarray(start, start + size);
        return (method === 8 ? inflateRawSync(data) : data).toString('utf8');
    }
    throw new Error('no slide1.xml in the pptx');
}

describeBuilt('--background (requires `pnpm build`)', () => {
    it('leaves the canvas rect out of an svg, and theme is the unflagged output', async () => {
        const plain = await run(['-o', '-']);
        const themed = await run(['-o', '-', '--background', 'theme']);
        const bare = await run(['-o', '-', '--background', 'none']);
        for (const r of [plain, themed, bare]) expect(r.exitCode, r.stderr).toBe(0);
        expect(themed.stdout).toBe(plain.stdout);
        expect(plain.stdout).toMatch(/<\/defs><rect [^>]*x="0" y="0"/);
        expect(bare.stdout).not.toMatch(/<\/defs><rect /);
        // Case does not matter.
        expect((await run(['-o', '-', '--background', 'NONE'])).stdout).toBe(bare.stdout);
    });

    it('makes a png transparent where nothing is drawn', async () => {
        const plain = await run(['-f', 'png', '-o', '-', '--headless']);
        const bare = await run(['-f', 'png', '-o', '-', '--headless', '--background', 'none']);
        expect(plain.exitCode, plain.stderr).toBe(0);
        expect(bare.exitCode, bare.stderr).toBe(0);
        expect(topLeftPixel(plain.bytes).a).toBe(255);
        expect(topLeftPixel(bare.bytes).a).toBe(0);
    });

    it('writes a pptx with no slide background and no background shape', async () => {
        const plain = slideXml((await run(['-f', 'pptx', '-o', '-'])).bytes);
        const bare = slideXml((await run(['-f', 'pptx', '-o', '-', '--background', 'none'])).bytes);
        expect(plain).toContain('<p:bg>');
        expect(plain).toContain('name="background"');
        expect(bare).not.toContain('<p:bg>');
        expect(bare).not.toContain('name="background"');
    });

    it('refuses an explicit none for pdf and html, naming the formats', async () => {
        const pdf = await run(['-f', 'pdf', '-o', '-', '--background', 'none']);
        expect(pdf.exitCode).toBe(2);
        expect(pdf.stderr).toContain(NONE_PDF);
        const html = await run(['-f', 'html', '-o', '-', '--background', 'none']);
        expect(html.exitCode).toBe(2);
        expect(html.stderr).toContain(
            'nowline: --background none applies to svg, png and pptx, not html.',
        );
        const json = await run(['-f', 'json', '-o', '-', '--background', 'none']);
        expect(json.exitCode).toBe(2);
        expect(json.stderr).toContain('not json.');
    });

    it('takes theme with every format, the pdf included', async () => {
        const r = await run(['-f', 'pdf', '-o', '-', '--background', 'theme']);
        expect(r.exitCode, r.stderr).toBe(0);
        expect(r.bytes.subarray(0, 4).toString('latin1')).toBe('%PDF');
    });

    it('rejects any other value with the accepted ones', async () => {
        for (const format of ['svg', 'pdf']) {
            const r = await run(['-f', format, '-o', '-', '--background', 'white']);
            expect(r.exitCode).toBe(2);
            expect(r.stderr).toContain(
                'nowline: invalid --background "white". Expected theme or none.',
            );
        }
    });

    it('reads the config key for svg, and does not read it for pdf', async () => {
        const svg = await run(['-o', '-'], 'background: none\n');
        expect(svg.exitCode, svg.stderr).toBe(0);
        expect(svg.stdout).not.toMatch(/<\/defs><rect /);
        const pdf = await run(['-f', 'pdf', '-o', '-'], 'background: none\n');
        expect(pdf.exitCode, pdf.stderr).toBe(0);
        expect(pdf.bytes.subarray(0, 4).toString('latin1')).toBe('%PDF');
        // A flag over the config file.
        const themed = await run(['-o', '-', '--background', 'theme'], 'background: none\n');
        expect(themed.stdout).toMatch(/<\/defs><rect [^>]*x="0" y="0"/);
    });

    it('names the config key in a bad config value, only where it is read', async () => {
        const svg = await run(['-o', '-'], 'background: white\n');
        expect(svg.exitCode).toBe(2);
        expect(svg.stderr).toContain(
            'nowline: invalid config background "white". Expected theme or none.',
        );
        const pdf = await run(['-f', 'pdf', '-o', '-'], 'background: white\n');
        expect(pdf.exitCode, pdf.stderr).toBe(0);
    });

    it('lists the key in --print-config, with its source', async () => {
        await withTempDir(async (dir) => {
            const env = isolatedEnv(dir);
            const defaults = await runCliBuilt(['--print-config'], { cwd: dir, env });
            expect(defaults.exitCode, defaults.stderr).toBe(0);
            expect(defaults.stdout).toContain('# background: theme');
            const bare = await runCliBuilt(['--print-config', 'effective'], { cwd: dir, env });
            expect(bare.stdout).toContain('background: theme  # default');
            const flagged = await runCliBuilt(
                ['--print-config', 'effective', '--background', 'none'],
                { cwd: dir, env },
            );
            expect(flagged.exitCode, flagged.stderr).toBe(0);
            expect(flagged.stdout).toContain('background: none  # flag --background');
            await fs.mkdir(path.join(dir, '.config'), { recursive: true });
            await fs.writeFile(path.join(dir, '.config', 'nowline.yaml'), 'background: none\n');
            const filed = await runCliBuilt(['--print-config', 'effective'], { cwd: dir, env });
            expect(filed.stdout).toContain('background: none  # file');
            const bad = await runCliBuilt(
                ['--print-config', 'effective', '--background', 'white'],
                { cwd: dir, env },
            );
            expect(bad.exitCode).toBe(2);
            expect(bad.stderr).toContain('invalid --background "white". Expected theme or none.');
            const pinned = await runCliBuilt(
                ['--print-config', 'effective', '-f', 'pdf', '--background', 'none'],
                { cwd: dir, env },
            );
            expect(pinned.exitCode).toBe(2);
            expect(pinned.stderr).toContain(NONE_PDF);
        });
    });
});
