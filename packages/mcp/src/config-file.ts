// The config file an MCP tool reads (specs/paged-export.md D2, D8): the one
// `findConfig` finds for the server's root (`--root`, the client's first root,
// else the server's cwd), else the user's, read again on every call so an
// edit applies to the next export without a restart. It sits below the tool
// arguments and above the defaults. The hosted mode (`--no-local-files`)
// never reads one.
//
// A problem the CLI would stop on is the tool's input error, with the CLI's
// text (no `nowline: ` lead): a `.nowlinerc` the old lookup would have read
// from the root, a `.yml` at a searched name, a file that doesn't parse, or a
// removed or misplaced key.

import {
    ConfigFileError,
    checkConfigKeys,
    findConfig,
    findLegacyRc,
    legacyRcMessage,
    type NowlineRc,
} from '@nowline/config';
import { InputRequiredError } from './diagnostics.js';

export interface McpConfigFile {
    /** The parsed file; `{}` when there is none. */
    config: NowlineRc;
    /** Absolute path of the file, for error text; undefined when there is none. */
    path?: string;
}

/** No config file: the arguments, then the defaults. */
export const NO_CONFIG_FILE: McpConfigFile = Object.freeze({ config: Object.freeze({}) });

/**
 * Find and check the config file for `root`. Throws `InputRequiredError` for
 * a file the CLI would refuse; no file is not an error.
 */
export async function readMcpConfig(root: string): Promise<McpConfigFile> {
    const legacy = await findLegacyRc({ startDir: root });
    if (legacy !== undefined) throw new InputRequiredError(legacyRcMessage(legacy));
    let found: Awaited<ReturnType<typeof findConfig>>;
    try {
        found = await findConfig({ cwd: root });
    } catch (err) {
        if (err instanceof ConfigFileError) throw new InputRequiredError(err.message);
        throw err;
    }
    if (found.path === undefined) return NO_CONFIG_FILE;
    const problems = checkConfigKeys(found.config);
    if (problems.length > 0) {
        throw new InputRequiredError(problems.map((p) => `${found.path}: ${p}`).join(' '));
    }
    return { config: found.config, path: found.path };
}
