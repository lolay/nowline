import { existsSync, promises as fs } from 'node:fs';
import * as path from 'node:path';
import { BUNDLED_SANS_PATH } from '@nowline/export-core/fonts/node';
import { describe, expect, it } from 'vitest';
import { packageRoot, runCliBuilt, withTempDir } from '../helpers.js';

const distEntry = path.join(packageRoot, 'dist', 'index.js');
const describeBuilt = existsSync(distEntry) ? describe : describe.skip;

const SOURCE = 'nowline v1\n\nroadmap r "R"\n\nswimlane a "A"\n  item x duration:1w\n';

// A minimal SFNT whose table directory lists an `fvar` record: the resolver
// recognises it as a variable font and substitutes the bundled DejaVu with a
// warning, before anything parses it. So the warning shows which source won
// without comparing rasters. Same shape as `makeStubTtf` in export-core.
function variableFontStub(): Uint8Array {
    const tables = ['fvar', 'glyf'];
    const headerBytes = 12 + tables.length * 16;
    const out = new Uint8Array(headerBytes + tables.length * 4);
    const view = new DataView(out.buffer);
    view.setUint32(0, 0x00010000);
    view.setUint16(4, tables.length);
    tables.forEach((tag, idx) => {
        const rec = 12 + idx * 16;
        out.set(new TextEncoder().encode(tag), rec);
        view.setUint32(rec + 8, headerBytes + idx * 4);
        view.setUint32(rec + 12, 4);
    });
    return out;
}

const VF_MESSAGE = 'requested variable font(s) for sans cannot be rasterized';
const RC_VF = '{"font-sans": "vf.ttf"}';

// `CI` is cleared so the host's own CI setting cannot move the heuristic.
const BASE_ENV = {
    LC_ALL: '',
    LC_MESSAGES: '',
    LANG: '',
    CI: '',
    NOWLINE_HEADLESS: '',
    NOWLINE_FONT_SANS: '',
};

async function run(args: string[], env: NodeJS.ProcessEnv = {}, rc: string = RC_VF) {
    return withTempDir(async (dir) => {
        await fs.writeFile(path.join(dir, 'in.nowline'), SOURCE);
        await fs.writeFile(path.join(dir, 'vf.ttf'), variableFontStub());
        await fs.mkdir(path.join(dir, '.config'), { recursive: true });
        await fs.writeFile(path.join(dir, '.config', 'nowline.yaml'), rc);
        return runCliBuilt(['in.nowline', '-f', 'png', '-o', '-', ...args], {
            cwd: dir,
            env: { ...BASE_ENV, ...env },
        });
    });
}

describeBuilt('font precedence: flag, env, rc (requires `pnpm build`)', () => {
    it('applies the rc font-sans when nothing above it is set', async () => {
        const r = await run([]);
        expect(r.exitCode).toBe(0);
        expect(r.stderr).toContain(VF_MESSAGE);
    });

    it('NOWLINE_FONT_SANS beats the rc font-sans', async () => {
        const r = await run([], { NOWLINE_FONT_SANS: BUNDLED_SANS_PATH });
        expect(r.exitCode).toBe(0);
        expect(r.stderr).not.toContain(VF_MESSAGE);
    });

    it('--font-sans beats NOWLINE_FONT_SANS', async () => {
        const r = await run(['--font-sans', 'vf.ttf'], { NOWLINE_FONT_SANS: BUNDLED_SANS_PATH });
        expect(r.stderr).toContain(VF_MESSAGE);
    });

    it('--headless beats NOWLINE_FONT_SANS and the rc font-sans', async () => {
        const r = await run(['--headless'], { NOWLINE_FONT_SANS: 'vf.ttf' });
        expect(r.exitCode).toBe(0);
        expect(r.stderr).not.toContain(VF_MESSAGE);
    });

    it('NOWLINE_HEADLESS=1 beats NOWLINE_FONT_SANS', async () => {
        const r = await run([], { NOWLINE_HEADLESS: '1', NOWLINE_FONT_SANS: 'vf.ttf' }, '{}');
        expect(r.exitCode).toBe(0);
        expect(r.stderr).not.toContain(VF_MESSAGE);
    });

    it('CI without a TTY does not beat NOWLINE_FONT_SANS', async () => {
        const r = await run([], { CI: 'true', NOWLINE_FONT_SANS: 'vf.ttf' }, '{}');
        expect(r.exitCode).toBe(0);
        expect(r.stderr).toContain(VF_MESSAGE);
    });

    it('CI without a TTY does not beat the rc font-sans', async () => {
        const r = await run([], { CI: 'true' });
        expect(r.stderr).toContain(VF_MESSAGE);
    });
});
