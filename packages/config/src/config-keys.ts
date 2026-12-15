// The config file's key rules beyond what each option's parser checks
// (specs/paged-export.md D1, D11): the old camelCase keys are removed, not
// aliased, so reading one is an error naming its replacement; page keys go
// under `pdf:` or `pptx:`; and the format blocks take only their own keys.
// Unknown keys at the top level stay ignored, as they always were.

import { PAGE_FORMATS, PAGE_KEYS, type PageFormat } from './export-options.js';

/** Every removed key, and what replaced it, as a user writes it. */
export const RENAMED_CONFIG_KEYS: Readonly<Record<string, string>> = {
    defaultFormat: 'format',
    pdfPageSize: 'pdf: page-size',
    pdfOrientation: 'pdf: orientation',
    pdfMargin: 'pdf: margin',
    fontSans: 'font-sans',
    fontMono: 'font-mono',
    headlessFonts: 'headless',
    useSystemFonts: 'use-system-fonts',
    assetRoot: 'asset-root',
};

const PAGE_KEY_NAMES = new Set(Object.values(PAGE_KEYS).flat());

/**
 * The problems with a config file's keys, each a sentence without a lead (the
 * surface adds its own, naming the file). Renamed keys come first, all in one
 * problem in file order, so one run lists everything to change. Empty when
 * the keys are fine.
 */
export function checkConfigKeys(config: Readonly<Record<string, unknown>>): string[] {
    const problems: string[] = [];
    const keys = Object.keys(config);

    const renamed = keys.filter((key) => key in RENAMED_CONFIG_KEYS);
    if (renamed.length > 0) {
        const pairs = renamed.map((key) => `${key} is now ${RENAMED_CONFIG_KEYS[key]}`);
        problems.push(
            `renamed keys: ${pairs.join('; ')}. Run nowline --print-config to see every key.`,
        );
    }

    for (const key of keys) {
        if (PAGE_KEY_NAMES.has(key)) problems.push(`${key} goes under pdf: or pptx:.`);
    }

    for (const format of PAGE_FORMATS) {
        if (!(format in config)) continue;
        problems.push(...checkBlock(format, config[format]));
    }
    return problems;
}

function checkBlock(format: PageFormat, block: unknown): string[] {
    const allowed = PAGE_KEYS[format];
    if (block === null || block === undefined) return [];
    if (typeof block !== 'object' || Array.isArray(block)) {
        return [`${format}: must be a block of keys (${allowed.join(', ')}).`];
    }
    return Object.keys(block)
        .filter((key) => !allowed.includes(key))
        .map(
            (key) =>
                `unknown key ${format}: ${key}. Keys under ${format}: are ${allowed.join(', ')}.`,
        );
}
