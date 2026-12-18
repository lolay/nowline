// Pure helpers shared by the MCP Apps preview entry (src/ui/entry.ts).
//
// Kept DOM-free and side-effect-free so they are unit-testable in Node: entry.ts
// runs bootstrap() on import and touches the iframe DOM, so its logic can't be
// imported directly under Vitest. The widget derives its render inputs from two
// ext-apps signals — tool arguments (ontoolinput) and the tool result
// (ontoolresult) — and both mappings live here.

/** Where an action sits in the strip: left, centre or right. */
export type StripSlot = 'start' | 'center' | 'end';

/** The display modes the host protocol names. */
export type StripDisplayMode = 'inline' | 'fullscreen' | 'pip';

/**
 * The files a Download action can offer. `nowline` is the source itself and
 * needs no tool call; every other id is a format `export_roadmap_file` takes.
 * A later result can list more here (and teach the tool the format) without a
 * change to the strip.
 */
export const DOWNLOAD_FORMAT_IDS = [
    'pdf',
    'png',
    'svg',
    'pptx',
    'xlsx',
    'html',
    'mermaid',
    'msproj',
    'nowline',
] as const;

export type DownloadFormatId = (typeof DOWNLOAD_FORMAT_IDS)[number];

/** One row of the Download list. */
export interface DownloadFormat {
    id: DownloadFormatId;
    label: string;
    /**
     * The file name the view saves a row it makes itself under (`nowline`, the
     * source): the server names it from the roadmap's id, as it names the files
     * the export tool returns, so the view applies no naming rule of its own.
     */
    fileName?: string;
    /**
     * Whether this format takes a `from` and `until` window. The server says
     * (the formats that draw a date axis), so the view applies no format rule
     * of its own: a format that doesn't take one is sent none.
     */
    window?: boolean;
}

/**
 * One thing the strip under the diagram offers, as the tool result lists it.
 * The strip draws what the result carries and nothing else, so a later result
 * can add an action (a download, a save) without a change to the view; an
 * action of a `kind` this view doesn't know is skipped.
 */
export type StripAction =
    | {
          id: string;
          slot: StripSlot;
          label: string;
          kind: 'link';
          /** An absolute http(s) URL, opened through the host. */
          href: string;
      }
    | {
          id: string;
          slot: StripSlot;
          label: string;
          kind: 'display-mode';
          /** Shown only while the host offers this mode and the view isn't already in it. */
          mode: StripDisplayMode;
      }
    | {
          id: string;
          slot: StripSlot;
          label: string;
          kind: 'download';
          /** The list the button opens, in order. */
          formats: DownloadFormat[];
          /**
           * Where the button goes when the host takes no downloads: an absolute
           * http(s) URL, opened through the host. Without it the action is
           * hidden there.
           */
          href?: string;
      };

/** Server-injected or per-call render inputs for the live preview. */
export interface PreviewPayload {
    kind?: string;
    source: string;
    theme?: string;
    now?: string;
    width?: number;
    /** The render-time non-working display; absent lets the file's own key apply. */
    nonWorking?: 'hide' | 'show';
    locale?: string;
    /**
     * The start bound, `YYYY-MM-DD` (specs/render-from.md): the server resolves
     * it from the argument and the config file's `from:`.
     */
    from?: string;
    /**
     * The cutoff, `YYYY-MM-DD` (specs/render-cutoff.md): the server resolves it
     * from the argument and the config file's `until:`.
     */
    until?: string;
    showLinks?: boolean;
    showMinimap?: boolean;
    initialFit?: 'fitPage' | 'fitWidth' | 'actual';
}

/**
 * The payload fields the tool result can set, and so the ones that decide
 * whether a mounted preview is still the right one: the server resolves the
 * theme, width, now-line, non-working display and window from the config file
 * and the arguments, and a result can differ from the arguments in any of them.
 * One list, so a field added to the result is added here and not missed in a
 * second place. The view-only fields (`showLinks`, `showMinimap`, `initialFit`)
 * aren't in the result.
 */
export const PREVIEW_MOUNT_FIELDS = [
    'source',
    'theme',
    'now',
    'width',
    'nonWorking',
    'locale',
    'from',
    'until',
] as const satisfies readonly (keyof PreviewPayload)[];

/** Whether the preview mounted from `mounted` has to be rebuilt to show `next`. */
export function needsRemount(mounted: PreviewPayload | undefined, next: PreviewPayload): boolean {
    if (!mounted) return true;
    return PREVIEW_MOUNT_FIELDS.some((field) => mounted[field] !== next[field]);
}

