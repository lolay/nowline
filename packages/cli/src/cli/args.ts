import { type ParseArgsConfig, parseArgs } from 'node:util';
import { isDiagnosticFormat } from '../diagnostics/format.js';
import { CliError, ExitCode } from '../io/exit-codes.js';
import type { LogLevel } from '../io/log.js';
import { ARGV_OPTIONS } from './argv-options.js';

export type ModeKind =
    | 'render'
    | 'serve'
    | 'init'
    | 'mcp'
    | 'mcp-install'
    | 'mcp-uninstall'
    | 'print-config'
    | 'init-config'
    | 'help'
    | 'version';

export type McpScope = 'user' | 'project';
export type McpServerKind = 'self' | 'npx';

export interface ParsedArgs {
    /** Resolved mode after dispatch (mutual-exclusivity already checked). */
    mode: ModeKind;
    /**
     * Positional argument, or undefined. Render = input path. Init = project name. Serve = input path.
     * MCP install / uninstall = client id. `--print-config` = `effective` or
     * nothing. `--init-config` = the file to write.
     */
    positional?: string;
    /** True if `--dry-run` / `-n` was passed (render and MCP install / uninstall). */
    dryRun: boolean;
    /** Logging level. Verbose and quiet are mutually exclusive. */
    logLevel: LogLevel;

    // I/O
    output?: string;
    format?: string;
    inputFormat?: string;
    /** `--config <file>`: read settings from this file only (specs/paged-export.md D2). */
    config?: string;

    // Render options
    theme?: string;
    /** Now-line date string from `--now`. Undefined means "use the actual
     *  current date" (the default). The literal value `"-"` means
     *  "suppress the now-line entirely" (mirrors the Unix-`-` convention
     *  used elsewhere in the CLI). Accepts YYYY-MM-DD (floating) or a
     *  full ISO 8601 instant with Z/offset; parsed downstream by resolveToday. */
    now?: string;
    /**
     * Raw `--from` value: the first day a drawn render shows, `YYYY-MM-DD`.
     * `"-"` clears the config file's `from:`. Validated against the format
     * by `assertExportSettingsValid`.
     */
    from?: string;
    /**
     * Raw `--until` value: the last day a drawn render shows, `YYYY-MM-DD`.
     * `"-"` clears the config file's `until:`. Validated against the format
     * by `assertExportSettingsValid`.
     */
    until?: string;
    /**
     * Raw `--split` value: the first day of each new piece of a pdf or pptx
     * render, `YYYY-MM-DD` dates separated by commas. `"-"` clears the config
     * file's `split:`. Validated against the format by
     * `assertExportSettingsValid`.
     */
    split?: string;
    /**
     * Raw `--page-break` value: swimlane ids separated by commas, each starting
     * a new page or slide of a pdf or pptx render. `"-"` clears the config
     * file's `page-break:`. Validated against the format by
     * `assertExportSettingsValid`, and against the roadmap's lanes by the kernel.
     */
    pageBreak?: string;
    /**
     * IANA timezone name, ISO 8601 offset, `"UTC"`, `"Z"`, or `"local"`.
     * Governs which civil date is "today" when `--now` is omitted.
     * Defaults to the host's local zone when absent.
     * Ignored when `--now` carries an explicit date or embedded offset.
     */
    timezone?: string;
    noLinks: boolean;
    scale?: string;
    strict: boolean;
    width?: string;
    /**
     * Raw `--non-working` value (`hide` or `show`). Undefined means unset, so
     * the file's `default roadmap non-working:` key still applies. Validated
     * by the render and serve commands, like `--width`.
     */
    nonWorking?: string;
    assetRoot?: string;
    /**
     * Raw `--background` value (`theme` or `none`). Undefined means unset, so
     * the config's `background:` key applies. Validated in `resolveCliOptions`.
     */
    background?: string;
    /**
     * `--include-root <dir>`: every include must resolve inside this
     * directory, and a stdin input's includes resolve against it.
     * Validated by the render and serve commands.
     */
    includeRoot?: string;
    /** `--no-includes`: every `include` is an error and nothing is read. */
    noIncludes: boolean;

