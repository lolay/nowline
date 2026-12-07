import { parseArgv } from './cli/args.js';
import { renderHelp, renderVersion } from './cli/help.js';
import { CliError, ExitCode } from './io/exit-codes.js';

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

    if (parsed.mode === 'help') {
        process.stdout.write(renderHelp());
        return ExitCode.Success;
    }
    if (parsed.mode === 'version') {
        process.stdout.write(renderVersion());
        return ExitCode.Success;
    }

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

function handleError(err: unknown): number {
    if (err instanceof CliError) {
        if (err.message) process.stderr.write(`${err.message}\n`);
        return err.exitCode;
    }
    const message = err instanceof Error ? (err.stack ?? err.message) : String(err);
    process.stderr.write(`${message}\n`);
    return ExitCode.ValidationError;
}

run()
    .then((code) => {
        process.exitCode = code;
    })
    .catch((err: unknown) => {
        const message = err instanceof Error ? (err.stack ?? err.message) : String(err);
        process.stderr.write(`${message}\n`);
        process.exitCode = ExitCode.ValidationError;
    });
