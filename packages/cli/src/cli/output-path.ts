import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { CliError, ExitCode } from '../io/exit-codes.js';
import { autoAddExtension, canonicalExtension, type OutputFormat } from './formats.js';

export interface DefaultOutputInputs {
    /** Original input argument: file path or `-` for stdin. */
    inputArg: string;
    /** True when input is `-` (stdin). */
    isStdin: boolean;
    /** Resolved output format. */
    format: OutputFormat;
    /** Current working directory; defaults to `process.cwd()`. */
    cwd?: string;
}

/**
 * Resolves the default output path for render operations when `-o` is absent.
 *
 * Rules:
 * - Default-named outputs land in **cwd**, never next to the input.
 * - File input: `<cwd>/<input-base>.<format>` (input directory is ignored).
 * - Stdin input: `<cwd>/roadmap.<format>`.
 */
export function defaultRenderOutputPath(inputs: DefaultOutputInputs): string {
    const cwd = inputs.cwd ?? process.cwd();
    const ext = canonicalExtension(inputs.format);
    if (inputs.isStdin) {
        return path.join(cwd, `roadmap${ext}`);
    }
    const base = path.basename(inputs.inputArg, path.extname(inputs.inputArg)) || 'roadmap';
    return path.join(cwd, `${base}${ext}`);
}

export interface InitOutputInputs {
    /** Positional argument from `--init` (project name); undefined → default `roadmap`. */
    name?: string;
    /** Current working directory; defaults to `process.cwd()`. */
    cwd?: string;
}

/**
 * Resolves the output path for `--init`. The positional is treated as a project
 * *name*, not a file path:
 *
 *  - No extension (`my-project`) → append `.nowline`.
 *  - Already `.nowline` → use literal.
 *  - Other extension → caller should reject as a usage error (exit 2).
 *  - Missing → default name `roadmap`.
 */
export function defaultInitOutputPath(inputs: InitOutputInputs): string {
    const cwd = inputs.cwd ?? process.cwd();
    const name = inputs.name ?? 'roadmap';
    const ext = path.extname(name);
    if (!ext) {
        return path.join(cwd, `${name}.nowline`);
    }
    return path.join(cwd, name);
}

/**
 * Returns true when an `--init` positional has an extension other than
 * `.nowline`. Caller should reject this with an exit-2 usage error.
 */
export function initNameHasIncompatibleExtension(name: string): boolean {
    const ext = path.extname(name).toLowerCase();
    return ext !== '' && ext !== '.nowline';
}

/**
 * Resolves the final output path for render operations, applying the
 * extension-auto-add rule when `-o` is provided and has no extension.
 */
export function resolveRenderOutputPath(args: {
    outputArg: string | undefined;
    isStdout: boolean;
    inputArg: string;
    isStdin: boolean;
    format: OutputFormat;
    cwd?: string;
}): { path: string; isStdout: boolean } {
    if (args.isStdout) {
        return { path: '-', isStdout: true };
    }
    if (args.outputArg !== undefined) {
        return {
            path: autoAddExtension(args.outputArg, args.format),
            isStdout: false,
        };
    }
    return {
        path: defaultRenderOutputPath({
            inputArg: args.inputArg,
            isStdin: args.isStdin,
            format: args.format,
            cwd: args.cwd,
        }),
        isStdout: false,
    };
}

/**
 * True when `outputPath` and `inputPath` are the same file on disk: the same
 * real path (so `./x.nowline` and a symlink to it count), or the same device
 * and inode (a hard link, or a case-insensitive filesystem where the two
 * spellings do not share a real path). A missing output cannot collide; any other failure to resolve it throws a `CliError` (`OutputError`) rather than passing the check.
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
        // guard pass silently. OutputError matches what the write would report.
        const message = err instanceof Error ? err.message : String(err);
        throw new CliError(
            ExitCode.OutputError,
            `nowline: cannot check whether ${outputPath} is the input file: ${message}`,
        );
    }
}