    // Format-specific options (m2c)
    pageSize?: string;
    orientation?: string;
    margin?: string;
    /** `--pages <1|auto>`: PDF only; validated per format in `resolveCliOptions`. */
    pages?: string;
    /** `--min-text-size <pt>`: PDF with `--pages auto`, and pptx; validated per format in `resolveCliOptions`. */
    minTextSize?: string;
    fontSans?: string;
    fontMono?: string;
    headless: boolean;
    /**
     * Opt in to the platform font probe for raster/PDF export. Off by default
     * (bundled-first): exports use the bundled DejaVu pair on every OS so the
     * output is identical cross-platform and matches the live preview.
     */
    useSystemFonts: boolean;
    start?: string;

    /**
     * BCP-47 locale override (`fr-CA`, `fr`, …). When omitted the CLI
     * falls back to `LC_ALL` / `LC_MESSAGES` / `LANG`, then to the
     * file's `nowline v1 locale:` directive, then to `en-US`. See
     * `specs/localization.md`.
     */
    locale?: string;

    // Serve options
    port?: string;
    host?: string;
    open: boolean;

    // Validate / dry-run formatting. `text` or `json`; validated in parseArgv.
    // Undefined means "not given": the render handler defaults to `json` for
    // `--dry-run --format=json` and `text` otherwise.
    diagnosticFormat?: 'text' | 'json';

    // Init
    template?: string;

    // MCP
    root?: string;
    /** `--no-skills`: `--mcp` leaves the MCP Skills extension off. */
    noSkills?: boolean;
    /** `--no-local-files`: `--mcp` runs without local file access (the hosted mode). */
    noLocalFiles?: boolean;
    /** `--share-url`: the URL template `--mcp` share links open; validated by `--mcp` at startup. */
    shareUrl?: string;
    /** `--scope` for --mcp-install / --mcp-uninstall; validated in parseArgv. */
    scope?: McpScope;
    /** `--server` for --mcp-install; validated in parseArgv. */
    server?: McpServerKind;
}

export { ARGV_OPTIONS };

/**
 * Pure argument parser. Walks `argv` once, identifies mode flags, applies
 * mutual-exclusivity rules, and returns a fully-resolved `ParsedArgs`. Throws
 * `CliError(ExitCode.InputError)` for usage errors.
 *
 * Help / version short-circuit any other flag combinations.
 */
