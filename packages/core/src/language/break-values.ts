// What a break's values look like (specs/break.md §3.2, §3.3). A leaf module,
// so the dependency graph, the reference checks and the break rules can share
// it without importing each other.

/** The keys a break takes: two of them fix its window (BK2). */
export const BREAK_KEYS = ['after', 'before', 'duration'] as const;
export type BreakKey = (typeof BREAK_KEYS)[number];

/** A duration literal (`2w`, `1.5d`): an offset into the item's work, or a pause length. */
export const BREAK_DURATION_RE = /^\d+(?:\.\d+)?[dwmqy]$/;

/** A percent literal (`50%`, `12.5%`): a share of the item's total work. */
export const BREAK_PERCENT_RE = /^\d+(?:\.\d+)?%$/;

/** True for an `after:` or `before:` element that is an offset, not a reference. */
export function isBreakOffset(value: string): boolean {
    return BREAK_DURATION_RE.test(value) || BREAK_PERCENT_RE.test(value);
}

export function isBreakKey(key: string): key is BreakKey {
    return (BREAK_KEYS as readonly string[]).includes(key);
}
