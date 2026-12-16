#!/usr/bin/env node

// Smoke test: run the bundled Action (dist/index.cjs) the way a runner does,
// `node dist/index.cjs` with the inputs in INPUT_* variables and the CLI on
// PATH: file mode (an svg, then a paged pdf), and markdown mode with a relative
// `include`, plus markdown mode refusing a pdf.
// The unit tests import src/ with the CLI mocked; this is the only check that
// runs the CJS bundle built from ESM-only dependencies, so a dependency bump
// that breaks it at load or at run time fails here and not on a user's runner.
//
// The CLI is the workspace build (packages/cli/dist/index.js) behind a
// `nowline` shim, standing in for the npm install the Action does on a runner.
// The shim must report the Action's own version, or the Action would try that
// install and reach for the network.
//
// Pattern: packages/mcp/scripts/verify-mcpb-staging.mjs. Run by `make smoke-action`.

import { spawnSync } from 'node:child_process';
import {
    chmodSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const bundlePath = path.join(root, 'dist', 'index.cjs');
const cliPath = path.resolve(root, '..', 'cli', 'dist', 'index.js');
const actionVersion = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf-8')).version;

const PARTNER = [
    'nowline v1',
    '',
    'roadmap partner "Partner" start:2026-01-05 scale:1w',
    '',
    'swimlane plugin "Plugin"',
    '  item plugin-alpha "Plugin alpha" duration:4w',
    '',
].join('\n');

const MAIN = [
    'nowline v1',
    '',
    'roadmap smoke "Smoke" start:2026-01-05 scale:1w',
    '',
    'swimlane lane "Lane"',
    '  item one "One" duration:2w',
    '',
].join('\n');

// The partner's items only appear in a render when the relative include
// resolved, so the check reads them out of the SVG.
const MAIN_WITH_INCLUDE = [
    'nowline v1',
    '',
    'include "./partner.nowline" roadmap:merge',
    '',
    'roadmap smoke "Smoke" start:2026-01-05 scale:1w',
    '',
    'swimlane lane "Lane"',
    '  item one "One" duration:2w',
    '',
].join('\n');

function fail(message) {
    console.error(`action smoke failed: ${message}`);
    process.exitCode = 1;
}

function check(condition, message) {
    if (!condition) throw new Error(message);
}

/** Run the bundle in `cwd` with `inputs` as INPUT_* and return its exit code, log and outputs. */
function runAction(cwd, shimDir, inputs) {
    const env = {};
    for (const [key, value] of Object.entries(process.env)) {
        // A runner starts the step from a clean slate; leftovers from the
        // surrounding workflow must not leak into the inputs.
        if (!key.startsWith('INPUT_') && !key.startsWith('GITHUB_')) env[key] = value;
    }
    env.PATH = `${shimDir}${path.delimiter}${process.env.PATH ?? ''}`;
    const outputFile = path.join(cwd, '.github-output');
    writeFileSync(outputFile, '');
    env.GITHUB_OUTPUT = outputFile;
    env.RUNNER_TEMP = path.join(cwd, '.runner-temp');
    for (const [name, value] of Object.entries(inputs)) {
        env[`INPUT_${name.toUpperCase()}`] = value;
    }
    // A stuck child (an install waiting on a network that is not there) fails
    // the smoke in two minutes instead of the job's own limit.
    const run = spawnSync(process.execPath, [bundlePath], {
        cwd,
        env,
        encoding: 'utf-8',
        timeout: 120_000,
    });
    const outputs = {};
    // GITHUB_OUTPUT is `name<<DELIMITER\nvalue\nDELIMITER` blocks.
    const text = readFileSync(outputFile, 'utf-8');
    for (const match of text.matchAll(/^(.+?)<<(.+)\n([\s\S]*?)\n\2$/gm)) {
        outputs[match[1]] = match[3];
    }
    return { status: run.status, log: `${run.stdout}${run.stderr}`, outputs };
}

function expectSuccess(run, label) {
    check(run.status === 0, `${label} exited ${run.status}\n${run.log}`);
    check(run.outputs.failed === '0', `${label} reported failed=${run.outputs.failed}\n${run.log}`);
    check(
        run.outputs.rendered === '1',
        `${label} reported rendered=${run.outputs.rendered}\n${run.log}`,
    );
}

function main() {
    if (!existsSync(bundlePath)) {
        throw new Error(`action bundle not found: ${bundlePath} (run \`make build-fast\` first)`);
    }
    if (!existsSync(cliPath)) {
        throw new Error(`CLI build not found: ${cliPath} (run \`make build-fast\` first)`);
    }

    const work = mkdtempSync(path.join(tmpdir(), 'nowline-action-smoke-'));
    try {
        const shimDir = path.join(work, 'bin');
        mkdirSync(shimDir);
        const shim = path.join(shimDir, 'nowline');
        const quote = (p) => `'${p.replaceAll("'", "'\\''")}'`;
        writeFileSync(shim, `#!/bin/sh\nexec ${quote(process.execPath)} ${quote(cliPath)} "$@"\n`);
        chmodSync(shim, 0o755);

        const versionRun = spawnSync(shim, ['--version'], { encoding: 'utf-8' });
        check(
            versionRun.status === 0,
            `the nowline shim failed to run: ${versionRun.error?.message ?? versionRun.stderr}`,
        );
        const version = versionRun.stdout.trim();
        check(
            version.includes(actionVersion),
            `the built CLI reports "${version}", not the Action's ${actionVersion}, so the Action would install it from npm`,
        );

        // File mode.
        const fileDir = path.join(work, 'file');
        mkdirSync(fileDir);
        writeFileSync(path.join(fileDir, 'roadmap.nowline'), MAIN);
        const fileRun = runAction(fileDir, shimDir, {
            mode: 'file',
            input: 'roadmap.nowline',
            output: 'roadmap.svg',
            now: '-',
        });
        expectSuccess(fileRun, 'file mode');
        const fileSvg = readFileSync(path.join(fileDir, 'roadmap.svg'), 'utf-8');
        check(fileSvg.includes('<svg'), 'file mode wrote a file that is not an SVG');
        check(fileSvg.includes('One'), 'file mode SVG is missing the roadmap item');
        check(
            fileRun.outputs.changed === 'true',
            `file mode reported changed=${fileRun.outputs.changed}`,
        );

        // File mode, pdf: the format comes from the output extension, the page
        // size from its input, and the bytes are a PDF.
        const pdfRun = runAction(fileDir, shimDir, {
            mode: 'file',
            input: 'roadmap.nowline',
            output: 'roadmap.pdf',
            'page-size': 'letter',
            now: '-',
        });
        expectSuccess(pdfRun, 'file mode pdf');
        const pdf = readFileSync(path.join(fileDir, 'roadmap.pdf'));
        check(
            pdf.subarray(0, 5).toString('latin1') === '%PDF-',
            'file mode pdf wrote a file with no %PDF- header',
        );
        check(
            pdfRun.outputs['changed-files'] === 'roadmap.pdf',
            `file mode pdf reported changed-files=${pdfRun.outputs['changed-files']}`,
        );

        // Markdown mode: the block's relative include resolves from the
        // markdown file's directory, not the repo root the Action runs in.
        const mdDir = path.join(work, 'markdown');
        const docs = path.join(mdDir, 'docs');
        mkdirSync(docs, { recursive: true });
        writeFileSync(path.join(docs, 'partner.nowline'), PARTNER);
        writeFileSync(
            path.join(docs, 'plan.md'),
            ['# Plan', '', '```nowline', MAIN_WITH_INCLUDE.trimEnd(), '```', ''].join('\n'),
        );
        const mdRun = runAction(mdDir, shimDir, {
            mode: 'markdown',
            files: 'docs/*.md',
            'output-dir': '.nowline/',
            now: '-',
        });
        expectSuccess(mdRun, 'markdown mode');
        const images = (mdRun.outputs['changed-files'] ?? '')
            .split('\n')
            .filter((f) => f.endsWith('.svg'));
        check(
            images.length === 1,
            `markdown mode changed ${images.length} images, expected 1\n${mdRun.log}`,
        );
        const mdSvg = readFileSync(path.join(mdDir, images[0]), 'utf-8');
        check(mdSvg.includes('<svg'), 'markdown mode wrote a file that is not an SVG');
        check(
            mdSvg.includes('Plugin alpha'),
            'markdown mode SVG is missing the included roadmap item: the relative include did not resolve',
        );
        check(
            readFileSync(path.join(docs, 'plan.md'), 'utf-8').includes('.nowline/'),
            'markdown mode did not link the image from the markdown file',
        );

        // Markdown mode embeds images, so a pdf is refused, with a pointer to file mode.
        const mdPdfRun = runAction(mdDir, shimDir, {
            mode: 'markdown',
            files: 'docs/*.md',
            format: 'pdf',
            now: '-',
        });
        check(mdPdfRun.status !== 0, `markdown mode with format pdf exited ${mdPdfRun.status}`);
        check(
            mdPdfRun.log.includes(
                'markdown mode embeds each block as an image, so format must be "svg" or "png" (got "pdf"). Render pdf from a .nowline file in file mode.',
            ),
            `markdown mode with format pdf failed without the expected message\n${mdPdfRun.log}`,
        );
    } finally {
        rmSync(work, { recursive: true, force: true });
    }
}

try {
    main();
    console.log(
        'action smoke ok: file (svg, pdf) and markdown modes render through dist/index.cjs',
    );
} catch (err) {
    fail(err instanceof Error ? err.message : String(err));
}