export function parseArgv(argv: readonly string[]): ParsedArgs {
    if (argv.length === 0) {
        return {
            mode: 'help',
            dryRun: false,
            logLevel: 'normal',
            noLinks: false,
            noIncludes: false,
            strict: false,
            open: false,
            headless: false,
            useSystemFonts: false,
        };
    }

    const config: ParseArgsConfig = {
        args: argv as string[],
        allowPositionals: true,
        strict: true,
        options: ARGV_OPTIONS,
    };

    let parsed: ReturnType<typeof parseArgs>;
    try {
        parsed = parseArgs(config);
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        throw new CliError(ExitCode.InputError, formatUsageError(message));
    }

    const values = parsed.values as Record<string, unknown>;
    const positionals = parsed.positionals;

    if (values.help === true) {
        return {
            mode: 'help',
            dryRun: false,
            logLevel: 'normal',
            noLinks: false,
            noIncludes: false,
            strict: false,
            open: false,
            headless: false,
            useSystemFonts: false,
        };
    }
    if (values.version === true) {
        return {
            mode: 'version',
            dryRun: false,
            logLevel: 'normal',
            noLinks: false,
            noIncludes: false,
            strict: false,
            open: false,
            headless: false,
            useSystemFonts: false,
        };
    }

    if (values.verbose === true && values.quiet === true) {
        throw new CliError(
            ExitCode.InputError,
            'nowline: --verbose and --quiet are mutually exclusive.',
        );
    }

    const modes: ModeKind[] = [];
    if (values.serve === true) modes.push('serve');
    if (values.init === true) modes.push('init');
    if (values.mcp === true) modes.push('mcp');
    if (values['mcp-install'] === true) modes.push('mcp-install');
    if (values['mcp-uninstall'] === true) modes.push('mcp-uninstall');
    if (values['print-config'] === true) modes.push('print-config');
    if (values['init-config'] === true) modes.push('init-config');
    if (modes.length > 1) {
        throw new CliError(
            ExitCode.InputError,
            `nowline: --${modes[0]} and --${modes[1]} are mutually exclusive.`,
        );
    }

    const dryRun = values['dry-run'] === true;
    const mode: ModeKind = modes[0] ?? 'render';

    if (
        dryRun &&
        (mode === 'serve' ||
            mode === 'init' ||
            mode === 'mcp' ||
            mode === 'print-config' ||
            mode === 'init-config')
    ) {
        throw new CliError(
            ExitCode.InputError,
            `nowline: --dry-run cannot be combined with --${mode}.`,
        );
    }

    if (positionals.length > 1) {
        const extras = positionals
            .slice(1)
            .map((p) => JSON.stringify(p))
            .join(' ');
        throw new CliError(ExitCode.InputError, `nowline: unexpected extra arguments: ${extras}.`);
    }

    if (values['no-includes'] === true && values['include-root'] !== undefined) {
        throw new CliError(
            ExitCode.InputError,
            'nowline: --no-includes and --include-root are mutually exclusive.',
        );
    }

    const scope = stringOrUndefined(values.scope);
    if (scope !== undefined && scope !== 'user' && scope !== 'project') {
        throw new CliError(
            ExitCode.InputError,
            `nowline: invalid --scope "${scope}". Expected user or project.`,
        );
    }
    const server = stringOrUndefined(values.server);
    if (server !== undefined && server !== 'self' && server !== 'npx') {
        throw new CliError(
            ExitCode.InputError,
            `nowline: invalid --server "${server}". Expected self or npx.`,
        );
    }

    const rawDiagnosticFormat = stringOrUndefined(values['diagnostic-format']);
    if (rawDiagnosticFormat !== undefined && !isDiagnosticFormat(rawDiagnosticFormat)) {
        throw new CliError(
            ExitCode.InputError,
            `nowline: invalid --diagnostic-format "${rawDiagnosticFormat}". Expected text or json. Try --help for usage.`,
        );
    }

    const logLevel: LogLevel =
        values.verbose === true ? 'verbose' : values.quiet === true ? 'quiet' : 'normal';

    return {
        mode,
        positional: positionals[0],
        dryRun,
        logLevel,
        output: stringOrUndefined(values.output),
        format: stringOrUndefined(values.format),
        inputFormat: stringOrUndefined(values['input-format']),
        config: stringOrUndefined(values.config),
        theme: stringOrUndefined(values.theme),
        now: stringOrUndefined(values.now),
        from: stringOrUndefined(values.from),
        until: stringOrUndefined(values.until),
        split: stringOrUndefined(values.split),
        pageBreak: stringOrUndefined(values['page-break']),
        timezone: stringOrUndefined(values.timezone),
        noLinks: values['no-links'] === true,
        scale: stringOrUndefined(values.scale),
        strict: values.strict === true,
        width: stringOrUndefined(values.width),
        nonWorking: stringOrUndefined(values['non-working']),
        assetRoot: stringOrUndefined(values['asset-root']),
        background: stringOrUndefined(values.background),
        includeRoot: stringOrUndefined(values['include-root']),
        noIncludes: values['no-includes'] === true,
        port: stringOrUndefined(values.port),
        host: stringOrUndefined(values.host),
        open: values.open === true,
        diagnosticFormat: rawDiagnosticFormat,
        template: stringOrUndefined(values.template),
        pageSize: stringOrUndefined(values['page-size']),
        orientation: stringOrUndefined(values.orientation),
        margin: stringOrUndefined(values.margin),
        pages: stringOrUndefined(values.pages),
        minTextSize: stringOrUndefined(values['min-text-size']),
        fontSans: stringOrUndefined(values['font-sans']),
        fontMono: stringOrUndefined(values['font-mono']),
        headless: values.headless === true,
        useSystemFonts: values['use-system-fonts'] === true,
        start: stringOrUndefined(values.start),
        locale: stringOrUndefined(values.locale),
        root: stringOrUndefined(values.root),
        noSkills: values['no-skills'] === true,
        noLocalFiles: values['no-local-files'] === true,
        shareUrl: stringOrUndefined(values['share-url']),
        scope,
        server,
    };
}

function stringOrUndefined(value: unknown): string | undefined {
    if (typeof value === 'string') return value;
    return undefined;
}

function formatUsageError(message: string): string {
    if (message.startsWith('Unknown option')) {
        return `nowline: ${message}. Try --help for usage.`;
    }
    if (message.includes('expected')) {
        return `nowline: ${message}. Try --help for usage.`;
    }
    return `nowline: ${message}`;
}
