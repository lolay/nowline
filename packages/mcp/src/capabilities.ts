import {
    BACKGROUND_FORMATS,
    BACKGROUNDS,
    PAGE_BREAK_FORMATS,
    SPLIT_FORMATS,
    WINDOW_FORMATS,
} from '@nowline/config';
import {
    MIN_TEXT_SIZE_RANGE_PT,
    PAGE_FLOOR_PT,
    PPTX_MARGIN_NAMES,
    presetNames,
} from '@nowline/export-core';
import { THEME_NAMES } from '@nowline/layout';

// Aggregated server capabilities. Used by the `get_capabilities` tool and the
// individual `list_*` projection tools. Values are hardcoded to their stable
// registry sources and must be kept in sync with:
//   - themes: THEME_NAMES, imported from @nowline/layout
//   - icons: @nowline/renderer/src/svg/icons.ts (CAPACITY_ICON_SVG keys)
//   - locales: @nowline/core/src/i18n (message bundle files)
//   - formats: @nowline/export ExportFormat union
//   - templates: @nowline/core TEMPLATE_NAMES
//   - untilFormats, fromFormats: WINDOW_FORMATS from @nowline/config (the drawn
//     formats; `from` and `until` share the list)
//   - splitFormats: SPLIT_FORMATS from @nowline/config (the formats that hold
//     pages: pdf and pptx)
//   - pageBreakFormats: PAGE_BREAK_FORMATS from @nowline/config (the same: the
//     formats that hold pages)
//   - backgrounds, backgroundFormats: BACKGROUNDS and BACKGROUND_FORMATS from
//     @nowline/config (the `background` values, and the formats `none` applies
//     to: svg, png and pptx)
//   - pageSizes, margins: @nowline/export-core's presets and named margins
//     (specs/paged-export.md D5), with the free forms spelled as patterns
//   - pages: @nowline/config's `pdf.pages` values (D8)
//   - minTextSize: the text-size floor defaults and range (PAGE_FLOOR_PT and
//     MIN_TEXT_SIZE_RANGE_PT in @nowline/export-core)

export interface ServerCapabilities {
    themes: readonly string[];
    icons: readonly string[];
    locales: readonly string[];
    formats: readonly string[];
    /** The formats `until` (stop a render at a date) applies to; the others refuse it. */
    untilFormats: readonly string[];
    /** The formats `from` (start a render at a date) applies to; the others refuse it. */
    fromFormats: readonly string[];
    /** The formats `split` (cut an export into pieces in one file) applies to; the others refuse it. */
    splitFormats: readonly string[];
    /** The formats `pageBreak` (start a new page or slide at chosen swimlanes) applies to; the others refuse it. */
    pageBreakFormats: readonly string[];
    /** The values `background` takes: the theme's page color, or none. */
    backgrounds: readonly string[];
    /** The formats `background: none` applies to; the others refuse it. */
    backgroundFormats: readonly string[];
    templates: readonly string[];
    /** `pdf.pageSize` and `pptx.pageSize`: the names, then the free forms as patterns. */
    pageSizes: { pdf: readonly string[]; pptx: readonly string[] };
    /** `pdf.margin` and `pptx.margin`: the length form, and PowerPoint's named margins. */
    margins: { pdf: readonly string[]; pptx: readonly string[] };
    /** `pdf.pages`: one page, or `auto`. pptx has none: it always splits when it must. */
    pages: { pdf: readonly (1 | 'auto')[] };
    /**
     * `pdf.minTextSize` (with `pages: "auto"`) and `pptx.minTextSize`: the
     * defaults in points, and the accepted range.
     */
    minTextSize: {
        pdf: { default: number };
        pptx: { default: number };
        range: readonly [number, number];
    };
}

const MARGIN_LENGTHS = '<length>[,<length>...] (1 to 4, CSS order; or a number of points)';

export const CAPABILITIES: ServerCapabilities = {
    themes: THEME_NAMES,
    // Built-in `capacity-icon:` vocabulary (CAPACITY_ICON_SVG keys).
    icons: ['person', 'people', 'points', 'time'],
    locales: ['en', 'fr', 'fr-CA', 'fr-FR'],
    formats: ['svg', 'png', 'pdf', 'html', 'mermaid', 'xlsx', 'pptx', 'msproj', 'json'],
    untilFormats: WINDOW_FORMATS,
    fromFormats: WINDOW_FORMATS,
    splitFormats: SPLIT_FORMATS,
    pageBreakFormats: PAGE_BREAK_FORMATS,
    backgrounds: BACKGROUNDS,
    backgroundFormats: BACKGROUND_FORMATS,
    templates: ['minimal', 'teams', 'product', 'showcase'],
    pageSizes: {
        pdf: [...presetNames(), 'content', '<W>x<H><unit>'],
        pptx: [
            'widescreen',
            '16:9',
            'standard',
            '4:3',
            '16:10',
            'google',
            '<W>:<H>',
            '<decimal ratio>',
            '<W>x<H><unit>',
            'content',
        ],
    },
    margins: {
        pdf: [MARGIN_LENGTHS],
        pptx: [...PPTX_MARGIN_NAMES, MARGIN_LENGTHS],
    },
    pages: { pdf: [1, 'auto'] },
    minTextSize: {
        pdf: { default: PAGE_FLOOR_PT.pdf },
        pptx: { default: PAGE_FLOOR_PT.pptx },
        range: [MIN_TEXT_SIZE_RANGE_PT.min, MIN_TEXT_SIZE_RANGE_PT.max],
    },
};
