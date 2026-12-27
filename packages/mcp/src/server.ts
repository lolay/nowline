// @nowline/mcp server factory.
//
// Creates and configures an McpServer instance with all tools, resources, and
// prompts.  The factory is shared by the entry-point bin (npx @nowline/mcp)
// and the CLI's --mcp flag so both paths expose an identical surface.
//
// Spec: specs/mcp.md.

import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import {
    getUiCapability,
    RESOURCE_MIME_TYPE,
    registerAppResource,
    registerAppTool,
} from '@modelcontextprotocol/ext-apps/server';
import { isInputRequiredResult, McpServer, type ServerContext } from '@modelcontextprotocol/server';
import {
    BACKGROUND_FORMATS,
    BACKGROUNDS,
    describeWindowError,
    PAGE_BREAK_FORMATS,
    SPLIT_FORMATS,
    type SurfaceOptions,
    WINDOW_FORMATS,
    type WindowSources,
} from '@nowline/config';
import {
    type IncludePolicy,
    type NowlineFile,
    parseNowlineJson,
    printNowlineFile,
} from '@nowline/core';
import {
    acceptStagedRoadmap,
    cutsEverythingNotice,
    type ExportFormat,
    exportDocument,
    exportStaged,
    type HostEnv,
    IncludeResolveError,
    type RenderInputs,
} from '@nowline/export';
import { createNodeHostEnv, readAssetUnder } from '@nowline/export/node';
import { resolveFonts } from '@nowline/export-core/fonts/node';
import { NON_WORKING_DISPLAYS, THEME_NAMES } from '@nowline/layout';
import { buildShareLink, type ShareOption } from '@nowline/share-link';
import { z } from 'zod';
import { NOWLINE_MCP_ICONS } from './branding.js';
import { CAPABILITIES } from './capabilities.js';
import { type McpConfigFile, NO_CONFIG_FILE, readMcpConfig } from './config-file.js';
import {
    buildDocument,
    collectMcpDiagnostics,
    DEFAULT_RENDER_WIDTH,
    diagnosticsErrorBlock,
    diagnosticsErrorResponse,
    handleToolError,
    InputRequiredError,
    includeDiagnosticsResponse,
    LAYOUT_INSIGHT_HINT,
    layoutInsightsFromStage,
    MCP_PNG_SCALE,
    type McpInsight,
    REVIEW_MAX_WIDTH,
    routedResolveDiagnosticsToMcp,
    stageMcpRoadmap,
    stageRoutedDiagnostics,
    toolDescriptionWithSyntax,
} from './diagnostics.js';
import { EXAMPLES, type ExampleFile, REFERENCE_MAN_PAGE } from './generated/resources.js';
import { MCP_VERSION } from './generated/version.js';
import {
    type McpOptionArguments,
    type McpPageArguments,
    type McpPageOptions,
    type McpResolvedOptions,
    type McpWindow,
    resolveMcpBackground,
    resolveMcpOptions,
    resolveMcpPageBreak,
    resolveMcpPageOptions,
    resolveMcpSplit,
    resolveMcpWindow,
} from './options.js';
import {
    type GuardedPath,
    guardPath,
    includePolicyFor,
    isWithin,
    NOWLINE_EXTENSIONS,
    realPathAllowingMissing,
} from './path-guard.js';
import { previewResultMeta } from './preview-actions.js';
import { previewHtml } from './preview-html.js';
import { registerPrompts } from './prompts.js';
import { REFERENCE_CHEATSHEET } from './reference-cheatsheet.js';
import { requestClientCapabilities } from './request-era.js';
import {
    CONVERSIONS_URI,
    conversionsContents,
    EXAMPLES_URI,
    examplesContents,
    REFERENCE_URI,
    referenceContents,
    TEXT_MIME_TYPE,
} from './resource-content.js';
import { SCHEMA_VOCABULARY } from './schema-vocab.js';
import {
    CapabilitiesOutputSchema,
    ConvertOutputSchema,
    CreateOutputSchema,
    DeleteOutputSchema,
    ExamplesOutputSchema,
    ExportOutputSchema,
    ListItemsOutputSchema,
    ListOutputSchema,
    ReadOutputSchema,
    ReferenceOutputSchema,
    RenderOutputSchema,
    SchemaOutputSchema,
    ShareOutputSchema,
    UpdateOutputSchema,
    ValidateOutputSchema,
} from './schemas.js';
import { checkShareUrlFlag, resolveShareOption } from './share-url.js';
import { skillCatalog } from './skills.js';
import { createWorkspaceRoots, type WorkspaceRoots } from './workspace-roots.js';

// ---- MCP Apps UI (in-chat live preview) -------------------------------------
//
// Official MCP Apps model (SEP-1865): a pre-declared ui:// resource serves
// static HTML; the render tool declares _meta.ui.resourceUri; per-call data
// flows through the ontoolresult handshake. When an MCP Apps host is active,
// render returns a lean nowline.preview JSON payload (no inline SVG/PNG) so
// results stay under the host's ~150K inline cap. Non-apps hosts still get
// the full SVG/PNG inline (graceful degradation).

/** SEP-1865 UI extension capability id; also probed under common short keys. */
const MCP_APPS_UI_CAPABILITY = 'io.modelcontextprotocol/ui';
/** Versioned URI doubles as a cache key — bump suffix on bundle changes. */
export const PREVIEW_UI_URI = 'ui://nowline/preview-v2';

function clientSupportsAppsUi(server: McpServer, ctx: ServerContext): boolean {
    // SEP-1724 negotiated extensions: canonical id under `extensions`. Read from
    // the request, not the connection: on 2026-07-28 each request declares its own.
    const caps = requestClientCapabilities(server, ctx) as
        | {
              experimental?: Record<string, unknown>;
              extensions?: Record<string, unknown>;
          }
        | undefined;
    if (!caps) return false;
    if (getUiCapability(caps as Parameters<typeof getUiCapability>[0])) return true;

    // Hosts also advertise under `experimental` or short `ui` / `apps` aliases.
    const buckets = [caps.extensions, caps.experimental].filter(
        (bucket): bucket is Record<string, unknown> => Boolean(bucket),
    );
    return buckets.some((bucket) =>
        Boolean(bucket[MCP_APPS_UI_CAPABILITY] || bucket.ui || bucket.apps),
    );
}

interface PreviewPayload {
    source: string;
    theme?: string;
    now?: string;
    width?: number;
    nonWorking?: 'hide' | 'show';
    locale?: string;
    /** The resolved start bound (argument, else the config file's `from:`), `YYYY-MM-DD`. */
    from?: string;
    /** The resolved cutoff (argument, else the config file's `until:`), `YYYY-MM-DD`. */
    until?: string;
}

/**
 * The preview payload's now-line. An explicit `now` passes through. With only a
 * `timezone`, the payload carries the date that zone resolved to: the preview
 * draws an omitted `now` at the viewer's own date and cannot read the zone.
 */
function previewNow(
    args: { now?: string; timezone?: string },
    today: Date | undefined,
): string | undefined {
    if (args.now !== undefined) return args.now;
    if (args.timezone !== undefined && today) return today.toISOString().slice(0, 10);
    return undefined;
}

function leanPreviewBlock(payload: PreviewPayload) {
    return {
        type: 'text' as const,
        text: JSON.stringify({
            kind: 'nowline.preview',
            source: payload.source,
            theme: payload.theme,
            now: payload.now,
            width: payload.width,
            nonWorking: payload.nonWorking,
            locale: payload.locale,
            from: payload.from,
            until: payload.until,
        }),
    };
}

// ---- Tool annotation presets (Anthropic Software Directory Policy § 5.E) ---

function readOnlyTool(title: string) {
    return {
        title,
        readOnlyHint: true as const,
        idempotentHint: true as const,
        openWorldHint: false as const,
    };
}

/** The one extension each export format is written with (`render_roadmap` and `export_roadmap`). */
const FORMAT_EXT: Record<string, string> = {
    svg: '.svg',
    pdf: '.pdf',
    xlsx: '.xlsx',
    pptx: '.pptx',
    png: '.png',
    html: '.html',
    mermaid: '.md',
    msproj: '.xml',
};

/** The MIME type each export format is delivered with (inline blocks and `export_roadmap_file`). */
const EXPORT_MIME: Record<string, string> = {
    svg: 'image/svg+xml',
    pdf: 'application/pdf',
    html: 'text/html',
    mermaid: 'text/markdown',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    msproj: 'application/xml',
    png: 'image/png',
};

function exportMimeType(format: string): string {
    return EXPORT_MIME[format] ?? 'application/octet-stream';
}

/** The formats whose bytes are text: they ride in an embedded resource's `text`, the rest in `blob`. */
const TEXT_EXPORT_FORMATS: ReadonlySet<string> = new Set(['svg', 'html', 'mermaid', 'msproj']);

function formatExtension(format: string): string {
    return FORMAT_EXT[format] ?? `.${format}`;
}

/**
 * Refuse an `output` whose extension is not the one the format is written
 * with, so a tool cannot overwrite a `README.md` with SVG or PNG bytes.
 */
function assertOutputMatchesFormat(output: string, format: string): void {
    const expected = formatExtension(format);
    if (!output.toLowerCase().endsWith(expected)) {
        throw new InputRequiredError(
            `Output ${output} must end in ${expected} for format ${format}; this tool does not write other files.`,
        );
    }
}

function mutatingTool(title: string, opts: { destructiveHint: boolean; idempotentHint?: boolean }) {
    return {
        title,
        destructiveHint: opts.destructiveHint,
        ...(opts.idempotentHint ? { idempotentHint: true as const } : {}),
        openWorldHint: false as const,
    };
}

// ---- Node HostEnv for export ------------------------------------------------

/**
 * The kernel's file access for a roadmap read from `target`. The include
 * policy already confines includes to `target.root`; `readSource` checks
 * again so no staging path (a kernel call that takes no policy) reads past
 * it. Assets resolve against the roadmap's directory and must stay in it,
 * symlinks resolved.
 */
/** The flat page arguments `export_roadmap` took before its `pdf` and `pptx` blocks. */
const FLAT_PAGE_ARGUMENTS: Readonly<Record<string, string>> = {
    pageSize: '`pdf.pageSize` or `pptx.pageSize`',
    orientation: '`pdf.orientation`',
    marginPt: '`pdf.margin` or `pptx.margin`',
};

function rejectFlatPageArguments(value: Record<string, unknown>, ctx: z.RefinementCtx): void {
    for (const [name, replacement] of Object.entries(FLAT_PAGE_ARGUMENTS)) {
        if (value[name] === undefined) continue;
        ctx.addIssue({
            code: 'custom',
            path: [name],
            message: `\`${name}\` is no longer an argument; use ${replacement}.`,
        });
    }
}

