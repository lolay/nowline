import { type FSWatcher, promises as fs, watch as fsWatch } from 'node:fs';
import * as http from 'node:http';
import * as path from 'node:path';
import { describeWindowError } from '@nowline/config';
import { isRoutedResolveDiagnostic } from '@nowline/core';
import { cutsEverythingNotice } from '@nowline/export';
import { createAssetResolver } from '@nowline/export/node';
import type { ThemeName } from '@nowline/layout';
import { renderSvg, stageRoadmap } from '@nowline/renderer';
import type { ParsedArgs } from '../cli/args.js';
import { resolveIncludeSetup } from '../cli/include-policy.js';
import { resolveCliOptions } from '../cli/options.js';
import { getServices, parseSource } from '../core/parse.js';
import {
    adaptResolveDiagnostic,
    type DiagnosticSource,
    formatDiagnostics,
} from '../diagnostics/index.js';
import {
    describeContentLocaleSource,
    operatorLocale,
    readDirectiveLocale,
    resolveLocaleOverride,
} from '../i18n/locale.js';
import { legacyStartDir, loadCliConfig } from '../io/config.js';
import { CliError, ExitCode } from '../io/exit-codes.js';
import { createLog, type Log } from '../io/log.js';
import { errorsOnlyWhenQuiet } from './render.js';

export interface ServeHandlerOptions {
    args: ParsedArgs;
    /** Test seam: cwd override. Defaults to `process.cwd()`. */
    cwd?: string;
}

/**
 * `--serve` mode handler. Starts a local HTTP server that watches the input
 * file and live-reloads the rendered SVG via Server-Sent Events.
 *
 * If `-o <path>` is provided, also writes the rendered SVG to that path on
 * each successful rebuild. `-o -` (stdout) is rejected with exit 2 — serving
 * to stdout is meaningless in this mode.
 */