/**
 * Where a result carries what the strip offers: `_meta`, which the view reads
 * and the model does not (a share link holds the whole source, and would cost
 * context on every render if it rode in the content).
 */
export const PREVIEW_META_KEY = 'nowline/preview';

/** The strip actions a tool result's `_meta` carries; none when it has none. */
export function parseStripActionsFromMeta(
    meta: Record<string, unknown> | undefined,
): StripAction[] {
    const entry = meta?.[PREVIEW_META_KEY];
    if (typeof entry !== 'object' || entry === null) return [];
    return parseStripActions((entry as { actions?: unknown }).actions);
}

const SLOTS: readonly string[] = ['start', 'center', 'end'];
const MODES: readonly string[] = ['inline', 'fullscreen', 'pip'];

/** The preview's render options, as far as a download reads them. */
export interface DownloadView {
    /** The diagram theme on screen (an `auto` theme already resolved). */
    theme?: string;
    /** The now-line: a date, a `Date`, `null` for hidden, `undefined` for today. */
    today?: Date | string | null;
    nonWorking?: 'hide' | 'show';
    from?: Date;
    until?: Date;
}

/** `YYYY-MM-DD` of `date` in its own (local) calendar. */
function civilDate(date: Date): string {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * The optional `export_roadmap_file` inputs that make the file match the
 * preview: the theme, the now-line, the non-working display and, for a format
 * that takes a window, its bounds. The names and value shapes are
 * `export_roadmap`'s: a hidden now-line is `-`, and so is a bound with no date,
 * so a `from:` or `until:` in the config file doesn't come back (the preview
 * already drew with it, or without). A now-line that is today is today's date
 * where the reader is, as the preview draws it, not the server's.
 */
export function exportViewArguments(
    view: DownloadView,
    format: DownloadFormat,
    now: Date = new Date(),
): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    if (view.theme) out.theme = view.theme;
    if (view.today === null) out.now = '-';
    // A `Date` is a UTC-midnight day, like the bounds; the preview never makes one.
    else if (view.today instanceof Date) out.now = view.today.toISOString().slice(0, 10);
    else out.now = typeof view.today === 'string' ? view.today : civilDate(now);
    if (view.nonWorking) out.nonWorking = view.nonWorking;
    if (format.window) {
        const utc = (d: Date) => d.toISOString().slice(0, 10);
        out.from = view.from ? utc(view.from) : '-';
        out.until = view.until ? utc(view.until) : '-';
    }
    return out;
}