function createMcpHostEnv(target: GuardedPath, localFiles: boolean): HostEnv {
    const assetRoot = path.dirname(target.real);
    return createNodeHostEnv({
        async readSource(p: string): Promise<string> {
            if (!localFiles)
                throw new Error(`Include ${p} refused: this server reads no local files`);
            const real = await fs.realpath(p);
            if (!isWithin(target.root, real) || !real.endsWith('.nowline')) {
                throw new Error(`Include ${p} is outside the allowed root ${target.root}`);
            }
            return fs.readFile(real, 'utf-8');
        },
        async readAsset(ref: string): Promise<Uint8Array> {
            if (!localFiles)
                throw new Error(`Asset ${ref} refused: this server reads no local files`);
            return readAssetUnder(assetRoot, ref);
        },
    });
}

// ---- Helpers ----------------------------------------------------------------

function exampleShortName(fullName: string): string {
    return fullName.endsWith('.nowline') ? fullName.slice(0, -'.nowline'.length) : fullName;
}

function findExample(name: string): ExampleFile | undefined {
    const withExt = name.endsWith('.nowline') ? name : `${name}.nowline`;
    return EXAMPLES.find((e) => e.name === withExt || e.name === name);
}

/**
 * The roadmap a tool works on: inline `source`, or the `.nowline` file at
 * `path`. `filePath` is the path diagnostics report; `target` is where the
 * kernel reads includes and assets from. Inline source sits in the primary
 * root.
 */
async function sourceAndPath(
    args: { source?: string; path?: string },
    roots: WorkspaceRoots,
): Promise<{ source: string; filePath: string; target: GuardedPath }> {
    if (args.source !== undefined && args.path === undefined) {
        const root = await realPathAllowingMissing(roots.primary);
        const target = {
            abs: path.join(roots.primary, 'unnamed.nowline'),
            real: path.join(root, 'unnamed.nowline'),
            root,
            displayRoot: roots.primary,
        };
        return { source: args.source, filePath: target.abs, target };
    }
    if (args.path !== undefined) {
        const target = await guardPath(args.path, roots, NOWLINE_EXTENSIONS);
        const source = args.source ?? (await fs.readFile(target.real, 'utf-8'));
        return { source, filePath: target.abs, target };
    }
    throw new InputRequiredError('At least one of `source` or `path` is required.');
}

/** The root hosted mode reports paths under. Nothing is read from it. */
const HOSTED_ROOT = '/nowline';

const LOCAL_PATH_DESCRIPTION =
    'Real local filesystem path to the .nowline file (e.g. /Users/name/Desktop/foo.nowline). ' +
    'Never pass a virtual or sandbox path such as /mnt/user-data/… — ' +
    'those do not exist on the host filesystem. Pass `source` instead.';

// The workflow text both modes share, up to where file guidance would start.
const INSTRUCTIONS_COMMON =
    'Nowline manages roadmaps written in the .nowline plain-text DSL — NOT JSON or any other ' +
    'structured format. All `source` parameters expect `.nowline` DSL text (starts with `nowline v1`). ' +
    'Workflow: 1. call `get_reference` or `get_examples` to learn syntax → 2. write `.nowline` → ' +
    '3. call `render_roadmap` (validates + renders; or `validate_roadmap` alone) → 4. fix errors keyed on `NL.E####` ' +
    'and re-render → 5. review returned layout `insights` (what reflowed) → 6. when uncertain, ' +
    'call `render_roadmap` with `review:true` for a final visual check. JSON in `convert_roadmap` is AST conversion only. ' +
    'Presenting output: default to `render_roadmap` (in-chat preview / inline image) — the primary presentation. ' +
    "On MCP Apps hosts, point people at the preview's Download button: it lists PDF, PNG, SVG, PowerPoint, Excel, HTML, Mermaid, MS Project and the .nowline source, and the host shows its own save dialog (a host that can't save files opens the roadmap in the Nowline web app instead, where they can export). " +
    'On hosts with no preview, use `export_roadmap` to produce a file. ';

const LOCAL_INSTRUCTIONS =
    INSTRUCTIONS_COMMON +
    "Render every `.nowline` file you write or are pointed at, by `path` (by `source` when the path is outside the server's roots). " +
    'Export files: binary formats (pdf, xlsx, pptx, png) are auto-saved to the configured folder — omit `delivery` ' +
    'and omit `output` to let the server save the file; never use `delivery:"inline"` for pdf/xlsx/pptx on Claude ' +
    'Desktop (the host cannot display inline documents, so nothing appears). For svg/html/mermaid/msproj exports, ' +
    'present the returned text to the user as a downloadable artifact of the matching type ' +
    '(.svg / .html / .md / .xml) so they can save it. ' +
    'Use the `share_roadmap` tool only when the user explicitly wants a link they can open or share ' +
    '(opens the free Nowline web app, where they can also export). ' +
    'Show that link as the markdown link the tool returns, not as the bare URL.';

// Hosted mode (`--no-local-files`): the server has no filesystem to point at.
const HOSTED_INSTRUCTIONS =
    INSTRUCTIONS_COMMON +
    'Render every `.nowline` file you write or are given, by `source` (hosted mode has no `path`). ' +
    'Export files: every format comes back in the response (pdf, xlsx and pptx as embedded documents, png as an image). ' +
    'For svg/html/mermaid/msproj exports, present the returned text to the user as a downloadable artifact of the ' +
    'matching type (.svg / .html / .md / .xml) so they can save it. ' +
    'Use the `share_roadmap` tool only when the user explicitly wants a link they can open or share ' +
    '(opens the free Nowline web app, where they can also export). ' +
    'Show that link as the markdown link the tool returns, not as the bare URL.';

// ---- Server factory ---------------------------------------------------------

export interface McpServerOptions {
    /**
     * Working directory: all file paths resolve relative to this root. When omitted, the
     * server uses the client's MCP roots if it advertises them, else process.cwd().
     */
    allowedRoot?: string;
    /**
     * Ask the client for its roots when `allowedRoot` is unset. Defaults to true.
     * `startMcpServer` passes false for `--port`: a stateless HTTP server has no
     * connection to keep a roots answer on, so it resolves paths against cwd.
     */
    clientRoots?: boolean;
    /** Whether the allowed root was explicitly configured (vs. defaulting to cwd). Controls smart export delivery for binary formats. Defaults to false. */
    rootConfigured?: boolean;
    /** Server name shown in the MCP client. Defaults to 'nowline'. */
    name?: string;
    /** Server version. Defaults to the @nowline/mcp package version. */
    version?: string;
    /**
     * Serve the bundled `roadmap` skill through the MCP Skills extension. Defaults to true.
     * `false` leaves the extension off (`--no-skills`): the plugin passes it, so a plugin user
     * gets the plugin's copy of the skill once, not the same skill from two channels.
     */
    skills?: boolean;
    /**
     * Whether the server may touch the local filesystem. Defaults to true. `false` is the hosted
     * mode (`--no-local-files`): no file tools, no `path` or `output` arguments, no `delivery:"file"`,
     * every export comes back inline, includes and asset files are refused, the bundled skill is
     * not served, and the client is never asked for roots.
     */
    localFiles?: boolean;
    /**
     * Where share links open (`--share-url`): a URL template with one `{text}`, which becomes the
     * encoded roadmap, and an absolute https URL once it is replaced (default
     * `https://free.nowline.io/open#text={text}`). Both the `share_roadmap` link and the preview
     * strip's Nowline link use it. It ranks above the config file's `share-url` key (the startup
     * code fills it from `--share-url`, else `NOWLINE_SHARE_URL`); anything that isn't a share URL
     * template throws `InvalidShareUrlError`. A hosted deployment passes its own.
     */
    shareUrl?: string;
}

/**
 * The markdown link `share_roadmap` returns: `[Open "<title>" in Nowline](<url>)`. The title is one
 * line (a DSL string may span several) with `\`, `[`, `]`, `"`, backtick, `*`, `_`, `<` and `&`
 * backslash-escaped, so it stays plain link text; the URL has parentheses, angle brackets and whitespace
 * percent-encoded so it stays the link destination.
 */
