import { InvalidPortError, InvalidShareOriginError, startMcpServer } from '@nowline/mcp/start';
import type { ParsedArgs } from '../cli/args.js';
import { CliError, ExitCode } from '../io/exit-codes.js';
import { createLog } from '../io/log.js';

/**
 * `nowline --mcp` handler.
 *
 * Starts the Model Context Protocol server through the same `startMcpServer`
 * that `npx @nowline/mcp` calls, so `--root` (expansion and the binary-export
 * delivery default), `--port`, `--no-skills`, `--no-local-files`, `--share-origin` and the reported version behave
 * identically.
 *
 * Transport selection:
 *   stdio (default)  — when --port is absent.
 *   Streamable HTTP  — when --port <N> is supplied; listens on 127.0.0.1:<N>.
 *
 * Runs until the process receives SIGINT/SIGTERM or the client closes stdin.
 */
export async function mcpHandler({ args }: { args: ParsedArgs }): Promise<void> {
    try {
        await startMcpServer({
            root: args.root,
            port: args.port,
            skills: args.noSkills === true ? false : undefined,
            localFiles: args.noLocalFiles === true ? false : undefined,
            shareOrigin: args.shareOrigin,
            onListening: (url) =>
                createLog(args.logLevel).notice(`nowline: MCP Streamable HTTP listening on ${url}`),
        });
    } catch (err) {
        if (err instanceof InvalidPortError || err instanceof InvalidShareOriginError) {
            throw new CliError(ExitCode.InputError, `nowline: ${err.message}`);
        }
        // A listener failure (EADDRINUSE, EACCES, ...) carries a `code`; a bind
        // failure is an output-side failure, so it exits 3 rather than the
        // validation code an unhandled error would give.
        const code = (err as NodeJS.ErrnoException | undefined)?.code;
        if (args.port !== undefined && typeof code === 'string') {
            const reason = err instanceof Error ? err.message : String(err);
            throw new CliError(
                ExitCode.OutputError,
                `nowline: cannot listen on 127.0.0.1:${args.port}: ${reason}`,
            );
        }
        throw err;
    }
}
