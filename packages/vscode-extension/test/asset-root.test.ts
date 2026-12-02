// The asset root confines a roadmap's logo and icon files in both the live
// preview (`renderDocument`) and every export (`exportInProcess`): a file
// outside it is refused, through a symlink as much as through `../`. A
// refused logo is dropped with a warning, as a missing one is.

import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type ExportSettings, resolveExportOptions } from '../src/export/export-options.js';
import { exportInProcess } from '../src/export/in-process.js';
import { resolvePreviewOptions } from '../src/preview/option-resolver.js';
import type { PreviewSettings } from '../src/preview/preview-panel.js';
import { renderDocument } from '../src/preview/render-pipeline.js';

const SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 10"><rect width="40" height="10" fill="#c00"/></svg>';

const SETTINGS: PreviewSettings = {
    refreshOn: 'keystroke',
    debounceMs: 250,
    theme: 'auto',
    defaultFit: 'fitPage',
    showMinimap: true,
    locale: '',
    now: 'auto',
    timezone: '',
    nonWorking: 'file',
    strict: false,
    showLinks: true,
    width: 0,
    assetRoot: '',
};
const EXPORT_SETTINGS: ExportSettings = { cliPath: 'nowline', width: 0 };

const roadmap = (logo: string) => `nowline v1

roadmap plan "Plan" start:2026-02-02 scale:1w logo:"${logo}"

swimlane build "Build"
  item design "Design" duration:1w
`;

// <dir>/project/{logo.svg (real), outside.svg -> ../secret.svg, inside.svg -> logo.svg}
// <dir>/secret.svg
let dir: string;
let project: string;
let sourcePath: string;

beforeAll(async () => {
    dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'nowline-asset-root-')));
    project = path.join(dir, 'project');
    sourcePath = path.join(project, 'plan.nowline');
    await fs.mkdir(project);
    await fs.writeFile(path.join(dir, 'secret.svg'), SVG);
    await fs.writeFile(path.join(project, 'logo.svg'), SVG);
    await fs.symlink(path.join(dir, 'secret.svg'), path.join(project, 'outside.svg'));
    await fs.symlink(path.join(project, 'logo.svg'), path.join(project, 'inside.svg'));
});

afterAll(async () => {
    await fs.rm(dir, { recursive: true, force: true });
});

const previewSvg = async (logo: string): Promise<string> => {
    const outcome = await renderDocument({ text: roadmap(logo), fsPath: sourcePath });
    if (outcome.kind !== 'svg') throw new Error('expected an SVG');
    return outcome.svg;
};

const exportSvg = async (logo: string): Promise<string> => {
    const options = resolvePreviewOptions({
        rc: {},
        vscodeLanguage: 'en',
        isDarkTheme: false,
        settings: SETTINGS,
    });
    const { rendered } = await exportInProcess(
        { text: roadmap(logo), sourcePath, options },
        'svg',
        EXPORT_SETTINGS,
        resolveExportOptions({ settings: EXPORT_SETTINGS, rc: {} }),
    );
    return rendered as string;
};

describe.each([
    ['preview', previewSvg],
    ['export', exportSvg],
])('%s asset root', (_surface, render) => {
    it('embeds a logo under the root', async () => {
        expect(await render('logo.svg')).toContain('data-layer="logo"');
    });

    it('embeds a symlink that stays inside the root', async () => {
        expect(await render('inside.svg')).toContain('data-layer="logo"');
    });

    it('refuses ../ out of the root', async () => {
        expect(await render('../secret.svg')).not.toContain('data-layer="logo"');
    });

    it('refuses a symlink that points outside the root', async () => {
        expect(await render('outside.svg')).not.toContain('data-layer="logo"');
    });
});
