import { parseArgv } from './cli/args.js';
import { renderHelp, renderVersion } from './cli/help.js';
import { CliError, ExitCode } from './io/exit-codes.js';
import { writeAndFlush } from './io/stdio.js';

// Each command's handler is imported only when that command runs: the render
// path never loads the MCP server SDK or the preview server, and --help,
// --version and usage errors load none of them.
async function run(): Promise<number> {
    const argv = process.argv.slice(2);

    let parsed: ReturnType<typeof parseArgv>;
    try {
        parsed = parseArgv(argv);
    } catch (err) {
        return handleError(err);
    }

    if (parsed.mode === 'help') return printToStdout(renderHelp());
    if (parsed.mode === 'version') return printToStdout(renderVersion());

    try {
        if (parsed.mode === 'init') {
            const { initHandler } = await import('./commands/init.js');
            await initHandler({ args: parsed });
        } else if (parsed.mode === 'serve') {
            const { serveHandler } = await import('./commands/serve.js');
            await serveHandler({ args: parsed });
        } else if (parsed.mode === 'mcp') {
            const { mcpHandler } = await import('./commands/mcp.js');
            await mcpHandler({ args: parsed });
        } else if (parsed.mode === 'print-config' || parsed.mode === 'init-config') {
            const { configHandler } = await import('./commands/config.js');
            await configHandler({ args: parsed });
        } else if (parsed.mode === 'mcp-install' || parsed.mode === 'mcp-uninstall') {
            const { mcpInstallHandler } = await import('./commands/mcp-install.js');
            await mcpInstallHandler({ args: parsed });
        } else {
            const { renderHandler } = await import('./commands/render.js');
            await renderHandler({ args: parsed });
        }
        return ExitCode.Success;
    } catch (err) {
        return handleError(err);
    }
}

// Awaited, so a failed write (a full disk) exits OutputError rather than 0:
// the 'error' listener below ignores the stream event.
async function printToStdout(text: string): Promise<number> {
    try {
        await writeAndFlush(process.stdout, text);
        return ExitCode.Success;
    } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        return handleError(
            new CliError(ExitCode.OutputError, `nowline: could not write stdout: ${reason}`),
        );
    }
}

function handleError(err: unknown): number {
    if (err instanceof CliError) {
        if (err.message) process.stderr.write(`${err.message}\n`);
        return err.exitCode;
    }
    const message = err instanceof Error ? (err.stack ?? err.message) : String(err);
    process.stderr.write(`${message}\n`);
    return ExitCode.ValidationError;
}

// A failed write to stdout or stderr also emits 'error' on the stream, and an
// unhandled one crashes the process with a stack trace. The writes that matter
// report their own failure through the write callback (io/stdio.ts): a reader
// that closed early (`| head`) is a normal exit, anything else exits with
// OutputError. So the event itself is ignored here.
for (const stream of [process.stdout, process.stderr]) {
    stream.on('error', () => {});
}

run()
    .then((code) => {
        process.exit(code);
    })
    .catch((err: unknown) => {
        const message = err instanceof Error ? (err.stack ?? err.message) : String(err);
        process.stderr.write(`${message}\n`);
        process.exit(ExitCode.ValidationError);
    });