export async function serveHandler(options: ServeHandlerOptions): Promise<void> {
    const { args } = options;
    const cwd = options.cwd ?? process.cwd();

    if (!args.positional) {
        throw new CliError(
            ExitCode.InputError,
            'nowline: --serve requires an input file. Pass a path or run `nowline --help`.',
        );
    }
    if (args.positional === '-') {
        throw new CliError(
            ExitCode.InputError,
            'nowline: --serve cannot read from stdin. Pass a file path.',
        );
    }
    if (args.output === '-') {
        throw new CliError(
            ExitCode.InputError,
            'nowline: --serve does not support -o - (stdout). Use a file path or omit -o.',
        );
    }

    const log = createLog(args.logLevel);
    const port = parsePort(args.port);
    const host = args.host ?? '127.0.0.1';
    const { config, root: configRoot } = await loadCliConfig({
        explicit: args.config,
        cwd,
        legacyStartDir: legacyStartDir(args.positional, cwd),
        log,
    });
    // The same resolution as render: flag > config file > default, so --width,
    // the config width, --no-links and --strict apply here too.
    const cliOptions = resolveCliOptions(args, config, { configRoot, cwd });
    cliOptions.assertValid();
    // The preview is an SVG, a drawn format: it takes the window.
    cliOptions.assertFromValid('svg');
    cliOptions.assertUntilValid('svg');
    const from = cliOptions.fromFor('svg');
    const until = cliOptions.untilFor('svg');
    const { theme, today, width, nonWorking } = cliOptions.surface;
    const resolvedLocale = resolveLocaleOverride({
        flag: args.locale,
        env: process.env,
        rc: cliOptions.rcLocale,
    });
    const locale = resolvedLocale.tag;
    const opLocale = operatorLocale(resolvedLocale);

    const givenPath = path.resolve(cwd, args.positional);
    try {
        await fs.access(givenPath);
    } catch {
        throw new CliError(ExitCode.InputError, `nowline: file not found: ${args.positional}`);
    }
    // Under --include-root the input is its real path, which the include
    // root is compared against.
    const { policy: includePolicy, inputPath } = await resolveIncludeSetup(args, givenPath, cwd);

    // `--asset-root`, else the config `asset-root` (relative to the config's root), else
    // the input's directory.
    const assetRoot = cliOptions.assetRoot ?? path.dirname(inputPath);

    const fileSink = args.output ? path.resolve(cwd, args.output) : undefined;

    const clients = new Set<http.ServerResponse>();
    let lastPayload: { kind: 'svg'; body: string } | { kind: 'error'; body: string } = {
        kind: 'svg',
        body: '',
    };

    const rebuild = async (): Promise<void> => {
        try {
            const text = await fs.readFile(inputPath, 'utf-8');
            const parse = await parseSource(text, inputPath, { validate: true });
            if (parse.hasErrors) {
                const sources = new Map<string, DiagnosticSource>([[inputPath, parse.source]]);
                const format = (diagnostics: typeof parse.diagnostics): string =>
                    formatDiagnostics(diagnostics, 'text', sources, {
                        color: false,
                        operatorLocale: opLocale,
                    });
                // The browser always gets the full report; stderr honors -q.
                const rendered = format(parse.diagnostics);
                lastPayload = { kind: 'error', body: rendered };
                process.stderr.write(`${format(errorsOnlyWhenQuiet(parse.diagnostics, log))}\n`);
                broadcast(clients, 'error', rendered);
                return;
            }
            const directive = readDirectiveLocale(parse.ast);
            const { tag, source } = describeContentLocaleSource(directive, resolvedLocale);
            log.verbose(`nowline: locale=${tag} (${source})`);
            // Included files' text, kept for the code frames of routed diagnostics.
            const sources = new Map<string, DiagnosticSource>([[inputPath, parse.source]]);
            const assetResolver = createAssetResolver(assetRoot);
            const stage = await stageRoadmap({
                source: text,
                sourcePath: inputPath,
                services: getServices(),
                readSource: async (absPath) => {
                    const contents = await fs.readFile(absPath, 'utf-8');
                    sources.set(absPath, { file: absPath, contents });
                    return contents;
                },
                assetResolver,
                document: parse.document,
                layout: { theme, today, locale, width, nonWorking, from, until },
                includePolicy,
            });
            if (stage.kind === 'invalid') {
                // The parse above found no errors, so the stage cannot disagree.
                throw new Error(`${inputPath} failed validation.`);
            }
            if (stage.kind === 'include-error') {
                // Uncoded include errors keep their one-line form, broadcast
                // only, and take precedence: when any is present, routed
                // (wave-rule) diagnostics are dropped. Otherwise routed
                // diagnostics are reported like validator diagnostics
                // (specs/waves.md §6.1).
                const legacy = stage.resolved.diagnostics
                    .filter((d) => d.severity === 'error' && !isRoutedResolveDiagnostic(d))
                    .map((d) => `${d.sourcePath}: ${d.message}`)
                    .join('\n');
                let msg = legacy;
                if (!legacy && stage.routed.some((d) => d.severity === 'error')) {
                    const diagnostics = [
                        ...parse.diagnostics,
                        ...stage.routed.map((d) =>
                            adaptResolveDiagnostic(
                                d,
                                d.sourcePath,
                                sources.get(d.sourcePath)?.contents,
                            ),
                        ),
                    ];
                    const format = (shown: typeof diagnostics): string =>
                        formatDiagnostics(shown, 'text', sources, {
                            color: false,
                            operatorLocale: opLocale,
                        });
                    process.stderr.write(`${format(errorsOnlyWhenQuiet(diagnostics, log))}\n`);
                    msg = format(diagnostics);
                }
                lastPayload = { kind: 'error', body: msg };
                broadcast(clients, 'error', msg);
                return;
            }
            const cutNotice = cutsEverythingNotice(stage);
            if (cutNotice) log.notice(cutNotice);
            // The logo's load warnings, then the renderer's; `--strict` makes
            // any of them an error, as in render.
            const warnings = [...stage.warnings];
            const svg = await renderSvg(stage.model, {
                assetResolver,
                logo: stage.logo,
                noLinks: args.noLinks,
                strict: args.strict,
                warn: (m) => warnings.push(m),
            });
            if (args.strict && warnings.length > 0) {
                throw new Error(`render warnings (--strict): ${warnings.join('; ')}`);
            }
            for (const m of warnings) log.notice(`warning: ${m}`);
            lastPayload = { kind: 'svg', body: svg };
            if (fileSink) {
                try {
                    await fs.writeFile(fileSink, svg);
                    log.verbose(`nowline: wrote ${fileSink}`);
                } catch (err) {
                    const msg = err instanceof Error ? err.message : String(err);
                    process.stderr.write(`nowline: failed to write ${fileSink}: ${msg}\n`);
                }
            }
            broadcast(clients, 'update', svg);
        } catch (err) {
            const windowError = describeWindowError(err, cliOptions.windowSources('svg'));
            const msg = windowError
                ? `nowline: ${windowError}`
                : err instanceof Error
                  ? err.message
                  : String(err);
            lastPayload = { kind: 'error', body: msg };
            process.stderr.write(`error: ${msg}\n`);
            broadcast(clients, 'error', msg);
        }
    };

    await rebuild();

    const watcher = watchFile(inputPath, rebuild);
    const server = http.createServer((req, res) => {
        const url = req.url ?? '/';
        if (url === '/' || url === '/index.html') {
            res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
            res.end(shellHtml(theme));
            return;
        }
        if (url === '/svg') {
            res.writeHead(200, { 'content-type': 'image/svg+xml; charset=utf-8' });
            res.end(lastPayload.kind === 'svg' ? lastPayload.body : emptySvg);
            return;
        }
        if (url === '/events') {
            res.writeHead(200, {
                'content-type': 'text/event-stream',
                'cache-control': 'no-cache, no-transform',
                connection: 'keep-alive',
            });
            clients.add(res);
            res.write(`event: hello\ndata: connected\n\n`);
            const initialEvent = lastPayload.kind === 'svg' ? 'update' : 'error';
            sendEvent(res, initialEvent, lastPayload.body);
            req.on('close', () => {
                clients.delete(res);
            });
            return;
        }
        res.writeHead(404);
        res.end('not found');
    });

    await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => {
            server.off('error', reject);
            resolve();
        });
    }).catch((err: unknown) => {
        watcher.close();
        const code = (err as NodeJS.ErrnoException | undefined)?.code;
        if (typeof code !== 'string') throw err;
        const reason = err instanceof Error ? err.message : String(err);
        throw new CliError(
            ExitCode.OutputError,
            `nowline: cannot listen on ${host}:${port}: ${reason}`,
        );
    });
    process.stdout.write(`nowline serve: http://${host}:${port}\n`);

    if (args.open) {
        await openBrowser(`http://${host}:${port}`, log);
    }

    const shutdown = async (): Promise<void> => {
        watcher.close();
        for (const c of clients) {
            try {
                c.end();
            } catch {
                /* ignore */
            }
        }
        clients.clear();
        server.close();
    };
    process.once('SIGINT', () => {
        void shutdown().then(() => process.exit(0));
    });
    process.once('SIGTERM', () => {
        void shutdown().then(() => process.exit(0));
    });

    // Keep the process alive until a signal.
    await new Promise<void>(() => {});
}

