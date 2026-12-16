import { promises as fs } from 'node:fs';
import * as path from 'node:path';

import * as core from '@actions/core';

import { ensureCli } from './cli.js';
import { type ActionInputs, type RunResult, renderOptions } from './inputs.js';
import { renderIfChanged } from './render-if-changed.js';

/**
 * True when `outputPath` and `inputPath` are the same file on disk: the same
 * real path (so a symlink to the input counts), or the same device and inode (a
 * hard link, or a case-insensitive filesystem where the two spellings do not
 * share a real path). A missing output cannot collide; any other failure to
 * resolve it throws rather than passing the check.
 *
 * Ported from `isSameFile` in `packages/cli/src/cli/output-path.ts`, which
 * throws the CLI's `CliError`; the action reports a plain `Error`.
 */
export async function isSameFile(inputPath: string, outputPath: string): Promise<boolean> {
    try {
        const [inReal, outReal] = await Promise.all([
            fs.realpath(inputPath),
            fs.realpath(outputPath),
        ]);
        if (inReal === outReal) return true;
        const [inStat, outStat] = await Promise.all([
            fs.stat(inReal, { bigint: true }),
            fs.stat(outReal, { bigint: true }),
        ]);
        return inStat.ino !== 0n && inStat.dev === outStat.dev && inStat.ino === outStat.ino;
    } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return false;
        // Fail closed: if the output's identity can't be checked, don't let the
        // guard pass silently.
        const message = err instanceof Error ? err.message : String(err);
        throw new Error(`cannot check whether ${outputPath} is the input file: ${message}`);
    }
}

export async function runFileMode(inputs: ActionInputs): Promise<RunResult> {
    if (!inputs.input || !inputs.output) {
        throw new Error('file mode requires both "input" and "output" inputs');
    }

    // Before the CLI install: the render copies its result over `output`, so an
    // output that is the input would replace the source (specs/action-formats.md F6).
    if (await isSameFile(path.resolve(inputs.input), path.resolve(inputs.output))) {
        throw new Error(
            `output resolves to the input file ${inputs.input}; the action won't overwrite its own source. Choose another output path.`,
        );
    }

    await ensureCli(inputs.cliVersion);

    let rendered = 0;
    let failed = 0;
    const changedFiles: string[] = [];

    try {
        core.info(`rendering ${inputs.input} -> ${inputs.output}`);
        const changed = await renderIfChanged({
            ...renderOptions(inputs),
            input: inputs.input,
            output: inputs.output,
        });
        rendered = 1;
        if (changed) {
            changedFiles.push(inputs.output);
        } else {
            core.info(`${inputs.output} unchanged`);
        }
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        core.error(`failed to render ${inputs.input}: ${message}`);
        failed = 1;
    }

    return { rendered, failed, changedFiles };
}
