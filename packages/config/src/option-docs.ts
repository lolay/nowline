// What every config key means, in the words `--print-config` and
// `--init-config` write (specs/paged-export.md D3). One entry per key that an
// option spec reads; `option-docs.test.ts` fails when a spec with a config
// key has no entry here, or an entry names a key no spec reads, so the
// generated file can't drift from what the surfaces parse.

export type ConfigSection = 'Output' | 'Fonts' | 'PDF' | 'PowerPoint';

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
    'a length with a unit: pt, in, mm or cm (0.5in, 36pt, 12mm)',
    'a bare number, in points (36)',
];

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
        key: 'pdf.page-size',
        section: 'PDF',
        description: 'Page size.',
        values: [
            `a preset: ${PDF_PRESETS}`,
            'content: one page sized to the roadmap',
            'WxH with a unit: 8.5x11in, 210x297mm',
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
        description: 'Page margin on every side.',
        values: MARGIN_FORMS,
        default: '0.5in (36 pt)',
        sample: '0.5in',
        flag: '--margin',
    },
    {
        key: 'pptx.page-size',
        section: 'PowerPoint',
        description: 'Slide size. A slide must be 1 to 56 in each way.',
        values: [
            `a preset: ${PDF_PRESETS}`,
            'content: one slide sized to the roadmap',
            'WxH with a unit: 13.333x7.5in',
        ],
        default: '13.333x7.5in (16:9)',
        sample: '13.333x7.5in',
        flag: '--page-size',
    },
    {
        key: 'pptx.margin',
        section: 'PowerPoint',
        description: 'Slide margin on every side.',
        values: MARGIN_FORMS,
        default: '0.5in (36 pt)',
        sample: '0.5in',
        flag: '--margin',
    },
];
