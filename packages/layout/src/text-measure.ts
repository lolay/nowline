// Shared text-measurement heuristics for layout.
//
// Layout has no font metrics, so every caption / header / marker fit
// decision runs on one pessimistic per-character estimate. Keeping the
// estimate and the whitespace word-wrap built on it in a single module
// means the item-title wrap (`measureItem`) and the header-card wrap in
// `layout.ts` can never disagree about how wide a string is.

/**
 * Rough px-width estimate for sans-serif text. Intentionally pessimistic
 * (~0.58 em per char) so we err toward "doesn't fit" and trigger a
 * spill or row bump rather than draw a title that clips.
 */
export function estimateTextWidth(text: string, fontSize: number): number {
    return text.length * fontSize * 0.58;
}

/**
 * `text` when it fits `maxWidth` (in px), else its longest prefix that fits
 * with a trailing `…`, trailing whitespace dropped before the ellipsis. It
 * always keeps the first character, so the result can overrun `maxWidth`
 * when even one character and the ellipsis do not fit. Counts code points,
 * so a surrogate pair is never split.
 */
export function ellipsizeToWidth(text: string, maxWidth: number, fontSize: number): string {
    if (estimateTextWidth(text, fontSize) <= maxWidth) return text;
    const chars = Array.from(text.trimStart());
    for (let n = chars.length - 1; n >= 1; n--) {
        const prefix = chars.slice(0, n).join('').trimEnd();
        const candidate = `${prefix}…`;
        if (estimateTextWidth(candidate, fontSize) <= maxWidth) return candidate;
    }
    return `${chars[0] ?? ''}…`;
}

/**
 * Word-wrap `text` so that no line is wider than `maxWidth` (in px).
 * Wrap points are whitespace only: a long single word is kept on its
 * own line even if it overflows `maxWidth` — we never split a word in
 * the middle. The wrap is greedy (fill each line before starting the
 * next), which yields the minimum possible line count for a given
 * width.
 *
 * `firstLineMaxWidth` (default `maxWidth`) narrows only the FIRST line,
 * for callers whose first line has to stay clear of something the later
 * lines are below (the item bar's top-right decorations). `measure`
 * replaces the flat `estimateTextWidth` estimate, for text that draws wider
 * (a styled owner name).
 */
export function wrapText(
    text: string,
    maxWidth: number,
    fontSize: number,
    firstLineMaxWidth: number = maxWidth,
    measure: (line: string) => number = (line) => estimateTextWidth(line, fontSize),
): string[] {
    if (!text) return [];
    const words = text.split(/\s+/).filter((w) => w.length > 0);
    if (words.length === 0) return [];
    const lines: string[] = [];
    let cur = '';
    for (const word of words) {
        const trial = cur ? `${cur} ${word}` : word;
        const limit = lines.length === 0 ? firstLineMaxWidth : maxWidth;
        if (cur && measure(trial) > limit) {
            lines.push(cur);
            cur = word;
        } else {
            cur = trial;
        }
    }
    if (cur) lines.push(cur);
    return lines;
}
