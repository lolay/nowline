// What every config key means, in the words `--print-config` and
// `--init-config` write (specs/paged-export.md D3). One entry per key that an
// option spec reads; `option-docs.test.ts` fails when a spec with a config
// key has no entry here, or an entry names a key no spec reads, so the
// generated file can't drift from what the surfaces parse.

import { PAGE_FLOOR_PT } from '@nowline/export-core';
import { DEFAULT_SHARE_URL } from './share-url.js';

export type ConfigSection = 'Output' | 'Fonts' | 'MCP' | 'PDF' | 'PowerPoint';

export interface ConfigKeyDoc {
    /** The config key; a dotted key lives in a block (`pdf.page-size`). */
    key: string;
    section: ConfigSection;
    /** What it does, one or more sentences. */
    description: string;
    /** Every accepted form, each a short phrase. */
    values: readonly string[];
    /** The built-in default, as prose. */
    default: string;
    /** The YAML value the commented key line shows: the default, else an example. */
    sample: string;
    /** The flag it is the default for. */
    flag: string;
}

const PDF_PRESETS = 'letter, legal, tabloid, ledger, a1-a5, b3-b5';
const MARGIN_FORMS = [
    'one length for every side (0.5in)',
    'two, top and bottom then the sides (1in,0.5in)',
    'three, top, the sides, then bottom (1in,0.5in,0.75in)',
    'four, top, right, bottom, left (1in,0.5in,0.75in,0.5in)',
    'units pt, in, mm, cm or px, and a bare number is points (36); sides may mix units, and 0 is allowed',
];

const MIN_TEXT_SIZE_FORMS = ['a size in points, from 1 to 24 (7.5), or with the unit (7.5pt)'];

