import * as fs from 'node:fs/promises';

import * as core from '@actions/core';

import { resolveConfigInput } from './config.js';
import { runFileMode } from './file-mode.js';
import { parseInputs } from './inputs.js';
import { runMarkdownMode } from './markdown-mode.js';
import { buildOutputs } from './outputs.js';

async function main(): Promise<void> {
    try {
        // The repo root is the working directory, as markdown mode takes it.
        const repoRoot = await fs.realpath(process.cwd());
        const inputs = await resolveConfigInput(parseInputs(), repoRoot);
        const result =
            inputs.mode === 'markdown' ? await runMarkdownMode(inputs) : await runFileMode(inputs);

        for (const [name, value] of Object.entries(buildOutputs(result))) {
            core.setOutput(name, value);
        }

        if (result.failed > 0) {
            core.setFailed(
                `${result.failed} diagram${result.failed === 1 ? '' : 's'} failed to render`,
            );
        }
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        core.setFailed(`nowline-action: ${message}`);
    }
}

void main();
