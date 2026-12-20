import * as path from 'node:path';
import * as yaml from 'js-yaml';
import type { SurfaceRcValues } from './surface-options.js';

/**
 * Shape of the `.nowlinerc` file consumed by the CLI and the VS Code/Cursor
 * extension. Keys are kebab-case and named as their flags; page keys nest
 * under the format (specs/paged-export.md D1). Every key is optional (the file
 * is sparse), and nothing here is validated until a surface resolves it;
 * `checkConfigKeys` reports removed and misplaced keys.
 */
export interface NowlineRc extends SurfaceRcValues {
    format?: string;
    locale?: string;
    /** The last day a drawn render shows, `YYYY-MM-DD` (YAML may hand over a Date). */
    until?: string | Date;
    /** The first day a drawn render shows, `YYYY-MM-DD` (YAML may hand over a Date). */
    from?: string | Date;
    /**
     * The first day of each new piece of a pdf or pptx render: a YAML list of
     * dates, or one comma-separated string (YAML may hand over Dates).
     */
    split?: string | Date | readonly (string | Date)[];
    /**
     * The swimlanes that each start a new page or slide of a pdf or pptx
     * render: a YAML list of ids, or one comma-separated string.
     */
    'page-break'?: string | readonly string[];
    'font-sans'?: string;
    'font-mono'?: string;
    headless?: boolean;
    /** Opt in to system-font probing for raster/PDF export (bundled-first by default). */
    'use-system-fonts'?: boolean;
    pdf?: {
        'page-size'?: string;
        orientation?: string;
        margin?: string | number;
        /** `1` (YAML gives a number) or `auto`. */
        pages?: string | number;
    };
    pptx?: {
        'page-size'?: string;
        margin?: string | number;
    };
    [key: string]: unknown;
}

export function parseConfig(contents: string, source: string): NowlineRc {
    const trimmed = contents.trim();
    // Empty, or only comments (the file `--init-config` writes): no settings.
    // js-yaml 5 rejects a document with no content, so this is checked first.
    if (trimmed.split(/\r?\n/).every((line) => /^\s*(#.*)?$/.test(line))) return {};
    const parsed = parseJsonOrYaml(trimmed, source);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error(
            `Invalid ${path.basename(source)}: top-level must be an object (${source})`,
        );
    }
    return parsed as NowlineRc;
}

function parseJsonOrYaml(contents: string, source: string): unknown {
    if (contents.startsWith('{') || contents.startsWith('[')) {
        try {
            return JSON.parse(contents);
        } catch (err) {
            throw new Error(`Invalid JSON in ${source}: ${errMessage(err)}`);
        }
    }
    try {
        return yaml.load(contents, { filename: source });
    } catch (err) {
        throw new Error(`Invalid YAML in ${source}: ${errMessage(err)}`);
    }
}

function errMessage(err: unknown): string {
    return err instanceof Error ? err.message : String(err);
}