/** A file name with no path separator or character a host rewrites. */
const SAFE_FILE_NAME = /^[^\\/:*?"<>|]{1,200}$/;

/** The rows of a Download list the view knows; an unknown or malformed row is dropped. */
function parseDownloadFormats(raw: unknown): DownloadFormat[] {
    if (!Array.isArray(raw)) return [];
    const out: DownloadFormat[] = [];
    for (const entry of raw) {
        if (typeof entry !== 'object' || entry === null) continue;
        const f = entry as Record<string, unknown>;
        if (typeof f.label !== 'string' || f.label === '') continue;
        if (!(DOWNLOAD_FORMAT_IDS as readonly unknown[]).includes(f.id)) continue;
        const fileName = typeof f.fileName === 'string' && SAFE_FILE_NAME.test(f.fileName);
        out.push({
            id: f.id as DownloadFormatId,
            label: f.label,
            ...(fileName ? { fileName: f.fileName as string } : {}),
            ...(f.window === true ? { window: true } : {}),
        });
    }
    return out;
}

/**
 * The strip actions a tool result carries, validated: an entry that is
 * malformed, of an unknown `kind`, or a link that isn't http(s) is dropped, so
 * a result can't make the strip open anything else (`javascript:` and the like).
 */
export function parseStripActions(raw: unknown): StripAction[] {
    if (!Array.isArray(raw)) return [];
    const out: StripAction[] = [];
    for (const entry of raw) {
        if (typeof entry !== 'object' || entry === null) continue;
        const a = entry as Record<string, unknown>;
        if (typeof a.id !== 'string' || typeof a.label !== 'string' || a.label === '') continue;
        if (typeof a.slot !== 'string' || !SLOTS.includes(a.slot)) continue;
        const base = { id: a.id, slot: a.slot as StripSlot, label: a.label };
        if (a.kind === 'link' && typeof a.href === 'string' && /^https?:\/\//i.test(a.href)) {
            out.push({ ...base, kind: 'link', href: a.href });
        } else if (
            a.kind === 'display-mode' &&
            typeof a.mode === 'string' &&
            MODES.includes(a.mode)
        ) {
            out.push({ ...base, kind: 'display-mode', mode: a.mode as StripDisplayMode });
        } else if (a.kind === 'download') {
            const formats = parseDownloadFormats(a.formats);
            if (formats.length === 0) continue;
            const href =
                typeof a.href === 'string' && /^https?:\/\//i.test(a.href) ? a.href : undefined;
            out.push({ ...base, kind: 'download', formats, ...(href ? { href } : {}) });
        }
    }
    return out;
}

/**
 * Extract the lean `{ kind: 'nowline.preview', source, … }` payload from a tool
 * result's content blocks (the `ontoolresult` notification). This is the
 * authoritative path: the server resolves `path:` → `source` before emitting it.
 */
export function parsePreviewFromContent(
    content: Array<{ type: string; text?: string }> | undefined,
): PreviewPayload | undefined {
    if (!content) return undefined;
    for (const block of content) {
        if (block.type !== 'text' || !block.text) continue;
        try {
            const parsed = JSON.parse(block.text) as PreviewPayload;
            if (parsed.kind === 'nowline.preview' && typeof parsed.source === 'string') {
                return parsed;
            }
        } catch {
            /* not JSON — skip */
        }
    }
    return undefined;
}

/**
 * Build a preview payload from the LLM's raw `render_roadmap` tool arguments
 * (the `ontoolinput` notification). Only viable for the inline-`source` case —
 * when the caller passed `path:` instead, the file can't be read in the iframe,
 * so we return undefined and wait for `ontoolresult` (which carries the
 * server-resolved `source`). Locale mirrors the server default (`en-US`).
 *
 * A call with a start bound (`from` other than the clearing `-`) waits for the
 * result too: only the server knows the roadmap's end, so only it can tell a
 * `from` after the end or after `until` from a good one. The tool refuses a
 * bad one, and the preview must not draw an error beside a refused call.
 */
export function parsePreviewFromArguments(
    args: Record<string, unknown> | undefined,
): PreviewPayload | undefined {
    if (!args || typeof args.source !== 'string') return undefined;
    // A `timezone` without a `now` names a date only the server can resolve;
    // wait for the result payload, which carries it.
    if (typeof args.timezone === 'string' && typeof args.now !== 'string') return undefined;
    if (args.from !== undefined && args.from !== '-') return undefined;
    return {
        source: args.source,
        theme: typeof args.theme === 'string' ? args.theme : undefined,
        now: typeof args.now === 'string' ? args.now : undefined,
        width: typeof args.width === 'number' ? args.width : undefined,
        nonWorking:
            args.nonWorking === 'hide' || args.nonWorking === 'show' ? args.nonWorking : undefined,
        locale: 'en-US',
        // `from` is unset here: an omitted argument or `-` (clear the config
        // value) leaves it to the result payload, which carries the config's.
        until:
            typeof args.until === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.until)
                ? args.until
                : undefined,
    };
}

/**
 * The cutoff a payload asks the preview to render with (UTC midnight), or
 * undefined when it has none.
 */
export function toUntilDate(until: unknown): Date | undefined {
    if (typeof until !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(until)) return undefined;
    const date = new Date(`${until}T00:00:00Z`);
    return Number.isNaN(date.getTime()) ? undefined : date;
}

/** The start bound a payload asks the preview to render with (UTC midnight), or undefined. */
export function toFromDate(from: unknown): Date | undefined {
    if (typeof from !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(from)) return undefined;
    const date = new Date(`${from}T00:00:00Z`);
    return Number.isNaN(date.getTime()) ? undefined : date;
}

/**
 * The shell's non-working dropdown value for a payload. A payload with no
 * `nonWorking` maps to `'file'` (no override), so the file's own key applies;
 * anything other than `hide` or `show` is treated as unset.
 */
export function toNonWorkingOverride(nonWorking: unknown): 'file' | 'hide' | 'show' {
    return nonWorking === 'hide' || nonWorking === 'show' ? nonWorking : 'file';
}

/**
 * The shell's now-line value for a payload's `now`. Omitted means today; `-`
 * (the CLI's `--now -` sentinel, also accepted by the `render_roadmap` tool) hides the
 * now-line; a date passes through.
 */
export function toNowOverride(now: unknown): string {
    if (now === '-') return 'hide';
    return typeof now === 'string' && now.length > 0 ? now : 'today';
}
