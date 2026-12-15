// LibreOffice opens what we write: three fixtures are exported to pptx,
// converted to PNG with `soffice --headless`, and each PNG must exist and have
// the slide's aspect ratio. Skips when `soffice` is not on PATH, the way the
// CLI integration tests skip without `dist/`. `make pptx-preview` runs the same
// conversion for a reviewer.

import { execFile, spawnSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { unzipSync } from 'fflate';
import { afterAll, describe, expect, it } from 'vitest';
import { exportPptx } from '../src/index.js';
import { renderFile } from './corpus.js';
import { buildExportInputs, MINIMAL_FIXTURE } from './helpers.js';

const run = promisify(execFile);

const hasSoffice = ((): boolean => {
    const probe = spawnSync('soffice', ['--version'], { stdio: 'ignore' });
    return probe.error === undefined && probe.status === 0;
})();

// One of each thing m2 draws: arrows and shadows, entity icons, a logo.
const FIXTURES = [
    'examples/dependencies.nowline',
    'tests/style-icons.nowline',
    'tests/logo-beside.nowline',
];

/** Width and height from a PNG's IHDR chunk. */
function pngSize(bytes: Uint8Array): { width: number; height: number } {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect([...bytes.slice(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
    return { width: view.getUint32(16), height: view.getUint32(20) };
}

describe.skipIf(!hasSoffice)('LibreOffice smoke', () => {
    let dir: string | undefined;
    afterAll(async () => {
        if (dir) await fs.rm(dir, { recursive: true, force: true });
    });

    for (const file of FIXTURES) {
        it(`opens ${file} and draws it at the slide's aspect ratio`, async () => {
            dir ??= await fs.mkdtemp(path.join(os.tmpdir(), 'nowline-pptx-smoke-'));
            const name = path.basename(file, '.nowline');
            const inputs = await buildExportInputs(MINIMAL_FIXTURE);
            const deck = await exportPptx(inputs, await renderFile(file), { onWarning: () => {} });
            const pptx = path.join(dir, `${name}.pptx`);
            await fs.writeFile(pptx, deck);

            // Its own profile: no wait on, and no clash with, a LibreOffice that is open.
            const profile = pathToFileURL(path.join(dir, 'profile')).href;
            await run(
                'soffice',
                [
                    `-env:UserInstallation=${profile}`,
                    '--headless',
                    '--convert-to',
                    'png',
                    '--outdir',
                    dir,
                    pptx,
                ],
                { timeout: 90_000 },
            );

            const png = new Uint8Array(await fs.readFile(path.join(dir, `${name}.png`)));
            const { width, height } = pngSize(png);
            const sld = /<p:sldSz cx="(\d+)" cy="(\d+)"/.exec(
                new TextDecoder().decode(unzipSync(deck)['ppt/presentation.xml']),
            );
            const slide = Number(sld?.[1]) / Number(sld?.[2]);
            // PNG pixels are whole numbers: allow one pixel of rounding.
            expect(Math.abs(width / height - slide)).toBeLessThan(1 / height + 1e-3);
            expect(width).toBeGreaterThan(100);
        }, 120_000);
    }
});