export function shareMarkdownLink(title: string, url: string): string {
    const text = title
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/[\\[\]"`*_<&]/g, '\\$&');
    const href = url.replace(
        /[()<>\s]/g,
        (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`,
    );
    return `[Open "${text}" in Nowline](${href})`;
}

/** The id a roadmap's files are named with (`<id>.pdf`), `roadmap` when it declares none. */
function roadmapIdOf(doc: Awaited<ReturnType<typeof buildDocument>>): string {
    return (doc.parseResult.value as NowlineFile).roadmapDecl?.name ?? 'roadmap';
}

/** What an export reads: the roadmap and the options `export_roadmap` takes. */
interface ExportRequest extends McpOptionArguments, McpPageArguments {
    source?: string;
    path?: string;
    format: string;
    from?: string;
    until?: string;
    split?: readonly string[];
    pageBreak?: readonly string[];
    /** `none` leaves the canvas background out of svg, png and pptx. */
    background?: string;
    scale?: number;
    msprojStart?: string;
}

/** The export's bytes, or the tool result that refuses it. */
type ExportRun =
    | { ok: true; format: ExportFormat; bytes: Uint8Array; notices: string[]; roadmapId: string }
    | { ok: false; response: ReturnType<typeof handleToolError> };

/** The include policy the preview's Download exports under: no include is read or reported. */
const SKIP_INCLUDES: IncludePolicy = { kind: 'skipped' };

export function createMcpServer(opts: McpServerOptions = {}): McpServer {
    const localFiles = opts.localFiles ?? true;
    const flagShareUrl = opts.shareUrl === undefined ? undefined : checkShareUrlFlag(opts.shareUrl);
    const rootConfigured = localFiles && (opts.rootConfigured ?? false);
    const server = new McpServer(
        {
            name: opts.name ?? 'nowline',
            version: opts.version ?? MCP_VERSION,
            icons: [...NOWLINE_MCP_ICONS],
        },
        {
            instructions: localFiles ? LOCAL_INSTRUCTIONS : HOSTED_INSTRUCTIONS,
        },
    );

    // The bundled skill teaches the file tools and `delivery:"file"`, which hosted mode removes.
    if ((opts.skills ?? true) && localFiles) skillCatalog.attach(server);

    // Hosted mode reads no include at all: every `include` is NL.E0209.
    const includePolicy = (target: GuardedPath): IncludePolicy =>
        localFiles ? includePolicyFor(target) : { kind: 'disabled' };

    // The path-taking tools' input. Hosted mode drops the file arguments from the
    // shape and makes it strict, so a stray `path` or `output` is an input error
    // rather than silently ignored.
    const toolInput = <T extends z.ZodRawShape>(shape: T): z.ZodObject<T> =>
        localFiles ? z.object(shape) : (z.strictObject(shape) as unknown as z.ZodObject<T>);

    // `export_roadmap`'s page arguments moved into its `pdf` and `pptx` blocks
    // (specs/paged-export.md D8). Hosted mode's strict input already rejects
    // the old flat names; local mode ignores unknown keys, so it rejects these
    // by name, telling an agent that still sends one where it went. A loose
    // object keeps them for the check to see; the `meta` drops the
    // `additionalProperties: {}` that adds, so the listed schema stays as
    // `z.object` lists it (unknown keys were always allowed here).
    const exportInput = <T extends z.ZodRawShape>(shape: T): z.ZodObject<T> =>
        localFiles
            ? (z
                  .looseObject(shape)
                  .superRefine(rejectFlatPageArguments)
                  .meta({ additionalProperties: undefined }) as unknown as z.ZodObject<T>)
            : toolInput(shape);

    // `render_roadmap` and `export_roadmap` can replace a file at `output`, so they
    // are destructive with local files. Hosted mode has no `output` and writes
    // nothing: there the hint would only make hosts ask before every render.
    const exporterTool = (title: string) =>
        localFiles
            ? mutatingTool(title, { destructiveHint: true, idempotentHint: true })
            : readOnlyTool(title);

    /** Input fields that exist only when the server touches local files: `path`, `output`. */
    const localOnly = <T extends z.ZodRawShape>(shape: T): T => (localFiles ? shape : ({} as T));

    /** The optional `path` argument of a tool that takes a roadmap. */
    const pathField = (description: string) =>
        localOnly({ path: z.string().optional().describe(description) });

    // Hosted mode has no real root: a made-up one keeps the server's own
    // working directory out of the paths that diagnostics and the AST report.
    const workspaceRoots = createWorkspaceRoots(
        server,
        localFiles ? opts.allowedRoot : HOSTED_ROOT,
        {
            // The hosted mode has no filesystem to ask a client about.
            askClient: localFiles && (opts.clientRoots ?? true),
        },
    );

    // The config file under the primary root, read on each render and export
    // (specs/paged-export.md D8); the hosted mode has no files to read.
    const configFile = (roots: WorkspaceRoots): Promise<McpConfigFile> =>
        localFiles ? readMcpConfig(roots.primary) : Promise.resolve(NO_CONFIG_FILE);

    // ---- Resources ----------------------------------------------------------

    server.registerResource(
        'nowline-reference',
        REFERENCE_URI,
        {
            title: 'Roadmap Reference',
            description:
                'Full DSL reference (nowline.5 man page): syntax, directives, and examples.',
            mimeType: TEXT_MIME_TYPE,
        },
        async () => ({ contents: referenceContents() }),
    );

    server.registerResource(
        'nowline-examples',
        EXAMPLES_URI,
        {
            title: 'Roadmap Examples',
            description: 'Canonical example .nowline files from the official examples/ directory.',
            mimeType: TEXT_MIME_TYPE,
        },
        async () => ({ contents: examplesContents() }),
    );

    server.registerResource(
        'nowline-conversions',
        CONVERSIONS_URI,
        {
            title: 'Conversion Guide',
            description:
                'LLM-mediated conversion guide: how to translate Mermaid gantt, MS Project, Excel, Google Sheets timeline, and generic CSV into Nowline DSL.',
            mimeType: TEXT_MIME_TYPE,
        },
        async () => ({ contents: conversionsContents() }),
    );

    registerAppResource(
        server,
        'nowline-preview',
        PREVIEW_UI_URI,
        {
            title: 'Roadmap Preview',
            description:
                'Interactive in-chat roadmap preview (MCP Apps). Hydrates via ontoolresult.',
        },
        async () => ({
            contents: [
                {
                    uri: PREVIEW_UI_URI,
                    mimeType: RESOURCE_MIME_TYPE,
                    text: previewHtml(),
                },
            ],
        }),
    );

    // ---- Prompts ------------------------------------------------------------

    registerPrompts(server);

    const nonWorkingSchema = z
        .enum(NON_WORKING_DISPLAYS)
        .optional()
        .describe(
            "How a business calendar's non-working days appear: hide collapses them, " +
                "show draws them as shaded bands. Overrides the file's `default roadmap non-working:` key; " +
                'omit to let the key apply (then hide). The schedule exports (mermaid, msproj, xlsx) are the same either way.',
        );

    // A string, not an enum, so `Greyscale` and the `greyscale` alias reach
    // `resolveMcpOptions`, which rejects an unknown name with the theme list.
    const themeSchema = z
        .string()
        .optional()
        .describe(
            `Color theme: ${THEME_NAMES.join(', ')} ("greyscale" is accepted). Defaults to light.`,
        );

    // `pdf.margin` and `pptx.margin`: the CLI's `--margin`, or a number of points (the old `marginPt`).
    const pdfMarginSchema = z
        .union([z.string(), z.number()])
        .optional()
        .describe(
            'Page margin: 1 to 4 lengths in CSS order (top, right, bottom, left), comma-separated, as the CLI\'s --margin takes them ("0.5in", "1in,0.5in", "1in,0.5in,0.75in,0.5in"); units pt, in, mm, cm, px, and a bare number is points. Or a number of points for every side. Default 0.5in (36 pt).',
        );
    const pptxMarginSchema = z
        .union([z.string(), z.number()])
        .optional()
        .describe(
            'Slide margin: 1 to 4 lengths as for pdf.margin ("0.5in", "1in,0.5in"), a number of points, or a named margin: "blank" (default, 0.5in on every side), "title-and-content" or "title-only" (the body area of PowerPoint\'s default layouts, or Google Slides\' on a google slide).',
        );

    // `pdf.minTextSize` and `pptx.minTextSize`: the CLI's `--min-text-size`, as a number of points.
    const minTextSizeSchema = (format: 'pdf' | 'pptx') => {
        const [min, max] = CAPABILITIES.minTextSize.range;
        const unit = format === 'pdf' ? 'pages' : 'slides';
        return z
            .number()
            .min(min)
            .max(max)
            .optional()
            .describe(
                `Text-size floor, in points, from ${min} to ${max}: the size the smallest regular text (a 10 px label) may print at before the export splits onto more ${unit}. ` +
                    `Default ${CAPABILITIES.minTextSize[format].default} pt. A higher floor gives more ${unit} with larger text; a lower one, fewer with smaller text.` +
                    (format === 'pdf'
                        ? ' Applies only with `pdf.pages` "auto"; with one page it is an error (the config key `pdf.min-text-size` is simply unused then).'
                        : ''),
            );
    };

    const nowSchema = z
        .string()
        .regex(/^(\d{4}-\d{2}-\d{2}|-)$/, 'Expected YYYY-MM-DD or "-".')
        .optional()
        .describe(
            "Now-line date as YYYY-MM-DD. Omit to draw it at today's date in `timezone` " +
                "(the server's local zone when `timezone` is omitted too); " +
                'pass "-" to suppress the now-line (same as the CLI\'s `--now -`).',
        );

    const untilSchema = z
        .string()
        .regex(/^(\d{4}-\d{2}-\d{2}|-)$/, 'Expected YYYY-MM-DD or "-".')
        .optional()
        .describe(
            'Stop the drawing at this date as YYYY-MM-DD, inclusive: the whole roadmap is scheduled as usual, then the axis ends at the date, ' +
                'a bar that runs past it ends there, and anything that starts later is left out. Dates never change. ' +
                `Applies to ${WINDOW_FORMATS.join(', ')}; any other format is an error. ` +
                'Omit to use the config file\'s `until:` (if any); pass "-" to clear it. ' +
                "An error when it is before the roadmap's start.",
        );

    const fromSchema = z
        .string()
        .regex(/^(\d{4}-\d{2}-\d{2}|-)$/, 'Expected YYYY-MM-DD or "-".')
        .optional()
        .describe(
            'Start the drawing at this date as YYYY-MM-DD, inclusive: the whole roadmap is scheduled as usual, then the axis starts at the date, ' +
                'a bar that began earlier starts there with an open left end, and anything that finished earlier is left out. Dates never change. ' +
                'With `until` it draws a window, so a wide roadmap prints in pieces that agree on every date and row. ' +
                `Applies to ${WINDOW_FORMATS.join(', ')}; any other format is an error. ` +
                'Omit to use the config file\'s `from:` (if any); pass "-" to clear it. ' +
                "A date on or before the roadmap's start changes nothing; one after its end, or after `until`, is an error.",
        );

    const backgroundSchema = z
        .enum(BACKGROUNDS)
        .optional()
        .describe(
            'The canvas background: "theme" (the default) paints the theme\'s page color; "none" leaves it out, ' +
                'so an svg or png comes out transparent and a pptx slide writes no background of its own, and the deck it is imported into shows through. ' +
                `Everything else keeps its theme colors. Applies to ${BACKGROUND_FORMATS.join(', ')}; "none" with any other format is an error. ` +
                "Omit to use the config file's `background:` (if any), which is not read for the other formats.",
        );
    const splitSchema = z
        .array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD.'))
        .optional()
        .describe(
            'Cut a pdf or pptx export into pieces in one file: each date (YYYY-MM-DD) is the first day of a new piece, ascending with no repeats, ' +
                'so ["2027-05-01", "2027-09-01"] makes the pieces up to April 30, May 1 to August 31, and September 1 on. ' +
                'Each piece starts a new page or slide, at one shared scale, and `from` and `until` bound the whole set. ' +
                'Pieces agree on every date and row. Needs a fixed page size, not "content". ' +
                `Applies to ${SPLIT_FORMATS.join(' and ')}; any other format is an error. ` +
                "Omit to use the config file's `split:` (if any); pass [] to clear it. " +
                'An error for dates out of order, a `from` on or after the first date, an `until` before the last, or a date outside the roadmap.',
        );

    const pageBreakSchema = z
        .array(z.string().min(1))
        .optional()
        .describe(
            'Start a new page or slide at each of these swimlanes of a pdf or pptx export, by id: ["docs", "support"] puts each of those lanes at the top of a page. ' +
                'Everything else packs as usual. A lane inside an isolated include counts by its own id; the first lane on the roadmap is allowed and changes nothing. ' +
                'A pdf needs `pdf.pages: "auto"`, and a fixed page size, not "content". ' +
                `Applies to ${PAGE_BREAK_FORMATS.join(' and ')}; any other format is an error. ` +
                "Omit to use the config file's `page-break:` (if any); pass [] to clear it. " +
                'An id that names no swimlane is an error that lists the swimlane ids.',
        );

    const timezoneSchema = z
        .string()
        .optional()
        .describe(
            "Timezone that decides today's date when `now` is omitted (ignored when `now` is a date): " +
                '"local" (the default), "UTC", an ISO 8601 offset ("+05:30", "-07:00", "Z"), ' +
                'or an IANA name ("America/Los_Angeles"). The same forms as the CLI\'s `--timezone`.',
        );

    // ---- validate_roadmap ---------------------------------------------------

    server.registerTool(
        'validate_roadmap',
        {
            description: toolDescriptionWithSyntax(
                'Parse and validate a .nowline roadmap. Returns ok=true with optional layout insights when valid, or ok=false with structured diagnostics.',
            ),
            inputSchema: toolInput({
                source: z.string().optional().describe('Inline .nowline source text to validate.'),
                ...pathField('Absolute or relative path to a .nowline file to validate.'),
                now: nowSchema,
                timezone: timezoneSchema,
            }),
            outputSchema: ValidateOutputSchema,
            annotations: readOnlyTool('Validate Roadmap'),
        },
        async (args, ctx) => {
            const roots = await workspaceRoots(ctx);
            if (isInputRequiredResult(roots)) return roots;
            try {
                const { options } = resolveMcpOptions(args);
                const { source, filePath, target } = await sourceAndPath(args, roots);
                const doc = await buildDocument(source);
                const diagnostics = collectMcpDiagnostics(doc, filePath);
                // One stage: the routed (wave-rule) include diagnostics join
                // the validator's, with the file and line they point into
                // (specs/waves.md §6.1), and the insights come from the same
                // layout, logo included.
                let insights: McpInsight[] = [];
                if (diagnostics.every((d) => d.severity !== 'error')) {
                    const stage = await stageMcpRoadmap(
                        doc,
                        source,
                        {
                            sourcePath: target.abs,
                            today: options.today,
                            locale: 'en-US',
                            theme: 'light',
                        },
                        createMcpHostEnv(target, localFiles),
                        includePolicy(target),
                    );
                    diagnostics.push(...stageRoutedDiagnostics(stage));
                    if (stage.kind === 'staged') insights = layoutInsightsFromStage(stage);
                }
                const ok = diagnostics.every((d) => d.severity !== 'error');
                const structured = {
                    ok,
                    diagnostics,
                    ...(insights.length > 0 ? { insights } : {}),
                };
                return {
                    content: [
                        { type: 'text', text: JSON.stringify(structured, null, 2) },
                        ...(insights.length > 0
                            ? [{ type: 'text' as const, text: LAYOUT_INSIGHT_HINT }]
                            : []),
                    ],
                    structuredContent: structured,
                };
            } catch (err) {
                return handleToolError(err, args.path);
            }
        },
    );

    // The file tools exist only when the server may touch local files.
    if (localFiles) {
        // ---- read_roadmap -------------------------------------------------------

        server.registerTool(
            'read_roadmap',
            {
                description: 'Read a local .nowline file.',
                inputSchema: z.object({
                    path: z
                        .string()
                        .describe('Absolute or relative path to the .nowline file to read.'),
                }),
                outputSchema: ReadOutputSchema,
                annotations: readOnlyTool('Read Roadmap'),
            },
            async (args, ctx) => {
                const roots = await workspaceRoots(ctx);
                if (isInputRequiredResult(roots)) return roots;
                try {
                    const { abs, real } = await guardPath(args.path, roots, NOWLINE_EXTENSIONS);
                    const source = await fs.readFile(real, 'utf-8');
                    const structured = { path: abs, source };
                    return {
                        content: [{ type: 'text', text: JSON.stringify(structured, null, 2) }],
                        structuredContent: structured,
                    };
                } catch (err) {
                    return handleToolError(err, args.path);
                }
            },
        );

        // ---- create_roadmap -----------------------------------------------------

        server.registerTool(
            'create_roadmap',
            {
                description: toolDescriptionWithSyntax(
                    'Write a new .nowline file after validation. Overwrites if the path already exists.',
                ),
                inputSchema: z.object({
                    path: z
                        .string()
                        .describe('Absolute or relative path to write the .nowline file.'),
                    source: z.string().describe('The .nowline source text to write.'),
                }),
                outputSchema: CreateOutputSchema,
                // Overwrites silently → destructive; same source always produces same file → idempotent.
                annotations: mutatingTool('Create Roadmap', {
                    destructiveHint: true,
                    idempotentHint: true,
                }),
            },
            async (args, ctx) => {
                const roots = await workspaceRoots(ctx);
                if (isInputRequiredResult(roots)) return roots;
                try {
                    const { abs, real } = await guardPath(args.path, roots, NOWLINE_EXTENSIONS);
                    const blocked = await diagnosticsErrorBlock(args.source, abs);
                    if (!blocked.ok) return blocked.response;
                    await fs.mkdir(path.dirname(real), { recursive: true });
                    await fs.writeFile(real, args.source, 'utf-8');
                    const structured = { ok: true, path: abs };
                    return {
                        content: [{ type: 'text', text: JSON.stringify(structured, null, 2) }],
                        structuredContent: structured,
                    };
                } catch (err) {
                    return handleToolError(err, args.path);
                }
            },
        );

        // ---- update_roadmap -----------------------------------------------------

        server.registerTool(
            'update_roadmap',
            {
                description: toolDescriptionWithSyntax(
                    'Replace an existing .nowline file after validation.',
                ),
                inputSchema: z.object({
                    path: z
                        .string()
                        .describe('Absolute or relative path of the .nowline file to update.'),
                    source: z.string().describe('The new .nowline source text.'),
                }),
                outputSchema: UpdateOutputSchema,
                annotations: mutatingTool('Update Roadmap', {
                    destructiveHint: true,
                    idempotentHint: true,
                }),
            },
            async (args, ctx) => {
                const roots = await workspaceRoots(ctx);
                if (isInputRequiredResult(roots)) return roots;
                try {
                    const { abs, real } = await guardPath(args.path, roots, NOWLINE_EXTENSIONS);
                    const blocked = await diagnosticsErrorBlock(args.source, abs);
                    if (!blocked.ok) return blocked.response;
                    await fs.writeFile(real, args.source, 'utf-8');
                    const structured = { ok: true, path: abs };
                    return {
                        content: [{ type: 'text', text: JSON.stringify(structured, null, 2) }],
                        structuredContent: structured,
                    };
                } catch (err) {
                    return handleToolError(err, args.path);
                }
            },
        );

        // ---- delete_roadmap -----------------------------------------------------

        server.registerTool(
            'delete_roadmap',
            {
                description: 'Delete a local .nowline file.',
                inputSchema: z.object({
                    path: z
                        .string()
                        .describe('Absolute or relative path of the .nowline file to delete.'),
                }),
                outputSchema: DeleteOutputSchema,
                annotations: mutatingTool('Delete Roadmap', { destructiveHint: true }),
            },
            async (args, ctx) => {
                const roots = await workspaceRoots(ctx);
                if (isInputRequiredResult(roots)) return roots;
                try {
                    // The link itself is removed when `path` is a symlink; the guard
                    // still requires its target to be a `.nowline` file in a root.
                    const { abs } = await guardPath(args.path, roots, NOWLINE_EXTENSIONS);
                    await fs.unlink(abs);
                    const structured = { path: abs };
                    return {
                        content: [{ type: 'text', text: JSON.stringify(structured, null, 2) }],
                        structuredContent: structured,
                    };
                } catch (err) {
                    return handleToolError(err, args.path);
                }
            },
        );

        // ---- list_roadmaps ------------------------------------------------------

        server.registerTool(
            'list_roadmaps',
            {
                description: 'List .nowline files under a directory.',
                inputSchema: z.object({
                    directory: z
                        .string()
                        .optional()
                        .describe(
                            "Directory to scan. Defaults to the project root (--root, else the client's first MCP root, else cwd). Absolute or relative.",
                        ),
                    recursive: z
                        .boolean()
                        .optional()
                        .describe('Whether to scan subdirectories. Defaults to false.'),
                }),
                outputSchema: ListOutputSchema,
                annotations: readOnlyTool('List Roadmaps'),
            },
            async (args, ctx) => {
                const roots = await workspaceRoots(ctx);
                if (isInputRequiredResult(roots)) return roots;
                try {
                    const dir = args.directory
                        ? (await guardPath(args.directory, roots)).abs
                        : roots.primary;
                    const recursive = args.recursive ?? false;
                    const paths = await listNowlineFiles(dir, recursive);
                    const structured = { paths };
                    return {
                        content: [{ type: 'text', text: JSON.stringify(structured, null, 2) }],
                        structuredContent: structured,
                    };
                } catch (err) {
                    return handleToolError(err, args.directory);
                }
            },
        );
    }

    // ---- render_roadmap -----------------------------------------------------

    registerAppTool(
        server,
        'render_roadmap',
        {
            description: toolDescriptionWithSyntax(
                'Validate then render a .nowline roadmap to SVG or PNG (combined validate+render). ' +
                    'Returns structured diagnostics on error-severity input instead of a raw kernel error. ' +
                    "On MCP Apps hosts, the preview's Download button hands the file to the host (PDF, PNG, SVG, PowerPoint, Excel, HTML, Mermaid, MS Project or the .nowline source). `export_roadmap` produces the same export formats without the preview, and `share_roadmap` returns a link.",
            ),
            inputSchema: toolInput({
                source: z.string().optional().describe('Inline .nowline source text.'),
                ...pathField(LOCAL_PATH_DESCRIPTION),
                format: z
                    .enum(['svg', 'png'])
                    .optional()
                    .describe('Output format. Defaults to svg.'),
                theme: themeSchema,
                now: nowSchema,
                from: fromSchema,
                until: untilSchema,
                timezone: timezoneSchema,
                width: z
                    .number()
                    .optional()
                    .describe(
                        'Maximum canvas width in px, an integer of at least 320. Unset fits the content; a wider roadmap shrinks its timeline to fit.',
                    ),
                nonWorking: nonWorkingSchema,
                scale: z
                    .number()
                    .optional()
                    .describe('PNG pixel-density multiplier. Defaults to 2.'),
                ...localOnly({
                    output: z
                        .string()
                        .optional()
                        .describe(
                            'Real local filesystem path to write the output file (e.g. /Users/name/Desktop/roadmap.svg). ' +
                                'Never pass a virtual or sandbox path such as /mnt/user-data/… — ' +
                                'omit this parameter to receive output inline instead.',
                        ),
                }),
                review: z
                    .boolean()
                    .optional()
                    .describe(
                        'When true, also attach a downscaled PNG so a multimodal model can visually check layout (label overflow, lane crowding, off-range now-line). Off by default.',
                    ),
                preview: z
                    .boolean()
                    .optional()
                    .describe(
                        'When true, force the in-chat MCP Apps preview; when false, return inline output even on an MCP Apps host. ' +
                            'Omit to follow the host: on MCP Apps hosts the preview auto-renders via _meta.ui.',
                    ),
            }),
            outputSchema: RenderOutputSchema,
            annotations: exporterTool('Render Roadmap'),
            _meta: {
                ui: { resourceUri: PREVIEW_UI_URI },
                'openai/outputTemplate': PREVIEW_UI_URI,
            },
        },
        async (args, ctx) => {
            const roots = await workspaceRoots(ctx);
            if (isInputRequiredResult(roots)) return roots;
            // Only the filesystem touchpoints (reading the input, writing the
            // output) map to structured NL.MCP.* errors; a kernel render fault
            // bubbles unchanged so it is never mislabeled as a path/IO failure.
            let resolved: McpResolvedOptions;
            let window: McpWindow;
            let windowSources: WindowSources;
            let share: ShareOption;
            try {
                const file = await configFile(roots);
                resolved = resolveMcpOptions(args, undefined, file);
                ({ window, sources: windowSources } = resolveMcpWindow(
                    args.format ?? 'svg',
                    args,
                    file,
                ));
                share = resolveShareOption(flagShareUrl, file);
            } catch (err) {
                return handleToolError(err);
            }
            const { theme, options } = resolved;
            let source: string;
            let filePath: string;
            let target: GuardedPath;
            try {
                ({ source, filePath, target } = await sourceAndPath(args, roots));
            } catch (err) {
                return handleToolError(err, args.path);
            }

            const blocked = await diagnosticsErrorBlock(source, filePath);
            if (!blocked.ok) return blocked.response;

            const format: ExportFormat = args.format ?? 'svg';
            const today = options.today;
            const inputs: RenderInputs = {
                sourcePath: target.abs,
                today,
                locale: 'en-US',
                theme: options.theme,
                width: options.width,
                nonWorking: options.nonWorking,
                ...window,
                pngScale: args.scale ?? MCP_PNG_SCALE,
            };
            const host = createMcpHostEnv(target, localFiles);
            // Explicit true/false wins; undefined follows the host's capabilities.
            const appActive = args.preview ?? clientSupportsAppsUi(server, ctx);
            // Skip the full render when the bytes won't be used: apps host with
            // no write-to-disk path and no review attachment requested.
            const needsRender = !appActive || !!args.output || args.review === true;
            if (needsRender && (format === 'png' || args.review === true)) {
                const result = await resolveFonts({ headless: true });
                inputs.fonts = { sans: result.sans, mono: result.mono };
            }
            // One stage serves the render, the insights and the include check.
            let stage: Awaited<ReturnType<typeof stageMcpRoadmap>>;
            try {
                stage = await stageMcpRoadmap(
                    blocked.doc,
                    source,
                    inputs,
                    host,
                    includePolicy(target),
                );
            } catch (err) {
                const windowError = describeWindowError(err, windowSources);
                if (windowError) return handleToolError(new InputRequiredError(windowError));
                throw err;
            }
            if (stage.kind === 'invalid') {
                return diagnosticsErrorResponse(
                    filePath,
                    collectMcpDiagnostics(blocked.doc, filePath),
                );
            }
            // Wave-rule include errors are reported as diagnostics. An uncoded
            // include error throws from a render, as the kernel's does; the
            // preview path, which draws nothing here, keeps the preview it
            // returned before waves existed (specs/waves.md §6.1).
            const routed = stageRoutedDiagnostics(stage);
            if (routed.some((d) => d.severity === 'error')) {
                return includeDiagnosticsResponse(blocked.doc, filePath, routed);
            }
            if (stage.kind === 'include-error' && needsRender) acceptStagedRoadmap(stage, inputs);
            const staged = stage.kind === 'staged' ? stage : undefined;
            const insights = staged ? layoutInsightsFromStage(staged) : [];
            const bytes =
                needsRender && staged
                    ? await exportStaged(staged, format, inputs, host)
                    : new Uint8Array(0);

            const previewPayload: PreviewPayload = {
                source,
                theme,
                now: previewNow(args, options.today),
                width: options.width,
                nonWorking: options.nonWorking,
                locale: 'en-US',
                ...(window.from ? { from: window.from.toISOString().slice(0, 10) } : {}),
                ...(window.until ? { until: window.until.toISOString().slice(0, 10) } : {}),
            };

            const reviewBlocks =
                args.review === true
                    ? await buildReviewContentBlocks(
                          blocked.doc,
                          source,
                          format,
                          bytes,
                          inputs,
                          host,
                          includePolicy(target),
                          // The bare-PNG branch below is the only one that
                          // returns the artifact itself as an image block.
                          !appActive && !args.output && format === 'png',
                      )
                    : [];

            const insightHintBlocks =
                insights.length > 0 ? [{ type: 'text' as const, text: LAYOUT_INSIGHT_HINT }] : [];
            const insightsField = insights.length > 0 ? { insights } : {};
            // A cutoff before every item's start draws an empty chart: say so.
            const notice = staged ? cutsEverythingNotice(staged) : undefined;
            const noticesField = notice ? { notices: [notice] } : {};
            const noticeBlocks = notice ? [{ type: 'text' as const, text: notice }] : [];

            if (args.output) {
                try {
                    assertOutputMatchesFormat(args.output, format);
                    const out = await guardPath(args.output, roots, [formatExtension(format)]);
                    const outAbs = out.abs;
                    await fs.mkdir(path.dirname(out.real), { recursive: true });
                    await fs.writeFile(out.real, bytes);
                    const structured = {
                        format,
                        path: outAbs,
                        bytes: bytes.byteLength,
                        ...insightsField,
                        ...noticesField,
                    };
                    return {
                        content: [
                            ...(appActive ? [leanPreviewBlock(previewPayload)] : []),
                            { type: 'text' as const, text: JSON.stringify(structured, null, 2) },
                            ...noticeBlocks,
                            ...insightHintBlocks,
                            ...reviewBlocks,
                        ],
                        structuredContent: structured,
                        ...(appActive
                            ? {
                                  _meta: previewResultMeta(
                                      previewPayload.source,
                                      share,
                                      roadmapIdOf(blocked.doc),
                                  ),
                              }
                            : {}),
                    };
                } catch (err) {
                    return handleToolError(err, args.output);
                }
            }

            if (appActive) {
                const structured = {
                    format,
                    ...insightsField,
                    ...noticesField,
                };
                return {
                    content: [
                        leanPreviewBlock(previewPayload),
                        ...noticeBlocks,
                        ...insightHintBlocks,
                        ...reviewBlocks,
                    ],
                    structuredContent: structured,
                    _meta: previewResultMeta(
                        previewPayload.source,
                        share,
                        roadmapIdOf(blocked.doc),
                    ),
                };
            }

            if (format === 'png') {
                const structured = {
                    format,
                    bytes: bytes.byteLength,
                    ...insightsField,
                    ...noticesField,
                };
                return {
                    content: [
                        {
                            type: 'image',
                            data: Buffer.from(bytes).toString('base64'),
                            mimeType: 'image/png',
                        },
                        ...insightHintBlocks,
                        ...reviewBlocks,
                    ],
                    structuredContent: structured,
                };
            }
            const svgText = new TextDecoder('utf-8').decode(bytes);
            const structured = { format, ...insightsField, ...noticesField };
            return {
                content: [
                    { type: 'text', text: svgText, mimeType: 'image/svg+xml' },
                    ...noticeBlocks,
                    ...insightHintBlocks,
                    ...reviewBlocks,
                ],
                structuredContent: structured,
            };
        },
    );

    // ---- export_roadmap -----------------------------------------------------

    const EXPORT_FORMATS = [
        'svg',
        'pdf',
        'html',
        'mermaid',
        'xlsx',
        'pptx',
        'msproj',
        'png',
    ] as const;
    type NonRenderFormat = (typeof EXPORT_FORMATS)[number];

    /**
     * Export the roadmap in `args` to one format: the pipeline `export_roadmap`
     * and `export_roadmap_file` share, so the bytes are the same whichever
     * tool asked. `skipIncludes` draws the source's own content only, the way the browser
     * preview does (the preview's Download asks for it). A refusal (bad option, diagnostics, a path outside the roots)
     * comes back as the tool result to return.
     */
    const runExport = async (
        args: ExportRequest,
        roots: WorkspaceRoots,
        skipIncludes = false,
    ): Promise<ExportRun> => {
        // Only the filesystem touchpoints (reading the input, writing the
        // output) map to structured NL.MCP.* errors; a kernel export fault
        // bubbles unchanged so it is never mislabeled as a path/IO failure.
        let options: SurfaceOptions;
        let page: McpPageOptions;
        let window: McpWindow;
        let split: readonly Date[] | undefined;
        let pageBreak: readonly string[] | undefined;
        let windowSources: WindowSources;
        let background: 'none' | undefined;
        try {
            const file = await configFile(roots);
            ({ options } = resolveMcpOptions(args, undefined, file));
            page = resolveMcpPageOptions(args.format, args, file);
            const resolvedWindow = resolveMcpWindow(args.format, args, file);
            const resolvedSplit = resolveMcpSplit(args.format, args, page, file);
            const resolvedBreak = resolveMcpPageBreak(args.format, args, page, file);
            background = resolveMcpBackground(args.format, args, file);
            window = resolvedWindow.window;
            split = resolvedSplit.split;
            pageBreak = resolvedBreak.pageBreak;
            windowSources = {
                ...resolvedWindow.sources,
                ...resolvedSplit.sources,
                ...resolvedBreak.sources,
            };
        } catch (err) {
            return { ok: false, response: handleToolError(err) };
        }
        let source: string;
        let filePath: string;
        let target: GuardedPath;
        try {
            ({ source, filePath, target } = await sourceAndPath(args, roots));
        } catch (err) {
            return { ok: false, response: handleToolError(err, args.path) };
        }

        const blocked = await diagnosticsErrorBlock(source, filePath);
        if (!blocked.ok) return { ok: false, response: blocked.response };

        const format: ExportFormat = args.format as NonRenderFormat;
        const inputs: RenderInputs = {
            sourcePath: target.abs,
            today: options.today,
            locale: 'en-US',
            theme: options.theme,
            nonWorking: options.nonWorking,
            ...window,
            ...(background ? { background } : {}),
            pngScale: args.scale ?? MCP_PNG_SCALE,
            pageSize: page.pageSize,
            orientation: page.orientation,
            margin: page.margin,
            pages: page.pages,
            minTextSize: page.minTextSize,
            pageBreak,
            msprojStart: args.msprojStart,
            // Set on the inputs too, so a config-file split stages its pieces under it as well.
            ...(skipIncludes ? { includePolicy: SKIP_INCLUDES } : {}),
        };
        if (format === 'png' || format === 'pdf') {
            const result = await resolveFonts({ headless: true });
            inputs.fonts = { sans: result.sans, mono: result.mono };
        }
        const host = createMcpHostEnv(target, localFiles);
        let bytes: Uint8Array;
        const notices: string[] = [];
        try {
            const stage = await stageMcpRoadmap(
                blocked.doc,
                source,
                inputs,
                host,
                skipIncludes ? SKIP_INCLUDES : includePolicy(target),
            );
            // Accepted first even for a split: the kernel stages each piece under
            // `inputs.includePolicy` only (set for a skip, not for the root policy), so this
            // stage is what enforces the root policy (a refused include throws here).
            const staged = acceptStagedRoadmap(stage, inputs);
            if (split) {
                bytes = await exportDocument(
                    source,
                    format,
                    { ...inputs, split, onNotice: (message) => notices.push(message) },
                    host,
                );
            } else {
                const notice = cutsEverythingNotice(staged);
                if (notice) notices.push(notice);
                bytes = await exportStaged(staged, format, inputs, host);
            }
        } catch (err) {
            const windowError = describeWindowError(err, windowSources);
            if (windowError) {
                return {
                    ok: false,
                    response: handleToolError(new InputRequiredError(windowError)),
                };
            }
            if (!(err instanceof IncludeResolveError)) throw err;
            return {
                ok: false,
                response: includeDiagnosticsResponse(
                    blocked.doc,
                    filePath,
                    routedResolveDiagnosticsToMcp(err.diagnostics),
                ),
            };
        }

        return { ok: true, format, bytes, notices, roadmapId: roadmapIdOf(blocked.doc) };
    };

    server.registerTool(
        'export_roadmap',
        {
            description:
                'Export a .nowline roadmap to any of the eight canonical formats. Byte-identical to `nowline -f <format>` for the same source and inputs. ' +
                (localFiles
                    ? 'When an output folder is configured, pdf, xlsx, pptx and png are saved there by default and the path is returned; ' +
                      'otherwise they come back in the response. Claude Desktop does not display a pdf, xlsx or pptx returned in the response. ' +
                      'By default svg, html, mermaid and msproj are returned as text.'
                    : 'Every format is returned in the response: pdf, xlsx and pptx as embedded documents, png as an image, ' +
                      'and svg, html, mermaid and msproj as text.'),
            inputSchema: exportInput({
                source: z.string().optional().describe('Inline .nowline source text.'),
                ...pathField(LOCAL_PATH_DESCRIPTION),
                format: z
                    .enum(EXPORT_FORMATS)
                    .describe(
                        'Export format: svg, pdf, html, mermaid, xlsx, pptx, msproj, or png.',
                    ),
                ...localOnly({
                    output: z
                        .string()
                        .optional()
                        .describe(
                            'Optional path to write the output file. Omit for binary formats (pdf, xlsx, pptx, png) — ' +
                                'the server auto-saves to the configured folder as <roadmap-id>.<ext>. ' +
                                'To choose a filename, pass a bare filename (e.g. "roadmap.pdf") — it is saved into the configured folder. ' +
                                'Never pass a virtual or sandbox path such as /home/claude/…, /mnt/user-data/…, or any path ' +
                                'outside the configured output folder — those do not exist on the host filesystem.',
                        ),
                }),
                now: nowSchema,
                from: fromSchema,
                until: untilSchema,
                split: splitSchema,
                pageBreak: pageBreakSchema,
                timezone: timezoneSchema,
                theme: themeSchema,
                nonWorking: nonWorkingSchema,
                background: backgroundSchema,
                scale: z
                    .number()
                    .optional()
                    .describe('PNG pixel-density multiplier. Defaults to 2.'),
                pdf: z
                    .strictObject({
                        pageSize: z
                            .string()
                            .optional()
                            .describe(
                                'PDF page size. Default letter. A preset (letter, legal, tabloid, ledger, a1-a5, b3-b5), "content" (the page fits the roadmap), or <W>x<H> with a unit pt, in, mm, cm or px (e.g. 8.5x11in, 210mmx297mm). A ratio or a PowerPoint name is an error.',
                            ),
                        orientation: z
                            .enum(['portrait', 'landscape', 'auto'])
                            .optional()
                            .describe('PDF page orientation. Default auto.'),
                        margin: pdfMarginSchema,
                        pages: z
                            .union([z.literal(1), z.literal('auto')])
                            .optional()
                            .describe(
                                'How many pages. 1 (default) fits the roadmap on one page; "auto" splits a tall roadmap between swimlanes when its text would print below the floor (`pdf.minTextSize`, default 6 pt), repeating the date axis on every page. pptx needs no such option: it always splits when a slide would print text below its floor (`pptx.minTextSize`, default 8 pt).',
                            ),
                        minTextSize: minTextSizeSchema('pdf'),
                    })
                    .optional()
                    .describe(
                        "PDF page options, the config file's `pdf:` block. Read only when `format` is pdf; ignored for every other format.",
                    ),
                pptx: z
                    .strictObject({
                        pageSize: z
                            .string()
                            .optional()
                            .describe(
                                'PowerPoint slide size. Default "widescreen" (16:9, 13.333x7.5in). Also "16:9", "standard" or "4:3" (10x7.5in), "16:10" (12x7.5in), "google" (10x5.625in), any ratio "W:H" or decimal ratio ("1.43") at 7.5in tall, <W>x<H> with a unit (e.g. 10x7.5in), or "content" (the slide fits the roadmap). A slide must be 1 to 56 in each way; a PDF preset such as "letter" is an error.',
                            ),
                        margin: pptxMarginSchema,
                        minTextSize: minTextSizeSchema('pptx'),
                    })
                    .optional()
                    .describe(
                        "PowerPoint slide options, the config file's `pptx:` block. Read only when `format` is pptx; ignored for every other format. A slide has no orientation: its shape comes from `pageSize`.",
                    ),
                msprojStart: z
                    .string()
                    .optional()
                    .describe('MS Project start date override (YYYY-MM-DD).'),
                delivery: localFiles
                    ? z
                          .enum(['file', 'inline', 'both'])
                          .optional()
                          .describe(
                              '"file" — write to disk and return the path (no inline bytes). ' +
                                  '"inline" — return bytes in the response (embedded resource for pdf/xlsx/pptx, image for png, text for other formats). ' +
                                  '"both" — write to disk and also attach inline bytes. ' +
                                  'Default is smart per format: pdf/xlsx/pptx/png write to disk when a root folder is configured, else return inline; text formats (svg/html/mermaid/msproj) always return inline. ' +
                                  'IMPORTANT — for pdf/xlsx/pptx/png on Claude Desktop, prefer omitting `delivery` entirely (smart default saves the file). ' +
                                  'Do NOT use delivery:"inline" for pdf/xlsx/pptx — Claude Desktop silently drops inline documents, so nothing appears to the user.',
                          )
                    : z
                          .enum(['inline'])
                          .optional()
                          .describe(
                              '"inline" — return bytes in the response (embedded resource for pdf/xlsx/pptx, image for png, text for other formats). ' +
                                  'This is the only delivery here and the default.',
                          ),
            }),
            outputSchema: ExportOutputSchema,
            annotations: exporterTool('Export Roadmap'),
        },
        async (args, ctx) => {
            const roots = await workspaceRoots(ctx);
            if (isInputRequiredResult(roots)) return roots;
            const run = await runExport(args, roots);
            if (!run.ok) return run.response;
            const { format, bytes, notices, roadmapId } = run;

            const isBinary = !TEXT_EXPORT_FORMATS.has(format);

            // Default filename: <roadmap-id>.<ext>, used when no output path is given.
            const ext = formatExtension(format);
            const defaultFilename = `${roadmapId}${ext}`;

            // Resolve delivery mode.
            const hasExplicitOutput = !!args.output;
            // Hosted mode narrows the schema to "inline"; the branches below stay shared.
            const delivery = args.delivery as 'file' | 'inline' | 'both' | undefined;
            let doWrite: boolean;
            let doInline: boolean;

            if (hasExplicitOutput) {
                doWrite = true;
                doInline = delivery === 'both';
            } else if (delivery === 'file') {
                doWrite = true;
                doInline = false;
            } else if (delivery === 'inline') {
                doWrite = false;
                doInline = true;
            } else if (delivery === 'both') {
                doWrite = true;
                doInline = true;
            } else {
                // Smart default: binary formats (pdf/xlsx/pptx/png) write to the configured root
                // (return a reference, not bytes — the idiomatic MCP pattern). Text formats
                // (svg/html/mermaid/msproj) always return inline so Claude can surface them
                // as downloadable artifacts.
                if (
                    format === 'pdf' ||
                    format === 'xlsx' ||
                    format === 'pptx' ||
                    format === 'png'
                ) {
                    doWrite = rootConfigured;
                    doInline = !rootConfigured;
                } else {
                    // svg/html/mermaid/msproj: always inline text.
                    doWrite = false;
                    doInline = true;
                }
            }

            // Write to disk if needed.
            const outTarget = args.output ?? path.join(roots.primary, defaultFilename);
            let writtenPath: string | undefined;
            if (doWrite) {
                try {
                    assertOutputMatchesFormat(outTarget, format);
                    const out = await guardPath(outTarget, roots, [formatExtension(format)]);
                    await fs.mkdir(path.dirname(out.real), { recursive: true });
                    await fs.writeFile(out.real, bytes);
                    writtenPath = out.abs;
                } catch (err) {
                    return handleToolError(err, args.output ?? outTarget);
                }
            }

            // Build response content.
            const contentBlocks: ContentBlock[] = [];
            if (writtenPath !== undefined) {
                contentBlocks.push({
                    type: 'text',
                    text: `Saved to \`${writtenPath}\` (${bytes.byteLength} bytes).`,
                });
            }
            if (doInline) {
                if (isBinary) {
                    contentBlocks.push(
                        ...buildExportInlineContentBlocks(
                            format,
                            bytes,
                            !doWrite,
                            rootConfigured,
                            localFiles,
                        ),
                    );
                } else {
                    const text = new TextDecoder('utf-8').decode(bytes);
                    contentBlocks.push({ type: 'text', text, mimeType: exportMimeType(format) });
                }
            }

            // A cutoff before every item's start draws an empty chart: say so.
            for (const notice of notices) contentBlocks.push({ type: 'text', text: notice });

            const structured: Record<string, unknown> = { format };
            if (notices.length > 0) structured.notices = notices;
            if (writtenPath !== undefined) {
                structured.path = writtenPath;
                structured.bytes = bytes.byteLength;
            } else if (doInline && isBinary) {
                structured.bytes = bytes.byteLength;
            }

            return {
                content: contentBlocks,
                structuredContent: structured,
            };
        },
    );

    // ---- export_roadmap_file -------------------------------------------------

    // The preview's Download calls this and hands the result to the host with
    // `ui/download-file` (specs/mcp.md § Download from the preview). Hidden from
    // the model (`visibility: ["app"]`): an app call returns to the view, so the
    // file's bytes never enter the model's context. Same inputs as the Free
    // app's export: the source and a format, so it takes no path and writes no
    // file, and the bytes are `export_roadmap`'s for the same source and options (one shared
    // pipeline, `runExport`).
    registerAppTool(
        server,
        'export_roadmap_file',
        {
            description:
                'Export a .nowline roadmap to a format and return it as one embedded file, for the in-chat preview ' +
                "to hand to the host's save dialog. Used by the preview's Download button and visible only to the preview. " +
                '`export_roadmap` is the equivalent in a conversation.',
            // `{source, format}` alone is valid. The rest is the view the preview shows
            // (theme, now-line, non-working days, window), with `export_roadmap`'s own
            // names, values and checks, so a download matches the screen. No `path`:
            // the hosted server reads no files.
            inputSchema: z.strictObject({
                source: z.string().describe('Inline .nowline source text.'),
                format: z
                    .enum(EXPORT_FORMATS)
                    .describe(
                        'Export format: svg, pdf, html, mermaid, xlsx, pptx, msproj, or png.',
                    ),
                now: nowSchema,
                from: fromSchema,
                until: untilSchema,
                theme: themeSchema,
                nonWorking: nonWorkingSchema,
            }),
            outputSchema: ExportOutputSchema,
            annotations: readOnlyTool('Export Roadmap File'),
            _meta: { ui: { visibility: ['app'] } },
        },
        async (args, ctx) => {
            const roots = await workspaceRoots(ctx);
            if (isInputRequiredResult(roots)) return roots;
            // The preview draws the source's own content and skips every include (the view has
            // no file to resolve them against), so the file it hands out does too.
            const run = await runExport(args, roots, true);
            if (!run.ok) return run.response;
            const { format, bytes, notices, roadmapId } = run;
            const fileName = `${roadmapId}${formatExtension(format)}`;
            const mimeType = exportMimeType(format);
            const uri = `file:///${fileName}`;
            const resource = TEXT_EXPORT_FORMATS.has(format)
                ? { uri, mimeType, text: new TextDecoder('utf-8').decode(bytes) }
                : { uri, mimeType, blob: Buffer.from(bytes).toString('base64') };
            return {
                content: [{ type: 'resource' as const, resource }],
                structuredContent: {
                    format,
                    bytes: bytes.byteLength,
                    ...(notices.length > 0 ? { notices } : {}),
                },
            };
        },
    );

    // ---- share_roadmap ------------------------------------------------------

    server.registerTool(
        'share_roadmap',
        {
            description:
                'Generate a shareable link for a roadmap. The roadmap source is encoded into the URL fragment ' +
                '(client-side; no upload, no account, no network call) and opens in the free Nowline web app ' +
                '(the configured share URL, free.nowline.io by default), where anyone with the link can view it and export to PDF/PNG/SVG. ' +
                'Suits a request for a link to open or send; `render_roadmap` shows a roadmap in chat. ' +
                'Returns the link as markdown, `[Open "<title>" in Nowline](<url>)`, and as a plain URL in `shareUrl`.',
            inputSchema: toolInput({
                source: z.string().optional().describe('Inline .nowline source text.'),
                ...pathField(LOCAL_PATH_DESCRIPTION),
            }),
            outputSchema: ShareOutputSchema,
            annotations: readOnlyTool('Share Roadmap'),
        },
        async (args, ctx) => {
            const roots = await workspaceRoots(ctx);
            if (isInputRequiredResult(roots)) return roots;
            let source: string;
            let filePath: string;
            try {
                ({ source, filePath } = await sourceAndPath(args, roots));
            } catch (err) {
                return handleToolError(err, args.path);
            }
            // The config file matters here only for `share-url`: a problem with anything else in
            // it is not this tool's to report (it never read the file before), so it falls back
            // to the default. A bad `share-url` is still the tool's input error.
            let share: ShareOption;
            try {
                let file = NO_CONFIG_FILE;
                if (flagShareUrl === undefined) {
                    file = await configFile(roots).catch((err: unknown) => {
                        if (err instanceof InputRequiredError) return NO_CONFIG_FILE;
                        throw err;
                    });
                }
                share = resolveShareOption(flagShareUrl, file);
            } catch (err) {
                return handleToolError(err);
            }

            const blocked = await diagnosticsErrorBlock(source, filePath);
            if (!blocked.ok) return blocked.response;

            // buildShareLink returns null only for share:false/'none'; this tool
            // always passes a template, so the result is always a link.
            const shareUrl = buildShareLink({ source, share }) as string;
            const title = (blocked.doc.parseResult.value as NowlineFile).roadmapDecl?.title;
            const markdown = shareMarkdownLink(title?.trim() || 'roadmap', shareUrl);

            const structured = { shareUrl, markdown };
            return {
                content: [{ type: 'text', text: markdown }],
                structuredContent: structured,
            };
        },
    );

    // ---- convert_roadmap ----------------------------------------------------

    server.registerTool(
        'convert_roadmap',
        {
            description:
                'Convert between .nowline source text and its JSON AST representation. `to:json` serializes a .nowline file to the JSON AST; `to:nowline` pretty-prints a JSON AST back to canonical .nowline source.',
            inputSchema: toolInput({
                source: z.string().optional().describe('Inline source text to convert.'),
                ...pathField(
                    'Real local filesystem path to the source file. ' +
                        'Never pass a virtual or sandbox path such as /mnt/user-data/… — ' +
                        'pass `source` instead.',
                ),
                to: z
                    .enum(['json', 'nowline'])
                    .describe(
                        '"json" — serialize .nowline text to JSON AST. "nowline" — pretty-print a JSON AST back to .nowline source.',
                    ),
            }),
            outputSchema: ConvertOutputSchema,
            annotations: readOnlyTool('Convert Roadmap'),
        },
        async (args, ctx) => {
            try {
                if (args.to === 'json') {
                    const roots = await workspaceRoots(ctx);
                    if (isInputRequiredResult(roots)) return roots;
                    const { source, target } = await sourceAndPath(args, roots);
                    const host = createMcpHostEnv(target, localFiles);
                    // The JSON AST does not depend on today's date, so convert
                    // takes no `now`; the kernel still wants a concrete one.
                    const { options } = resolveMcpOptions({});
                    const jsonInputs: RenderInputs = {
                        sourcePath: target.abs,
                        today: options.today,
                        locale: 'en-US',
                        theme: 'light',
                    };
                    const doc = await buildDocument(source);
                    let jsonBytes: Uint8Array;
                    try {
                        const staged = acceptStagedRoadmap(
                            await stageMcpRoadmap(
                                doc,
                                source,
                                jsonInputs,
                                host,
                                includePolicy(target),
                            ),
                            jsonInputs,
                        );
                        jsonBytes = await exportStaged(staged, 'json', jsonInputs, host);
                    } catch (err) {
                        // A refused include (NL.E0208 and the other include
                        // errors) is reported as diagnostics, as export does.
                        if (!(err instanceof IncludeResolveError)) throw err;
                        return includeDiagnosticsResponse(
                            doc,
                            target.abs,
                            routedResolveDiagnosticsToMcp(err.diagnostics),
                        );
                    }
                    const result = new TextDecoder('utf-8').decode(jsonBytes);
                    const structured = { to: 'json' as const, result };
                    return {
                        content: [{ type: 'text', text: result }],
                        structuredContent: structured,
                    };
                }

                // to: 'nowline' — input is a JSON AST string. Inline `source`
                // reads no file, so only a `path` asks the client for roots.
                let jsonSource = args.source ?? null;
                if (jsonSource === null && args.path) {
                    const roots = await workspaceRoots(ctx);
                    if (isInputRequiredResult(roots)) return roots;
                    jsonSource = await fs.readFile(
                        (await guardPath(args.path, roots, ['.json'])).real,
                        'utf-8',
                    );
                }
                if (!jsonSource) {
                    throw new InputRequiredError('At least one of `source` or `path` is required.');
                }
                const { ast } = parseNowlineJson(jsonSource, args.path ?? 'input.json');
                const result = printNowlineFile(ast);
                const structured = { to: 'nowline' as const, result };
                return {
                    content: [{ type: 'text', text: result }],
                    structuredContent: structured,
                };
            } catch (err) {
                return handleToolError(err, args.path);
            }
        },
    );

    // ---- get_capabilities ---------------------------------------------------

    server.registerTool(
        'get_capabilities',
        {
            description:
                'Return all supported themes, icons, locales, export formats, the formats `from` and `until` apply to, the formats `split` applies to, the formats `pageBreak` applies to, the `background` values and the formats `none` applies to, template names, page sizes (pdf and pptx), margins (pptx named margins), pdf page counts and the text-size floor (defaults and range) in a single response.',
            inputSchema: z.object({}),
            outputSchema: CapabilitiesOutputSchema,
            annotations: readOnlyTool('View Roadmap Capabilities'),
        },
        async () => {
            const structured = {
                themes: [...CAPABILITIES.themes],
                icons: [...CAPABILITIES.icons],
                locales: [...CAPABILITIES.locales],
                formats: [...CAPABILITIES.formats],
                untilFormats: [...CAPABILITIES.untilFormats],
                fromFormats: [...CAPABILITIES.fromFormats],
                splitFormats: [...CAPABILITIES.splitFormats],
                pageBreakFormats: [...CAPABILITIES.pageBreakFormats],
                backgrounds: [...CAPABILITIES.backgrounds],
                backgroundFormats: [...CAPABILITIES.backgroundFormats],
                templates: [...CAPABILITIES.templates],
                pageSizes: {
                    pdf: [...CAPABILITIES.pageSizes.pdf],
                    pptx: [...CAPABILITIES.pageSizes.pptx],
                },
                margins: {
                    pdf: [...CAPABILITIES.margins.pdf],
                    pptx: [...CAPABILITIES.margins.pptx],
                },
                pages: { pdf: [...CAPABILITIES.pages.pdf] },
                minTextSize: {
                    pdf: { ...CAPABILITIES.minTextSize.pdf },
                    pptx: { ...CAPABILITIES.minTextSize.pptx },
                    range: [...CAPABILITIES.minTextSize.range],
                },
            };
            return {
                content: [{ type: 'text', text: JSON.stringify(structured, null, 2) }],
                structuredContent: structured,
            };
        },
    );

    // ---- list_themes --------------------------------------------------------

    server.registerTool(
        'list_themes',
        {
            description: `List supported color themes: ${THEME_NAMES.join(', ')}.`,
            inputSchema: z.object({}),
            outputSchema: ListItemsOutputSchema,
            annotations: readOnlyTool('List Themes'),
        },
        async () => {
            const structured = { items: [...CAPABILITIES.themes] };
            return {
                content: [{ type: 'text', text: JSON.stringify(structured, null, 2) }],
                structuredContent: structured,
            };
        },
    );

    // ---- list_icons ---------------------------------------------------------

    server.registerTool(
        'list_icons',
        {
            description:
                'List built-in capacity-icon names usable in the `capacity-icon:` style property.',
            inputSchema: z.object({}),
            outputSchema: ListItemsOutputSchema,
            annotations: readOnlyTool('List Icons'),
        },
        async () => {
            const structured = { items: [...CAPABILITIES.icons] };
            return {
                content: [{ type: 'text', text: JSON.stringify(structured, null, 2) }],
                structuredContent: structured,
            };
        },
    );

    // ---- list_locales -------------------------------------------------------

    server.registerTool(
        'list_locales',
        {
            description: 'List supported BCP-47 locale tags.',
            inputSchema: z.object({}),
            outputSchema: ListItemsOutputSchema,
            annotations: readOnlyTool('List Locales'),
        },
        async () => {
            const structured = { items: [...CAPABILITIES.locales] };
            return {
                content: [{ type: 'text', text: JSON.stringify(structured, null, 2) }],
                structuredContent: structured,
            };
        },
    );

    // ---- list_formats -------------------------------------------------------

    server.registerTool(
        'list_formats',
        {
            description:
                'List all supported export formats (svg, png, pdf, html, mermaid, xlsx, pptx, msproj, json).',
            inputSchema: z.object({}),
            outputSchema: ListItemsOutputSchema,
            annotations: readOnlyTool('List Export Formats'),
        },
        async () => {
            const structured = { items: [...CAPABILITIES.formats] };
            return {
                content: [{ type: 'text', text: JSON.stringify(structured, null, 2) }],
                structuredContent: structured,
            };
        },
    );

    // ---- list_templates -----------------------------------------------------

    server.registerTool(
        'list_templates',
        {
            description: 'List built-in template names usable with `nowline --init --template`.',
            inputSchema: z.object({}),
            outputSchema: ListItemsOutputSchema,
            annotations: readOnlyTool('List Templates'),
        },
        async () => {
            const structured = { items: [...CAPABILITIES.templates] };
            return {
                content: [{ type: 'text', text: JSON.stringify(structured, null, 2) }],
                structuredContent: structured,
            };
        },
    );

    // ---- get_reference / get_examples / get_schema (discovery tools) --------

    server.registerTool(
        'get_reference',
        {
            description:
                'Return the Nowline DSL reference (condensed cheatsheet or full man page). Callable alternative to the nowline://reference resource.',
            inputSchema: z.object({
                format: z
                    .enum(['condensed', 'full'])
                    .optional()
                    .describe('Reference format. Defaults to condensed.'),
            }),
            outputSchema: ReferenceOutputSchema,
            annotations: readOnlyTool('View Roadmap Reference'),
        },
        async (args) => {
            const format = args.format ?? 'condensed';
            const text = format === 'full' ? REFERENCE_MAN_PAGE : REFERENCE_CHEATSHEET;
            const structured = { format, text };
            return {
                content: [{ type: 'text', text }],
                structuredContent: structured,
            };
        },
    );

    server.registerTool(
        'get_examples',
        {
            description:
                'Return canonical .nowline example sources. Callable alternative to the nowline://examples resource.',
            inputSchema: z.object({
                name: z
                    .string()
                    .optional()
                    .describe('Example name. Omit for the catalog plus minimal inline.'),
            }),
            outputSchema: ExamplesOutputSchema,
            annotations: readOnlyTool('View Roadmap Examples'),
        },
        async (args) => {
            const exampleNames = EXAMPLES.map((e) => exampleShortName(e.name));
            if (args.name) {
                const ex = findExample(args.name);
                if (!ex) {
                    return {
                        content: [
                            {
                                type: 'text',
                                text: JSON.stringify({
                                    error: `Unknown example "${args.name}".`,
                                    names: exampleNames,
                                }),
                            },
                        ],
                        isError: true,
                    };
                }
                const structured = { name: exampleShortName(ex.name), source: ex.content };
                return {
                    content: [{ type: 'text', text: ex.content }],
                    structuredContent: structured,
                };
            }
            const minimal = findExample('minimal') ?? EXAMPLES[0];
            const structured = {
                names: exampleNames,
                name: exampleShortName(minimal.name),
                source: minimal.content,
            };
            return {
                content: [
                    {
                        type: 'text',
                        text: `# Examples\n\n${exampleNames.map((n) => `- ${n}`).join('\n')}\n\n## ${structured.name}\n\n${minimal.content}`,
                    },
                ],
                structuredContent: structured,
            };
        },
    );

    server.registerTool(
        'get_schema',
        {
            description:
                'Return the structured Nowline DSL key vocabulary (directive keys, entity types, item properties, break properties, config keywords, calendar declaration keys).',
            inputSchema: z.object({}),
            outputSchema: SchemaOutputSchema,
            annotations: readOnlyTool('View Roadmap Schema'),
        },
        async () => {
            const structured = {
                directiveKeys: [...SCHEMA_VOCABULARY.directiveKeys],
                entityTypes: [...SCHEMA_VOCABULARY.entityTypes],
                itemPropertyKeys: [...SCHEMA_VOCABULARY.itemPropertyKeys],
                breakPropertyKeys: [...SCHEMA_VOCABULARY.breakPropertyKeys],
                configKeywords: [...SCHEMA_VOCABULARY.configKeywords],
                calendarDeclarationKeys: [...SCHEMA_VOCABULARY.calendarDeclarationKeys],
            };
            return {
                content: [{ type: 'text', text: JSON.stringify(structured, null, 2) }],
                structuredContent: structured,
            };
        },
    );

    return server;
}

