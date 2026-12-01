// Marker-row geometry shared across the marker stack: anchors,
// milestones, and the roadmap-level row packer all read from here so a
// font, gap, or row-height change flows from one place.
//
// Two row-band types live in this file:
//
//   - `MARKER_ROW_PITCH_PX` (26 px): height of a single marker row in
//     the timeline header. The marker band stacks N rows tall when
//     anchors and milestones can't fit on a single row without colliding.
//   - The bare `13` (= PITCH / 2) midpoint that used to sprinkle
//     the roadmap composition code is derived from this constant — bumping the
//     pitch automatically re-centers labels.
//
// Diamond + label box dimensions are reused by every marker (anchor +
// milestone), and the `MARKER_BOLD_WIDTH_FACTOR` corrects the
// pessimistic 0.58 em width estimate for bold milestone labels.

import { ENTITY_ICON_GAP_PX } from '../entity-icon.js';
import { type FootnoteRun, footnoteRun } from '../footnote-run.js';
import type { AuthoredStyle } from '../types.js';

/** Height (px) of a single marker row in the timeline header band. */
export const MARKER_ROW_PITCH_PX = 26;

/**
 * Vertical center offset of a marker row from the top of its band.
 * Always half of `MARKER_ROW_PITCH_PX` — exposed as a derived constant
 * so call sites read as "row 0 center" instead of magic `13`.
 */
export const MARKER_ROW_CENTER_OFFSET_PX = MARKER_ROW_PITCH_PX / 2;

/** Half-width of the diamond glyph drawn at every marker's centerX. */
export const MARKER_DIAMOND_RADIUS_PX = 6;

/** Horizontal gap between the diamond's edge and its label box. */
export const MARKER_LABEL_GAP_PX = 6;

/** Height of the label box (one line of marker label text). */
export const MARKER_LABEL_HEIGHT_PX = 12;

/**
 * Width-estimate surcharge for bold sans-serif marker labels (milestone
 * titles). `estimateTextWidth` is intentionally pessimistic at ~0.58
 * em/char so this small surcharge keeps overlap detection on the safe
 * side without overshooting layout space.
 */
export const MARKER_BOLD_WIDTH_FACTOR = 1.05;

/**
 * Whether a marker's label is measured wide (`MARKER_BOLD_WIDTH_FACTOR`): a
 * milestone's label is semibold unless its style sets `weight`, an anchor's
 * regular unless its style sets `weight:bold`, and a `font:mono` label is
 * wide either way (mono draws past the regular sans estimate too).
 */
export function markerLabelBold(
    isMilestone: boolean,
    authored: AuthoredStyle | undefined,
): boolean {
    if (authored?.font === 'mono') return true;
    const weight = authored?.weight;
    return weight === undefined ? isMilestone : weight === 'bold';
}

/** Size (px) of an anchor's or milestone's `icon:`, between its diamond and
 *  its label: one em of the 10 px label. */
export const MARKER_LABEL_ICON_PX = 10;

/**
 * The width (px) a marker's `icon:` adds to its label, gap included, as an
 * entry field (`MarkerEntity.iconWidth`); empty when its style sets none,
 * so an entry keeps its exact shape.
 */
export function markerIconEntry(authored: AuthoredStyle | undefined): { iconWidth?: number } {
    const icon = authored?.icon;
    return icon === undefined || icon === '' || icon === 'none'
        ? {}
        : { iconWidth: MARKER_LABEL_ICON_PX + ENTITY_ICON_GAP_PX };
}

/** Font size (px) of a marker's footnote run, a superscript after its label. */
export const MARKER_FOOTNOTE_FONT_SIZE_PX = 8;

/** Gap (px) between a marker's label text and its footnote run. */
export const MARKER_FOOTNOTE_GAP_PX = 2;

/** How far (px) the footnote run's baseline sits above the marker's centre
 *  (the label's sits 4 px below it), so it reads as a superscript. */
export const MARKER_FOOTNOTE_BASELINE_ABOVE_CENTER_PX = 1;

/**
 * An anchor's or milestone's footnote run (`"1,3"`, `footnoteRunText`;
 * the label box makes room for it); undefined without footnotes.
 */
export function markerFootnoteRun(numbers: readonly number[]): FootnoteRun | undefined {
    return footnoteRun(numbers, MARKER_FOOTNOTE_FONT_SIZE_PX);
}

/** What a footnote run adds to a marker's label box: the gap and its width. */
export function markerFootnoteReservePx(run: { width: number } | undefined): number {
    return run ? MARKER_FOOTNOTE_GAP_PX + run.width : 0;
}
