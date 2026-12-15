import * as fs from 'node:fs/promises';

import * as core from '@actions/core';
import { findConfig } from '@nowline/config';

import type { ActionInputs } from './inputs.js';

/**
 * Settle which config file every render reads (specs/paged-export.md D2, D4).
 *
 * A `config` input is already an absolute path (resolved against the repo
 * root while the inputs were read); it must exist. When it is empty, the repo
 * root is searched once, like the CLI's own lookup but without the user
 * directory, and a file found there is passed as `--config` to every render.
 * The CLI alone would search each render's working directory, which in
 * markdown mode is the markdown file's directory, so a repo-root file would
 * apply only to markdown at the root. When the root has none, nothing is
 * passed and each render's own lookup applies.
 *
 * Throws for a missing `config` file, or a repo-root file the lookup rejects
 * (a `.yml` name, or contents that don't parse).
 */
export async function resolveConfigInput(
    inputs: ActionInputs,
    repoRoot: string,
): Promise<ActionInputs> {
    const explicit = inputs.flags.config;
    if (typeof explicit === 'string') {
        if (!(await isFile(explicit))) {
            throw new Error(
                `config: ${explicit} does not exist (the input is a path relative to the repo root)`,
            );
        }
        core.info(`config: ${explicit}`);
        return inputs;
    }

    const found = await findConfig({ cwd: repoRoot, userDir: false });
    for (const warning of found.warnings) core.warning(warning);
    if (found.path === undefined) {
        core.debug('config: none at the repo root; each render uses its own lookup');
        return inputs;
    }
    core.info(`config: ${found.path}`);
    return { ...inputs, flags: { ...inputs.flags, config: found.path } };
}

async function isFile(absPath: string): Promise<boolean> {
    try {
        return (await fs.stat(absPath)).isFile();
    } catch {
        return false;
    }
}