// ---- Helpers ----------------------------------------------------------------

type ContentBlock =
    | { type: 'text'; text: string; mimeType?: string }
    | { type: 'image'; data: string; mimeType: string }
    | {
          type: 'resource';
          resource: { uri: string; mimeType: string; blob: string };
      };

const EXPORT_BINARY_SHARE_HINT_NO_ROOT =
    'No file was written. To save a file, pass `output: "/path/to/roadmap.pdf"` or `delivery: "file"` ' +
    '(on Claude Desktop, configure an output folder in the server settings so the server can auto-save). ' +
    'For a shareable link the user can view and export from, call the `share_roadmap` tool.';

const EXPORT_BINARY_SHARE_HINT_HOSTED =
    'The document is attached to this response. If the host cannot display it, call the `share_roadmap` tool ' +
    'for a link the user can open, view and export from.';

const EXPORT_BINARY_SHARE_HINT_ROOT_CONFIGURED =
    'No file was written because `delivery:"inline"` was requested. ' +
    'Claude Desktop cannot display inline pdf/xlsx/pptx documents, so nothing appeared. ' +
    'Omit `delivery` (or use `delivery:"file"`) to let the server save the file to the configured output folder — ' +
    'then share that local path with the user. Alternatively call the `share_roadmap` tool for an openable link.';

