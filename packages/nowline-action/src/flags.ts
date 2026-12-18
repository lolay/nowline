// How every action input reaches the CLI, in one table. `buildRenderArgs`
// builds the CLI arguments from it, and `scripts/check-flag-parity.mjs` checks
// it against `nowline`'s flags and `action.yml` in `make lint`
// (specs/paged-export.md D4). Keep this module free of runtime imports: the
// check loads it with Node's built-in type stripping, without a build.
//
// The rule: every long CLI flag is an input with the flag's name verbatim, or
// an exception with a reason. An input named as a flag is passed as that flag.

/**
 * How an input becomes CLI arguments:
 * - `value`: `--<name>=<value>` (one argument) when the input is non-empty.
 * - `switch`: `--<name>` when the input is `true`; `false` or empty passes nothing.
 * - `path`: like `value`, but a relative path resolves against the repo root
 *   first, because markdown-mode renders run from the markdown file's directory.
 * - `font`: like `path`, but only a value that looks like a file path resolves
 *   (the CLI's own test); an alias such as `dejavu` passes as written.
 */
export type FlagKind = 'value' | 'switch' | 'path' | 'font';

export interface FlagInput {
    /** The input's name, which is also the flag's long name. */
    readonly input: string;
    readonly kind: FlagKind;
}

/**
 * Inputs passed as the flag of the same name, in the order they are appended
 * after `<input> -o <output> -f <format>`. Each is passed only when set, so an
 * older `cli-version` never sees a flag it doesn't know.
 */
export const FLAG_INPUTS: readonly FlagInput[] = [
    { input: 'config', kind: 'path' },
    { input: 'theme', kind: 'value' },
    { input: 'non-working', kind: 'value' },
    { input: 'now', kind: 'value' },
    { input: 'from', kind: 'value' },
    { input: 'until', kind: 'value' },
    { input: 'split', kind: 'value' },
    { input: 'page-break', kind: 'value' },
    { input: 'background', kind: 'value' },
    { input: 'width', kind: 'value' },
    { input: 'scale', kind: 'value' },
    { input: 'locale', kind: 'value' },
    { input: 'timezone', kind: 'value' },
    { input: 'no-links', kind: 'switch' },
    { input: 'strict', kind: 'switch' },
    { input: 'no-includes', kind: 'switch' },
    { input: 'use-system-fonts', kind: 'switch' },
    { input: 'headless', kind: 'switch' },
    { input: 'asset-root', kind: 'path' },
    { input: 'include-root', kind: 'path' },
    { input: 'font-sans', kind: 'font' },
    { input: 'font-mono', kind: 'font' },
    { input: 'page-size', kind: 'value' },
    { input: 'orientation', kind: 'value' },
    { input: 'margin', kind: 'value' },
    { input: 'pages', kind: 'value' },
    { input: 'min-text-size', kind: 'value' },
    { input: 'start', kind: 'value' },
];

/**
 * Output formats, by mode (specs/action-formats.md F1). `check-flag-parity.mjs`
 * checks them against the CLI's `ALL_OUTPUT_FORMATS`.
 */

/** Formats file mode renders: every CLI output format, in the CLI's order. */
export const FILE_MODE_FORMATS: readonly string[] = [
    'svg',
    'png',
    'pdf',
    'html',
    'mermaid',
    'xlsx',
    'pptx',
    'msproj',
    'json',
    'nowline',
];

/** Formats markdown mode renders: the ones that draw inline as an image. */
export const MARKDOWN_FORMATS: readonly string[] = ['svg', 'png'];

/** CLI output formats the action does not render, and why. Empty today. */
export const FORMAT_EXCEPTIONS: Readonly<Record<string, string>> = {};

/**
 * Output extensions that name a format, as the CLI maps them
 * (`formatFromExtension`). `.xml` is not inferred, as in the CLI: it needs
 * `format: msproj`.
 */
export const EXTENSION_FORMATS: Readonly<Record<string, string>> = {
    '.svg': 'svg',
    '.png': 'png',
    '.pdf': 'pdf',
    '.html': 'html',
    '.htm': 'html',
    '.md': 'mermaid',
    '.markdown': 'mermaid',
    '.xlsx': 'xlsx',
    '.pptx': 'pptx',
    '.json': 'json',
    '.nowline': 'nowline',
};

/** Inputs named as a flag that the action always passes itself, first. */
export const FIXED_FLAG_INPUTS: Readonly<Record<string, string>> = {
    output: 'passed as -o: the output path in file mode, one per block in markdown mode',
    format: 'passed as -f on every render',
};

/** Inputs that are not CLI flags. */
export const ACTION_ONLY_INPUTS: Readonly<Record<string, string>> = {
    mode: 'chooses file or markdown mode',
    input: 'the positional input path in file mode',
    files: 'the markdown glob in markdown mode',
    'output-dir': 'where markdown mode writes its images',
    args: 'extra arguments appended to every render',
    'cli-version': 'which @nowline/cli the action installs',
};

const OTHER_MODE = 'another CLI mode; the action only renders';

/** Long CLI flags with no input, and why. */
export const FLAG_EXCEPTIONS: Readonly<Record<string, string>> = {
    help: OTHER_MODE,
    version: OTHER_MODE,
    serve: OTHER_MODE,
    host: 'a --serve option',
    port: 'a --serve and --mcp option',
    open: 'a --serve option',
    init: OTHER_MODE,
    template: 'an --init option',
    'print-config': OTHER_MODE,
    'init-config': OTHER_MODE,
    mcp: OTHER_MODE,
    'mcp-install': OTHER_MODE,
    'mcp-uninstall': OTHER_MODE,
    root: 'an MCP option',
    'no-skills': 'an MCP option',
    'no-local-files': 'an MCP option',
    'share-url': 'an MCP option',
    scope: 'an --mcp-install option',
    server: 'an --mcp-install option',
    'dry-run': 'the action always writes its output',
    verbose: 'logging: pass it through the args input',
    quiet: 'logging: pass it through the args input',
    'diagnostic-format': 'the action reads the exit code, not diagnostics',
    'input-format': 'the action renders .nowline files and markdown blocks',
};
