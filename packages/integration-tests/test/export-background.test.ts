// `RenderInputs.background` as a kernel input (specs/rendering.md, the
// background rect): `none` leaves the canvas background out of svg, png and
// pptx, and the other formats refuse it.

import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { inflateRawSync, inflateSync } from 'node:zlib';
import { exportDocument } from '@nowline/export';
import { describe, expect, it } from 'vitest';
import {
    buildInputs,
    createNodeHost,
    findFixture,
    fixtureSourcePath,
} from '../determinism/node-surface.js';

const decode = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

async function render(
    format: 'svg' | 'png' | 'pptx' | 'pdf' | 'html',
    background?: 'theme' | 'none',
) {
    const fixture = findFixture('minimal');
    const source = await fs.readFile(fixtureSourcePath(fixture), 'utf-8');
    const inputs = {
        ...(await buildInputs(fixture)),
        ...(background === undefined ? {} : { background }),
    };
    const host = createNodeHost(path.dirname(inputs.sourcePath));
    return exportDocument(source, format, inputs, host);
}

/**
 * The top-left pixel of an 8-bit RGBA PNG. Whatever filter the first row uses,
 * its first pixel is stored as is (nothing to its left or above it).
 */
function topLeftPixel(png: Uint8Array): { r: number; g: number; b: number; a: number } {
    const buf = Buffer.from(png);
    expect([buf[24], buf[25]]).toEqual([8, 6]); // bit depth 8, color type RGBA
    const idat: Buffer[] = [];
    for (let at = 8; at < buf.length; ) {
        const length = buf.readUInt32BE(at);
        if (buf.toString('latin1', at + 4, at + 8) === 'IDAT') {
            idat.push(buf.subarray(at + 8, at + 8 + length));
        }
        at += 12 + length;
    }
    const raw = inflateSync(Buffer.concat(idat));
    return { r: raw[1], g: raw[2], b: raw[3], a: raw[4] };
}

/** A part of a zip written with sizes in its local headers, as `@nowline/export-pptx` writes one. */
function zipPart(zip: Uint8Array, name: string): string {
    const buf = Buffer.from(zip);
    for (let at = 0; at + 30 <= buf.length && buf.readUInt32LE(at) === 0x04034b50; ) {
        const method = buf.readUInt16LE(at + 8);
        const size = buf.readUInt32LE(at + 18);
        const nameLength = buf.readUInt16LE(at + 26);
        const extraLength = buf.readUInt16LE(at + 28);
        const start = at + 30 + nameLength + extraLength;
        if (buf.toString('utf8', at + 30, at + 30 + nameLength) === name) {
            const data = buf.subarray(start, start + size);
            return (method === 8 ? inflateRawSync(data) : data).toString('utf8');
        }
        at = start + size;
    }
    throw new Error(`no ${name} in the zip`);
}

describe('RenderInputs.background', () => {
    it('leaves the canvas rect out of an svg under none, and keeps theme as it was', async () => {
        const themed = decode(await render('svg'));
        const bare = decode(await render('svg', 'none'));
        expect(await render('svg', 'theme')).toEqual(await render('svg'));
        expect(themed).toMatch(/<\/defs><rect [^>]*x="0" y="0"/);
        expect(bare).not.toMatch(/<\/defs><rect /);
    });

    it('makes a png transparent under none and opaque otherwise', async () => {
        // The top-left pixel is canvas, not drawing, in both.
        expect(topLeftPixel(await render('png')).a).toBe(255);
        expect(topLeftPixel(await render('png', 'none')).a).toBe(0);
    });

    it('writes no slide background and no background shape in a pptx under none', async () => {
        const slideOf = (bytes: Uint8Array): string => zipPart(bytes, 'ppt/slides/slide1.xml');
        const themed = slideOf(await render('pptx'));
        const bare = slideOf(await render('pptx', 'none'));
        expect(themed).toContain('<p:bg>');
        expect(themed).toContain('name="background"');
        expect(bare).not.toContain('<p:bg>');
        expect(bare).not.toContain('name="background"');
    });

    it('refuses none for pdf and html, naming the formats', async () => {
        for (const format of ['pdf', 'html'] as const) {
            await expect(render(format, 'none')).rejects.toThrow(
                `--background none applies to svg, png and pptx, not ${format}.`,
            );
        }
        await expect(render('pdf', 'theme')).resolves.toBeInstanceOf(Uint8Array);
    });
});
