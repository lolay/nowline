// The text-size floor as a kernel input (specs/paged-export.md D6, m4.20 Q2):
// `RenderInputs.minTextSize` moves the page count of a paged export.

import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { exportDocument } from '@nowline/export';
import { describe, expect, it } from 'vitest';
import {
    buildInputs,
    createNodeHost,
    findFixture,
    fixtureSourcePath,
} from '../determinism/node-surface.js';

/** The slide parts of a pptx, read from the zip's (uncompressed) entry names. */
function slideCount(bytes: Uint8Array): number {
    const names = Buffer.from(bytes)
        .toString('latin1')
        .matchAll(/ppt\/slides\/slide(\d+)\.xml/g);
    return new Set([...names].map((m) => m[1])).size;
}

async function slides(minTextSize?: number): Promise<number> {
    const fixture = findFixture('paged-tall');
    const source = await fs.readFile(fixtureSourcePath(fixture), 'utf-8');
    const inputs = {
        ...(await buildInputs(fixture)),
        ...(minTextSize === undefined ? {} : { minTextSize }),
    };
    const host = createNodeHost(path.dirname(inputs.sourcePath));
    return slideCount(await exportDocument(source, 'pptx', inputs, host));
}

describe('RenderInputs.minTextSize', () => {
    it('changes a pptx export slide count for tests/paged-tall.nowline', async () => {
        const base = await slides();
        const raised = await slides(12);
        const lowered = await slides(2);
        expect(raised).toBeGreaterThan(base);
        expect(lowered).toBeLessThan(base);
    });

    it('the default floor is the same as passing it', async () => {
        expect(await slides(8)).toBe(await slides());
    });

    it('rejects a value outside 1 to 24 points', async () => {
        await expect(slides(0)).rejects.toThrow(/minTextSize/);
        await expect(slides(30)).rejects.toThrow(/minTextSize/);
    });
});