function parsePort(raw: string | undefined): number {
    const port = parseInt(raw ?? '4318', 10);
    if (!Number.isFinite(port) || port <= 0 || port >= 65536) {
        throw new CliError(ExitCode.InputError, `nowline: invalid --port "${raw}".`);
    }
    return port;
}

function sendEvent(res: http.ServerResponse, event: string, data: string): void {
    const lines = data
        .split('\n')
        .map((l) => `data: ${l}`)
        .join('\n');
    res.write(`event: ${event}\n${lines}\n\n`);
}

function broadcast(clients: Set<http.ServerResponse>, event: string, data: string): void {
    for (const c of clients) {
        try {
            sendEvent(c, event, data);
        } catch {
            clients.delete(c);
        }
    }
}

function watchFile(target: string, onChange: () => Promise<void>): FSWatcher {
    let timer: NodeJS.Timeout | undefined;
    const w = fsWatch(target, { persistent: true }, () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
            void onChange();
        }, 75);
    });
    return w;
}

async function openBrowser(url: string, log: Log): Promise<void> {
    const { spawn } = await import('node:child_process');
    const platform = process.platform;
    const command = platform === 'darwin' ? 'open' : platform === 'win32' ? 'cmd' : 'xdg-open';
    const argList = platform === 'win32' ? ['/c', 'start', '', url] : [url];
    try {
        const child = spawn(command, argList, { stdio: 'ignore', detached: true });
        child.unref();
    } catch {
        log.notice(`nowline: warning — failed to open browser; visit ${url} manually.`);
    }
}

const emptySvg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="60"><text x="10" y="30" font-family="system-ui" font-size="14" fill="#999">no output yet</text></svg>';

function shellHtml(theme: ThemeName): string {
    // Only dark needs dark chrome; grayscale sits on the light page.
    const bg = theme === 'dark' ? '#121212' : '#ffffff';
    const fg = theme === 'dark' ? '#e0e0e0' : '#212121';
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>nowline serve</title>
<style>
  html, body { margin: 0; padding: 0; height: 100%; background: ${bg}; color: ${fg}; font-family: system-ui, -apple-system, sans-serif; }
  #root { padding: 12px; }
  #error { display: none; position: fixed; bottom: 0; left: 0; right: 0; padding: 12px; background: rgba(183,28,28,0.9); color: white; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre-wrap; max-height: 40%; overflow: auto; }
  #error.show { display: block; }
  #root svg { max-width: 100%; height: auto; display: block; }
</style>
</head>
<body>
<div id="root"></div>
<pre id="error"></pre>
<script>
(function(){
  var root = document.getElementById('root');
  var errBox = document.getElementById('error');
  function show(svg){
    root.innerHTML = svg;
    errBox.className = '';
    errBox.textContent = '';
  }
  function err(msg){
    errBox.textContent = msg;
    errBox.className = 'show';
  }
  fetch('/svg').then(function(r){ return r.text(); }).then(show).catch(function(e){ err(String(e)); });
  var ev = new EventSource('/events');
  ev.addEventListener('update', function(e){ show(e.data); });
  ev.addEventListener('error', function(e){
    if (e.data) err(e.data);
  });
})();
</script>
</body>
</html>
`;
}
