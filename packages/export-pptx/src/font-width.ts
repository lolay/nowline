// Text widths in the fonts the deck names, for sizing text boxes.
//
// Google Slides ignores `wrap="none"` and wraps a text box at its width, so a
// box sized by the layout's flat 0.58 em estimate breaks a short bold label
// ("now" in Arial Bold is 2.0 em, estimated 1.74 em) onto a second line.
// PowerPoint and LibreOffice honor `wrap="none"`, so a box that matches the
// real width changes nothing there. Spec: specs/pptx-export.md § Text boxes.
//
// Advances are Liberation Sans 2.x, metric-compatible with Arial, in units of
// 1/2048 em. Italic advances equal upright ones in both weights.

const UNITS_PER_EM = 2048;

/** U+0020 to U+007E, then U+00A0 to U+00FF: regular weight. */
const REGULAR: readonly number[] = [
    569, 569, 727, 1139, 1139, 1821, 1366, 391, 682, 682, 797, 1196, 569, 682, 569, 569, 1139, 1139,
    1139, 1139, 1139, 1139, 1139, 1139, 1139, 1139, 569, 569, 1196, 1196, 1196, 1139, 2079, 1366,
    1366, 1479, 1479, 1366, 1251, 1593, 1479, 569, 1024, 1366, 1139, 1706, 1479, 1593, 1366, 1593,
    1479, 1366, 1251, 1479, 1366, 1933, 1366, 1366, 1251, 569, 569, 569, 961, 1139, 682, 1139, 1139,
    1024, 1139, 1139, 569, 1139, 1139, 455, 455, 1024, 455, 1706, 1139, 1139, 1139, 1139, 682, 1024,
    569, 1139, 1024, 1479, 1024, 1024, 1024, 684, 532, 684, 1196, 569, 682, 1139, 1139, 1139, 1139,
    532, 1139, 682, 1509, 758, 1139, 1196, 682, 1509, 1131, 819, 1124, 682, 682, 682, 1180, 1100,
    682, 682, 682, 748, 1139, 1708, 1708, 1708, 1251, 1366, 1366, 1366, 1366, 1366, 1366, 2048,
    1479, 1366, 1366, 1366, 1366, 569, 569, 569, 569, 1479, 1479, 1593, 1593, 1593, 1593, 1593,
    1196, 1593, 1479, 1479, 1479, 1479, 1366, 1366, 1251, 1139, 1139, 1139, 1139, 1139, 1139, 1821,
    1024, 1139, 1139, 1139, 1139, 569, 569, 569, 569, 1139, 1139, 1139, 1139, 1139, 1139, 1139,
    1124, 1251, 1139, 1139, 1139, 1139, 1024, 1139, 1024,
];

/** Same code points as `REGULAR`: bold weight. */
const BOLD: readonly number[] = [
    569, 682, 971, 1139, 1139, 1821, 1479, 487, 682, 682, 797, 1196, 569, 682, 569, 569, 1139, 1139,
    1139, 1139, 1139, 1139, 1139, 1139, 1139, 1139, 682, 682, 1196, 1196, 1196, 1251, 1997, 1479,
    1479, 1479, 1479, 1366, 1251, 1593, 1479, 569, 1139, 1479, 1251, 1706, 1479, 1593, 1366, 1593,
    1479, 1366, 1251, 1479, 1366, 1933, 1366, 1366, 1251, 682, 569, 682, 1196, 1139, 682, 1139,
    1251, 1139, 1251, 1139, 682, 1251, 1251, 569, 569, 1139, 569, 1821, 1251, 1251, 1251, 1251, 797,
    1139, 682, 1251, 1139, 1593, 1139, 1139, 1024, 797, 573, 797, 1196, 569, 682, 1139, 1139, 1139,
    1139, 573, 1139, 682, 1509, 758, 1139, 1196, 682, 1509, 1131, 819, 1124, 682, 682, 682, 1180,
    1139, 682, 682, 682, 748, 1139, 1708, 1708, 1708, 1251, 1479, 1479, 1479, 1479, 1479, 1479,
    2048, 1479, 1366, 1366, 1366, 1366, 569, 569, 569, 569, 1479, 1479, 1593, 1593, 1593, 1593,
    1593, 1196, 1593, 1479, 1479, 1479, 1479, 1366, 1366, 1251, 1139, 1139, 1139, 1139, 1139, 1139,
    1821, 1139, 1139, 1139, 1139, 1139, 569, 569, 569, 569, 1251, 1251, 1251, 1251, 1251, 1251,
    1251, 1124, 1251, 1251, 1251, 1251, 1251, 1139, 1251, 1139,
];

/** Punctuation outside Latin-1 the renderer draws: [code point, regular, bold]. */
const EXTRA = new Map<number, readonly [number, number]>(
    [
        [0x2013, 1139, 1139],
        [0x2014, 2048, 2048],
        [0x2018, 455, 569],
        [0x2019, 455, 569],
        [0x201c, 682, 1024],
        [0x201d, 682, 1024],
        [0x2022, 717, 717],
        [0x2026, 2048, 2048],
        [0x2190, 2048, 2048],
        [0x2191, 1024, 1024],
        [0x2192, 2048, 2048],
        [0x2193, 1024, 1024],
        [0x2212, 1196, 1196],
    ].map(([cp, r, b]) => [cp, [r, b]] as const),
);

/** Courier New, and every monospace face, is 0.6 em a character. */
const MONO_EM = 0.6;
/** A character the tables lack: as wide as a CJK ideograph, so the box errs wide. */
const UNKNOWN_EM = 1;

/** Code points that draw nothing on their own: combining marks, zero-width joiners and spaces, variation selectors. */
function isZeroWidth(cp: number): boolean {
    return (
        (cp >= 0x0300 && cp <= 0x036f) ||
        (cp >= 0x200b && cp <= 0x200f) ||
        (cp >= 0x20d0 && cp <= 0x20ff) ||
        (cp >= 0xfe00 && cp <= 0xfe0f) ||
        cp === 0xfeff ||
        (cp >= 0xe0100 && cp <= 0xe01ef)
    );
}

function advance(cp: number, bold: boolean): number {
    const table = bold ? BOLD : REGULAR;
    if (cp >= 0x20 && cp <= 0x7e) return (table[cp - 0x20] ?? 0) / UNITS_PER_EM;
    if (cp >= 0xa0 && cp <= 0xff) return (table[cp - 0xa0 + 0x5f] ?? 0) / UNITS_PER_EM;
    const extra = EXTRA.get(cp);
    if (extra) return extra[bold ? 1 : 0] / UNITS_PER_EM;
    return isZeroWidth(cp) ? 0 : UNKNOWN_EM;
}

/** The width in px of `text` at `fontSize` px in Arial (or Courier New when `mono`). */
export function fontTextWidth(
    text: string,
    fontSize: number,
    bold: boolean,
    mono: boolean,
): number {
    let em = 0;
    for (const ch of text) em += mono ? MONO_EM : advance(ch.codePointAt(0) ?? 0, bold);
    return em * fontSize;
}
