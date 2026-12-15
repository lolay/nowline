// How an MCP tool call's arguments become render options: the shared schema
// from `@nowline/config`, over one `argument` layer (specs/surface-options.md
// §3.2). MCP keeps its own wording for a bad value.

import {
    isPageFormat,
    type OptionError,
    type OptionLayer,
    type PdfOrientation,
    pageOptionSpecs,
    resolveOptions,
    resolveSurfaceOptions,
    type SurfaceOptions,
} from '@nowline/config';
import type { PdfPageSize } from '@nowline/export-core';
import { type NormalizedZone, normalizeZone, type ThemeName, TimezoneError } from '@nowline/layout';
import { InputRequiredError } from './diagnostics.js';

/** The option arguments a tool takes; each tool offers the subset it needs. */
export interface McpOptionArguments {
    theme?: string;
    width?: number;
    now?: string;
    /** Zone for the default now-line date; accepts what the CLI's `--timezone` does. */
    timezone?: string;
    nonWorking?: string;
}

export interface McpResolvedOptions {
    options: SurfaceOptions;
    /** The theme argument, when the caller passed one; the preview picks its own otherwise. */
    theme?: ThemeName;
}

/**
 * Resolve a tool's option arguments. Throws `InputRequiredError` (the tool's
 * input-error result) for the first bad value. An omitted `now` draws the
 * now-line at today's civil date in the `timezone` argument's zone, or the
 * server's local zone without one, as on every other surface. `clock` is a
 * test seam.
 */
export function resolveMcpOptions(
    args: McpOptionArguments,
    clock?: () => Date,
): McpResolvedOptions {
    const zone = readZone(args.timezone);
    const layer: OptionLayer = {
        source: (key) => ({ kind: 'argument', name: key }),
        values: {
            theme: args.theme,
            width: args.width,
            now: args.now,
            nonWorking: args.nonWorking,
        },
    };
    const { options, errors } = resolveSurfaceOptions([layer], { theme: 'light' }, { zone, clock });
    const [first] = errors;
    if (first) throw new InputRequiredError(describeOptionError(first));
    return { options, theme: args.theme === undefined ? undefined : options.theme };
}

/** `export_roadmap`'s `pdf` block. */
export interface McpPdfArguments {
    pageSize?: string;
    orientation?: string;
    /** A length (`"0.5in"`) or a number of points. */
    margin?: string | number;
}

/** `export_roadmap`'s `pptx` block. */
export interface McpPptxArguments {
    pageSize?: string;
    margin?: string | number;
}

export interface McpPageArguments {
    pdf?: McpPdfArguments;
    pptx?: McpPptxArguments;
}

export interface McpPageOptions {
    pageSize?: PdfPageSize;
    /** PDF only. */
    orientation?: PdfOrientation;
    /** The margin in points. */
    marginPt?: number;
}

/**
 * Resolve the page block of the export format (specs/paged-export.md D8)
 * through the parsers the CLI's `--page-size`, `--orientation` and `--margin`
 * use. Only the block matching `format` is read: a `pdf` block on a pptx
 * export, or either block on a format that doesn't page, is ignored. Throws
 * `InputRequiredError` naming the argument (`pdf.pageSize`) for the first bad
 * value.
 */
export function resolveMcpPageOptions(format: string, args: McpPageArguments): McpPageOptions {
    if (!isPageFormat(format)) return {};
    const block: McpPdfArguments = args[format] ?? {};
    const specs = pageOptionSpecs(format);
    const layer: OptionLayer<'pageSize' | 'orientation' | 'margin'> = {
        source: (key) => ({ kind: 'argument', name: `${format}.${key}` }),
        values: { pageSize: block.pageSize, orientation: block.orientation, margin: block.margin },
    };
    const { values, errors } = resolveOptions(specs, [layer]);
    const [first] = errors;
    if (first) throw new InputRequiredError(describeOptionError(first));
    const resolved: McpPageOptions = {};
    if (values.pageSize !== undefined) resolved.pageSize = values.pageSize;
    if (values.orientation !== undefined) resolved.orientation = values.orientation;
    if (values.margin !== undefined) resolved.marginPt = values.margin;
    return resolved;
}

// `--timezone`'s forms, through the same parser; the parser's text names the CLI.
function readZone(raw: string | undefined): NormalizedZone | undefined {
    if (raw === undefined) return undefined;
    try {
        return normalizeZone(raw);
    } catch (err) {
        if (!(err instanceof TimezoneError)) throw err;
        throw new InputRequiredError(`Invalid timezone: ${err.message.replace(/^nowline: /, '')}`);
    }
}

// Names the argument as the caller wrote it: `width`, or `pdf.pageSize` in a block.
function describeOptionError<K extends string>(error: OptionError<K>): string {
    const raw = String(error.raw);
    const name = error.source.kind === 'argument' ? error.source.name : error.key;
    if (error.key === 'theme' && error.expected) {
        return `Unknown theme "${raw}". Expected one of: ${error.expected.join(', ')}.`;
    }
    if (error.expected) {
        return `Invalid ${name} "${raw}". Expected one of: ${error.expected.join(', ')}.`;
    }
    return `Invalid ${name} "${raw}": ${error.detail}`;
}
