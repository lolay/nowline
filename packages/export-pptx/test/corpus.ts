// Renders every `.nowline` file under examples/ and tests/ to the renderer's
// portable SVG, in-process (no CLI build needed): parse, resolve includes,
// load the logo, lay out, `renderSvg`. The staging is `@nowline/renderer`'s
// `stageRoadmap`, the same call the export kernel makes.

import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { createNowlineServices } from '@nowline/core';
import { type AssetResolver, renderSvg, stageRoadmap } from '@nowline/renderer';

export const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..', '..');

const FIXED_TODAY = new Date(Date.UTC(2026, 1, 9));

let services: ReturnType<typeof createNowlineServices> | undefined;

function mimeOf(ref: string): string {
    const ext = path.extname(ref).toLowerCase();
    if (ext === '.svg') return 'image/svg+xml';
    if (ext === '.png') return 'image/png';
    if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
    return 'application/octet-stream';
}

/** Every `.nowline` file under `dir` (relative to the repo root), sorted. */
export async function nowlineFiles(dir: string): Promise<string[]> {
    const out: string[] = [];
    const walk = async (abs: string): Promise<void> => {
        for (const entry of await fs.readdir(abs, { withFileTypes: true })) {
            const full = path.join(abs, entry.name);
            if (entry.isDirectory()) await walk(full);
            else if (entry.name.endsWith('.nowline')) out.push(path.relative(REPO_ROOT, full));
        }
    };
    await walk(path.join(REPO_ROOT, dir));
    return out.sort();
}

export async function renderFile(
    relPath: string,
    theme: 'light' | 'dark' | 'grayscale' = 'light',
    renderOptions: { noLinks?: boolean } = {},
): Promise<string> {
    services ??= createNowlineServices();
    const sourcePath = path.join(REPO_ROOT, relPath);
    const source = await fs.readFile(sourcePath, 'utf-8');
    const assetResolver: AssetResolver = async (ref) => ({
        bytes: new Uint8Array(await fs.readFile(path.resolve(path.dirname(sourcePath), ref))),
        mime: mimeOf(ref),
    });
    const stage = await stageRoadmap({
        source,
        sourcePath,
        services,
        readSource: (p) => fs.readFile(p, 'utf-8'),
        assetResolver,
        layout: { theme, today: FIXED_TODAY },
    });
    if (stage.kind !== 'staged') throw new Error(`${relPath} did not stage (${stage.kind})`);
    return renderSvg(stage.model, { assetResolver, logo: stage.logo, ...renderOptions });
}

/**
 * Renders `source` (a `.nowline` text) with `assets` served by reference
 * (`logo:"./logo.png"` finds `logo.png`): for inputs the corpus has none of,
 * such as a raster logo.
 */
export async function renderSource(
    source: string,
    assets: Record<string, { bytes: Uint8Array; mime: string }>,
): Promise<string> {
    services ??= createNowlineServices();
    const sourcePath = path.join(REPO_ROOT, 'tests', 'virtual.nowline');
    const assetResolver: AssetResolver = async (ref) => {
        const asset = assets[path.basename(ref)];
        if (!asset) throw new Error(`no asset ${ref}`);
        return asset;
    };
    const stage = await stageRoadmap({
        source,
        sourcePath,
        services,
        readSource: (p) => fs.readFile(p, 'utf-8'),
        assetResolver,
        layout: { theme: 'light', today: FIXED_TODAY },
    });
    if (stage.kind !== 'staged') throw new Error(`virtual source did not stage (${stage.kind})`);
    return renderSvg(stage.model, { assetResolver, logo: stage.logo });
}