/** Every config key, in the order the generated file lists them. */
export const CONFIG_KEY_DOCS: readonly ConfigKeyDoc[] = [
    {
        key: 'format',
        section: 'Output',
        description: 'Output format when neither -f nor a known -o extension gives one.',
        values: [
            'svg, png, pdf, html, mermaid (md), xlsx (excel), pptx (powerpoint), msproj, json, nowline',
        ],
        default: 'svg',
        sample: 'svg',
        flag: '-f, --format',
    },
    {
        key: 'theme',
        section: 'Output',
        description: 'Color theme of the drawing.',
        values: ['light, dark, grayscale (greyscale is accepted)'],
        default: 'light',
        sample: 'light',
        flag: '-t, --theme',
    },
    {
        key: 'width',
        section: 'Output',
        description:
            'Maximum canvas width in pixels. Best effort: the timeline shrinks to fit, down to 1 px per day.',
        values: ['an integer of at least 320'],
        default: 'fit the content',
        sample: '1200',
        flag: '-w, --width',
    },
    {
        key: 'locale',
        section: 'Output',
        description:
            'Locale for messages, and for the drawing when the roadmap declares no `nowline v1 locale:`. LC_ALL, LC_MESSAGES and LANG rank above it.',
        values: ['a BCP-47 tag (en-US, fr, fr-CA)'],
        default: 'the locale environment variables, then en-US',
        sample: 'en-US',
        flag: '--locale',
    },
    {
        key: 'from',
        section: 'Output',
        description:
            "Start a drawn render at this date: the first day drawn. The axis starts there, a bar that began earlier is cut off, and what ended earlier is left out. The date itself is drawn. It does not move the schedule: the roadmap's own start: date and --start, the MS Project start date, are different things. Applies to svg, png, pdf, pptx and html; the other formats ignore it. --from - clears it.",
        values: ['a date, YYYY-MM-DD (quoted or not)'],
        default: "the roadmap's own start",
        sample: '"2027-07-01"',
        flag: '--from',
    },
    {
        key: 'until',
        section: 'Output',
        description:
            'Stop a drawn render at this date: the axis ends there and anything later is left out. The date itself is drawn. Applies to svg, png, pdf, pptx and html; the other formats ignore it. --until - clears it.',
        values: ['a date, YYYY-MM-DD (quoted or not)'],
        default: 'the whole roadmap',
        sample: '"2027-06-30"',
        flag: '--until',
    },
    {
        key: 'split',
        section: 'Output',
        description:
            'Cut a pdf or pptx render into pieces in one file: each date is the first day of a new piece, and each piece starts a new page or slide at one shared scale. from and until bound the whole set. Read only for pdf and pptx, so a project can set it and still render svg. A fixed page size is needed, not content. --split - clears it.',
        values: ['a list of dates, or one comma-separated string, YYYY-MM-DD'],
        default: 'one piece',
        sample: '["2027-05-01", "2027-09-01"]',
        flag: '--split',
    },
    {
        key: 'page-break',
        section: 'Output',
        description:
            'Start a new page or slide at each of these swimlanes, by id: the roadmap packs as usual, but each listed lane begins a page. Read only for pdf and pptx, so a project can set it and still render svg. A pdf needs pages: auto in its pdf: block, and a fixed page size is needed, not content. A swimlane inside an isolated include counts by its own id. The first lane on the roadmap is allowed and changes nothing. --page-break - clears it.',
        values: ['a list of swimlane ids, or one comma-separated string'],
        default: 'pages break only where the text needs it',
        sample: '[docs, support]',
        flag: '--page-break',
    },
    {
        key: 'background',
        section: 'Output',
        description:
            "The canvas background. theme paints the theme's page color. none leaves it out, so svg and png come out transparent and pptx writes no slide background and the deck's own shows through; everything else keeps its theme colors. none applies to svg, png and pptx, and the other formats ignore the key. --background theme overrides a config none.",
        values: ['theme (the theme page color)', 'none (no background)'],
        default: 'theme',
        sample: 'theme',
        flag: '--background',
    },
    {
        key: 'asset-root',
        section: 'Output',
        description:
            "Directory logo and image assets may be read from. A relative path resolves against the directory that holds this file's .config directory.",
        values: ['a directory path'],
        default: "the input file's directory",
        sample: 'assets',
        flag: '--asset-root',
    },
    {
        key: 'font-sans',
        section: 'Fonts',
        description:
            'Sans font for PNG and PDF. NOWLINE_FONT_SANS ranks above it, and an explicit headless request ignores it. A relative path resolves like asset-root.',
        values: ['a TTF or OTF path', 'an alias such as sf, helvetica or dejavu'],
        default: 'the bundled DejaVu Sans',
        sample: 'dejavu',
        flag: '--font-sans',
    },
    {
        key: 'font-mono',
        section: 'Fonts',
        description:
            'Mono font for PNG and PDF, like font-sans (NOWLINE_FONT_MONO ranks above it).',
        values: ['a TTF or OTF path', 'an alias such as sf-mono, menlo or dejavu'],
        default: 'the bundled DejaVu Sans Mono',
        sample: 'dejavu',
        flag: '--font-mono',
    },
    {
        key: 'headless',
        section: 'Fonts',
        description:
            'Force the bundled DejaVu fonts, ignoring system fonts, NOWLINE_FONT_* and the font keys, so output is byte-stable across machines. NOWLINE_HEADLESS=1 does the same.',
        values: ['true, false'],
        default: 'false',
        sample: 'false',
        flag: '--headless',
    },
    {
        key: 'use-system-fonts',
        section: 'Fonts',
        description:
            'Let PNG and PDF use the first static font installed on this machine. Output then depends on the machine.',
        values: ['true, false'],
        default: 'false',
        sample: 'false',
        flag: '--use-system-fonts',
    },
    {
        key: 'share-url',
        section: 'MCP',
        description:
            "Where the MCP server's share links open: the share_roadmap link and the Nowline link under the in-chat preview. A URL template: {text} stands for the encoded roadmap and appears exactly once, and the URL is absolute https once it is replaced. A hosted deployment points it at its own Free app. Read by nowline --mcp and npx @nowline/mcp, below --share-url and NOWLINE_SHARE_URL; like the render keys, the first config file found wins, so a project's file can point its links at its own app and --share-url or NOWLINE_SHARE_URL overrides it. The hosted mode (--no-local-files) reads no config file.",
        values: ['an https URL template containing {text} once'],
        default: DEFAULT_SHARE_URL,
        sample: `"${DEFAULT_SHARE_URL}"`,
        flag: '--share-url',
    },
    {
        key: 'pdf.page-size',
        section: 'PDF',
        description: 'Page size.',
        values: [
            `a preset: ${PDF_PRESETS}`,
            'content: one page sized to the roadmap',
            'WxH with a unit pt, in, mm, cm or px: 8.5x11in, 210x297mm',
        ],
        default: 'letter',
        sample: 'letter',
        flag: '--page-size',
    },
    {
        key: 'pdf.orientation',
        section: 'PDF',
        description: 'Page orientation. auto picks portrait for a roadmap taller than wide.',
        values: ['portrait, landscape, auto'],
        default: 'auto',
        sample: 'auto',
        flag: '--orientation',
    },
    {
        key: 'pdf.margin',
        section: 'PDF',
        description:
            'Page margin: 1 to 4 lengths, comma-separated, in CSS order (top, right, bottom, left).',
        values: MARGIN_FORMS,
        default: '0.5in (36 pt)',
        sample: '0.5in',
        flag: '--margin',
    },
    {
        key: 'pdf.pages',
        section: 'PDF',
        description:
            'How many pages. auto splits a tall roadmap between swimlanes when its text would print below the floor (min-text-size, default 6 pt / 8 pt); every page repeats the date axis. PowerPoint always splits below the floor.',
        values: ['1: everything on one page', 'auto: as many pages as the text needs'],
        default: '1',
        sample: '1',
        flag: '--pages',
    },
    {
        key: 'pdf.min-text-size',
        section: 'PDF',
        description:
            'The size the smallest regular text (a 10 px label) prints at, in points. With pages: auto, a roadmap whose text would print smaller splits onto more pages; a lower value allows smaller text and fewer pages. It has no effect with pages: 1, and the --min-text-size flag is an error then.',
        values: MIN_TEXT_SIZE_FORMS,
        default: String(PAGE_FLOOR_PT.pdf),
        sample: String(PAGE_FLOOR_PT.pdf),
        flag: '--min-text-size',
    },
    {
        key: 'pptx.page-size',
        section: 'PowerPoint',
        description:
            'Slide size. A slide has no orientation: its shape is the size as written. It must be 1 to 56 in each way.',
        values: [
            'widescreen or 16:9 (13.333x7.5in)',
            'standard or 4:3 (10x7.5in)',
            '16:10 (12x7.5in)',
            "google (10x5.625in, Google Slides' default)",
            'any ratio W:H or decimal ratio, 7.5in tall (3:2, 1.43)',
            'WxH with a unit (13.333x7.5in)',
            'content: one slide sized to the roadmap',
        ],
        default: 'widescreen (13.333x7.5in)',
        sample: 'widescreen',
        flag: '--page-size',
    },
    {
        key: 'pptx.margin',
        section: 'PowerPoint',
        description:
            "Slide margin: 1 to 4 lengths as for pdf, or a named margin. The named body areas follow PowerPoint's default layouts, or Google Slides' on a google slide.",
        values: [
            ...MARGIN_FORMS,
            'blank: 0.5in on every side',
            'title-and-content: the body area of the Title and Content layout',
            "title-only: below the Title Only layout's title, down to the footers",
        ],
        default: 'blank (0.5in on every side)',
        sample: 'blank',
        flag: '--margin',
    },
    {
        key: 'pptx.min-text-size',
        section: 'PowerPoint',
        description:
            'The size the smallest regular text (a 10 px label) prints at, in points. A roadmap whose text would print smaller splits onto more slides; a lower value allows smaller text and fewer slides.',
        values: MIN_TEXT_SIZE_FORMS,
        default: String(PAGE_FLOOR_PT.pptx),
        sample: String(PAGE_FLOOR_PT.pptx),
        flag: '--min-text-size',
    },
];