function buildExportInlineContentBlocks(
    format: ExportFormat,
    bytes: Uint8Array,
    showHint = true,
    rootConfigured = false,
    localFiles = true,
): ContentBlock[] {
    const mimeType = exportMimeType(format);
    const base64 = Buffer.from(bytes).toString('base64');

    // PNG renders inline as an image — no resource wrapper or share hint needed.
    if (format === 'png') {
        return [{ type: 'image', data: base64, mimeType }];
    }

    // pdf/xlsx/pptx: embedded resource block, and optionally a hint pointing the agent
    // at output:/delivery:'file' when no file was also written.
    const blocks: ContentBlock[] = [
        {
            type: 'resource',
            resource: {
                uri: `nowline://export/roadmap.${format}`,
                mimeType,
                blob: base64,
            },
        },
    ];
    if (showHint) {
        const hint = !localFiles
            ? EXPORT_BINARY_SHARE_HINT_HOSTED
            : rootConfigured
              ? EXPORT_BINARY_SHARE_HINT_ROOT_CONFIGURED
              : EXPORT_BINARY_SHARE_HINT_NO_ROOT;
        blocks.push({ type: 'text', text: hint });
    }
    return blocks;
}

async function buildReviewContentBlocks(
    doc: Awaited<ReturnType<typeof buildDocument>>,
    source: string,
    format: ExportFormat,
    artifactBytes: Uint8Array,
    inputs: RenderInputs,
    host: HostEnv,
    includePolicy: IncludePolicy,
    artifactInContent: boolean,
): Promise<ContentBlock[]> {
    const blocks: ContentBlock[] = [
        {
            type: 'text',
            text:
                'Review this raster for layout issues (truncated labels, crowded lanes, ' +
                'now-line position) before finalizing.',
        },
    ];

    const artifactWidth = inputs.width ?? DEFAULT_RENDER_WIDTH;
    let inspectionBytes: Uint8Array;

    if (format === 'png' && artifactWidth <= REVIEW_MAX_WIDTH) {
        inspectionBytes = artifactBytes;
    } else {
        const reviewInputs: RenderInputs = {
            ...inputs,
            width: Math.min(artifactWidth, REVIEW_MAX_WIDTH),
            pngScale: 1,
        };
        if (!reviewInputs.fonts) {
            const fonts = await resolveFonts({ headless: true });
            reviewInputs.fonts = { sans: fonts.sans, mono: fonts.mono };
        }
        // A narrower review width is a different layout, so it stages again
        // (the parsed document is reused).
        const reviewStage = acceptStagedRoadmap(
            await stageMcpRoadmap(doc, source, reviewInputs, host, includePolicy),
            reviewInputs,
        );
        inspectionBytes = await exportStaged(reviewStage, 'png', reviewInputs, host);
    }

    if (!artifactInContent || inspectionBytes.byteLength !== artifactBytes.byteLength) {
        blocks.push({
            type: 'image',
            data: Buffer.from(inspectionBytes).toString('base64'),
            mimeType: 'image/png',
        });
    }

    return blocks;
}

async function listNowlineFiles(dir: string, recursive: boolean): Promise<string[]> {
    const results: string[] = [];
    try {
        const entries = await fs.readdir(dir, { withFileTypes: true });
        for (const entry of entries) {
            const fullPath = path.join(dir, entry.name);
            if (entry.isDirectory() && recursive) {
                results.push(...(await listNowlineFiles(fullPath, true)));
            } else if (entry.isFile() && entry.name.endsWith('.nowline')) {
                results.push(fullPath);
            }
        }
    } catch {
        // Directory not accessible — return empty
    }
    return results.sort();
}
