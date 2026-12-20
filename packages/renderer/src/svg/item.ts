// The item layer: a work item's bar, hatch overlay, progress strip, status dot,
// inline date pins, caption (title and meta line, inside or spilled), footnote
// indicators, link icon, overflow tail and label chips, plus the capacity suffix
// and inline date pins that lanes and containers reuse.

import type { InlineDatePin, PositionedCapacity, PositionedItem, Theme } from '@nowline/layout';
import {
    CORNER_RADIUS_PX,
    drawnShadow,
    ENTITY_ICON_GAP_PX,
    ITEM_CAPTION_META_FONT_SIZE_PX,
    ITEM_CAPTION_SPILL_GAP_PX,
    ITEM_CAPTION_TITLE_BASELINE_OFFSET_PX,
    ITEM_CAPTION_TITLE_FONT_SIZE_PX,
    ITEM_CAPTION_TITLE_LINE_HEIGHT_PX,
    ITEM_DECORATION_SPILL_GAP_PX,
    ITEM_FOOTNOTE_INDICATOR_BASELINE_OFFSET_PX,
    ITEM_FOOTNOTE_INDICATOR_FONT_SIZE_PX,
    ITEM_LINK_ICON_INSET_PX,
    ITEM_LINK_ICON_TILE_SIZE_PX,
    ITEM_META_ICON_SIZE_PX,
    ITEM_STATUS_DOT_INSET_RIGHT_PX,
    ITEM_STATUS_DOT_INSET_TOP_PX,
    ITEM_STATUS_DOT_RADIUS_PX,
    ITEM_STATUS_ICON_SIZE_PX,
    ITEM_TITLE_ICON_SIZE_PX,
    itemCaptionInsetX,
    itemCaptionMetaBaselineOffset,
    itemFootnoteInsetRightPx,
    LABEL_CHIP_ICON_GAP_PX,
    LABEL_CHIP_ICON_PX,
    META_SUFFIX_DX_EM,
    PROGRESS_STRIP_HEIGHT_PX,
    TEXT_SIZE_PX,
} from '@nowline/layout';
import { type FootnoteInks, footnoteRunMarkup, metaTextMarkup } from './authored.js';
import { openFrame, openRect } from './cut-shapes.js';
import { entityIconMarkup, iconInk, iconTopForBaseline } from './entity-icon.js';
import { BUILTIN_ICON_SVG, CAPACITY_ICON_SVG } from './icons.js';
import { linkAnchor, linkTileMarkup } from './link-tile.js';
import { cutAttr, fontAttrs, rectFrame, stretchFrame } from './primitives.js';
import type { FontFamilies, RenderOptions } from './render.js';
import { type ShadowSink, shadowGroup, shadowSink } from './shadow.js';
import { hatchOverlay } from './waves.js';
import { escAttr, escText, num, tag, textTag } from './xml.js';

/**
 * A built-in capacity icon's x: the run start plus layout's
 * `iconDxTerms`, added one at a time in order so the double is the same
 * as summing the widths onto x in turn.
 */
function iconXFrom(x0: number, capacity: PositionedCapacity): number {
    let x = x0;
    for (const term of capacity.iconDxTerms ?? []) x += term;
    return x;
}

/**
 * Paint an item / lane capacity suffix starting at `(x0, baselineY)`. The
 * capacity model arrives pre-resolved from layout (`PositionedCapacity`):
 * `text` is the formatted number, `icon` is either `null` (no glyph), a
 * built-in name, or an inline literal string, and `iconDxTerms` places a
 * built-in SVG icon.
 *
 * Three rendering paths:
 *
 *   1. `icon === null` (the resolved `capacity-icon` was `'none'`): paint
 *      the bare number as a single `<text>` node.
 *   2. `icon.kind === 'builtin'` and `name === 'multiplier'`: paint
 *      `5×` as a single `<text>` node — the multiplication sign is a
 *      typographic operator with consistent rendering across system
 *      fonts and built-in side bearing, so no `<tspan dx>` separator.
 *   3. `icon.kind === 'builtin'` and `name` ∈ {person, people, points,
 *      time}: paint the number as `<text>`, then drop the curated SVG
 *      icon at `x0` plus `iconDxTerms` (layout's `capacityIconDxTerms`:
 *      the number's estimated width and a `0.25em` gap, sized to one em). The
 *      icon's `style="color:..."` propagates through the
 *      `currentColor`-bound paths in the icon library.
 *   4. `icon.kind === 'literal'` (inline Unicode literal or
 *      dereferenced custom `symbol`): paint number + glyph in a single
 *      `<text>`, with a `<tspan dx="0.1em">` separator before the
 *      glyph payload.
 *
 * The number always starts the run at `x0`: an item with meta text paints
 * its suffix through `renderItemMetaLine` instead.
 */
export function renderCapacitySuffix(
    capacity: PositionedCapacity,
    x0: number,
    baselineY: number,
    fontSize: number,
    fontFamily: string,
    color: string,
): string {
    const numberX = x0;
    const { text: numberStr, icon } = capacity;
    const baseAttrs = {
        'font-family': fontFamily,
        'font-size': fontSize,
        fill: color,
    } as const;

    if (!icon) {
        return textTag({ x: num(numberX), y: num(baselineY), ...baseAttrs }, numberStr);
    }

    if (icon.kind === 'builtin' && icon.name === 'multiplier') {
        return textTag({ x: num(numberX), y: num(baselineY), ...baseAttrs }, `${numberStr}\u00D7`);
    }

    if (icon.kind === 'builtin') {
        const def = CAPACITY_ICON_SVG[icon.name];
        // Render `<text>5</text>` followed by the curated SVG icon. The
        // icon sits at one font-em wide and tall, where layout placed it
        // past the number. Vertical positioning lifts the icon so its
        // visual center sits on the text x-height
        // (`baselineY - fontSize * 0.85`); this matches how Lucide-style
        // outline icons read in inline text.
        const numberSvg = textTag({ x: num(numberX), y: num(baselineY), ...baseAttrs }, numberStr);
        const iconSize = fontSize;
        const iconX = iconXFrom(x0, capacity);
        const iconY = baselineY - fontSize * 0.85;
        const iconSvg = `<svg x="${num(iconX)}" y="${num(iconY)}" width="${num(iconSize)}" height="${num(iconSize)}" viewBox="${def.viewBox}" style="color:${escAttr(color)}" aria-hidden="true">${def.body}</svg>`;
        return numberSvg + iconSvg;
    }

    // Literal glyph (inline Unicode literal or dereferenced custom glyph).
    // Single <text> node with the number + a tspan-separated glyph.
    const dx = num(fontSize * 0.1);
    return (
        `<text x="${num(numberX)}" y="${num(baselineY)}" font-family="${escAttr(fontFamily)}"` +
        ` font-size="${fontSize}" fill="${escAttr(color)}">` +
        `${escText(numberStr)}<tspan dx="${dx}">${escText(icon.text)}</tspan>` +
        '</text>'
    );
}

/**
 * Paint the item meta line (metaText plus optional capacity suffix) as
 * a single SVG fragment. Call sites used to emit metaText and the
 * suffix as two unrelated `<text>` nodes whose horizontal offsets came
 * from `estimateTextWidth` — fine for short metas like `2w`, but
 * the per-character estimate over-reserves for longer captions like
 * `L 1w — 1w left`, leaving a visible gap before `2×`.
 *
 * The fix flows the suffix INSIDE the same `<text>` element via
 * `<tspan dx>` whenever the suffix is pure inline text (multiplier,
 * literal glyph, or no glyph). Browsers compute the dx anchor relative
 * to the previously rendered glyph so the gap matches the spec
 * regardless of how wide metaText actually rendered.
 *
 * Built-in SVG icons (person/people/points/time) still need an `<svg>`
 * sibling outside `<text>`, so their number leaves the flow too: layout's
 * `capacity.iconDxTerms` (from `capacityIconDxTerms`) place both the number
 * and the icon, inside the suffix's spill reservation.
 */
function renderItemMetaLine(opts: {
    metaText: string | undefined;
    /** `metaText`'s inner markup: escaped, with a styled run per `<tspan>`. */
    metaMarkup: string;
    /**
     * Where the meta text ends, when it ends in an icon-only token
     * (`metaIconOnlyEndX`): a text suffix starts there instead of flowing.
     */
    metaEndX?: number;
    capacity: PositionedCapacity | null;
    x: number;
    baselineY: number;
    fontSize: number;
    fontFamily: string;
    color: string;
}): string {
    const { metaText, metaMarkup, metaEndX, capacity, x, baselineY, fontSize, fontFamily, color } =
        opts;
    if (metaText === undefined && !capacity) return '';
    const baseAttrs = {
        'font-family': fontFamily,
        'font-size': fontSize,
        fill: color,
    } as const;
    if (!capacity) {
        return tag('text', { x: num(x), y: num(baselineY), ...baseAttrs }, metaMarkup);
    }
    if (metaText === undefined) {
        return renderCapacitySuffix(capacity, x, baselineY, fontSize, fontFamily, color);
    }
    const sepDx = num(fontSize * META_SUFFIX_DX_EM);
    // After an icon-only token the suffix cannot flow on from the text, so
    // it starts past the icon, at the same separator.
    const sepAttr =
        metaEndX === undefined
            ? `dx="${sepDx}"`
            : `x="${num(metaEndX + fontSize * META_SUFFIX_DX_EM)}"`;
    const openText =
        `<text x="${num(x)}" y="${num(baselineY)}" font-family="${escAttr(fontFamily)}"` +
        ` font-size="${fontSize}" fill="${escAttr(color)}">`;
    const { text: numberStr, icon } = capacity;
    if (!icon) {
        return `${openText}${metaMarkup}<tspan ${sepAttr}>${escText(numberStr)}</tspan></text>`;
    }
    if (icon.kind === 'builtin' && icon.name === 'multiplier') {
        return (
            openText +
            metaMarkup +
            `<tspan ${sepAttr}>${escText(numberStr)}\u00D7</tspan>` +
            '</text>'
        );
    }
    if (icon.kind === 'literal') {
        const glyphDx = num(fontSize * 0.1);
        return (
            openText +
            metaMarkup +
            `<tspan ${sepAttr}>${escText(numberStr)}</tspan>` +
            `<tspan dx="${glyphDx}">${escText(icon.text)}</tspan>` +
            '</text>'
        );
    }
    // Built-in SVG icon: the number is NOT flowed after metaText, because
    // the icon's x can only come from layout's estimates; a number drawn
    // after the real metaText sits wherever the font put it, and the icon
    // landed on it. Paint metaText, then the number and the icon both where
    // layout's `iconDxTerms` place them, so they agree as on a lane badge.
    const terms = capacity.iconDxTerms ?? [];
    let numberX = x;
    for (const term of terms.slice(0, 2)) numberX += term;
    const def = CAPACITY_ICON_SVG[icon.name];
    const iconSize = fontSize;
    const iconX = iconXFrom(x, capacity);
    const iconY = baselineY - fontSize * 0.85;
    const textPart =
        openText +
        metaMarkup +
        '</text>' +
        textTag({ x: num(numberX), y: num(baselineY), ...baseAttrs }, numberStr);
    const iconPart = `<svg x="${num(iconX)}" y="${num(iconY)}" width="${num(iconSize)}" height="${num(iconSize)}" viewBox="${def.viewBox}" style="color:${escAttr(color)}" aria-hidden="true">${def.body}</svg>`;
    return textPart + iconPart;
}

/**
 * Paint one inline-date pin (`after:DATE` / `before:DATE`) as a small
 * `calendar` glyph from the curated icon library. Wrapped in a `<g>`
 * carrying `<title>YYYY-MM-DD</title>` so browsers surface the date as
 * a native hover tooltip; non-interactive exports (PDF / PNG) still
 * carry the date in the title text. Z-order: above the bar fill,
 * alongside status dot and footnote indicators, below dependency
 * arrowheads.
 *
 * Shared by item, group, and parallel render paths so the visual is
 * identical across every entity type.
 */
function renderInlineDatePin(pin: InlineDatePin, color: string): string {
    const def = BUILTIN_ICON_SVG.calendar;
    const inner =
        `<svg x="${num(pin.glyphTopLeft.x)}" y="${num(pin.glyphTopLeft.y)}"` +
        ` width="${num(pin.glyphSize)}" height="${num(pin.glyphSize)}"` +
        ` viewBox="${def.viewBox}" style="color:${escAttr(color)}" aria-hidden="true">${def.body}</svg>`;
    const titleEl = `<title>${escText(pin.isoDate)}</title>`;
    return tag(
        'g',
        {
            'data-layer': 'inline-date-pin',
            'data-side': pin.side,
            'data-date': pin.isoDate,
            'data-spilled': pin.spilled ? 'true' : null,
        },
        titleEl + inner,
    );
}

export function renderInlineDatePins(pins: InlineDatePin[] | undefined, color: string): string {
    if (!pins || pins.length === 0) return '';
    return pins.map((pin) => renderInlineDatePin(pin, color)).join('');
}

export function hasAfterPin(pins: InlineDatePin[] | undefined): boolean {
    return pins?.some((pin) => pin.side === 'after') ?? false;
}

/**
 * The bar's hover tooltip: the full title when the caption cap at the
 * chart's end truncated it (specs/rendering.md § "Caption cap at the
 * chart's end"), then background work's line (specs/waves.md §9.3).
 */
function renderItemTooltip(i: PositionedItem): string {
    const tooltipLines: string[] = [];
    if (i.titleTruncated) tooltipLines.push(i.title);
    if (i.waveTooltip !== undefined) tooltipLines.push(i.waveTooltip);
    // One line per gap of an item with breaks (specs/break.md §7).
    if (i.pauseTooltips) tooltipLines.push(...i.pauseTooltips);
    if (tooltipLines.length > 0) return `<title>${escText(tooltipLines.join('\n'))}</title>`;
    return '';
}

/**
 * The bar of an item with a real gap, one per stretch (specs/break.md §7):
 * the item's height, fill, border, shadow and hatch on each, the outer ends
 * rounded and each side that faces a gap square; then the dotted connector
 * along the bottom edge across each gap, in the border's colour and width.
 */
function renderStretchedBar(
    i: PositionedItem,
    stretches: Array<{ x: number; width: number }>,
    idPrefix: string,
    shadow: ShadowSink | null,
): string {
    const parts: string[] = [];
    const hatched = i.waveRole === 'background' && i.waveHatch;
    const last = stretches.length - 1;
    const bottom = i.box.y + i.box.height;
    stretches.forEach((s, k) => {
        // A render cut at a date opens the first stretch on the left and the
        // last on the right.
        const open = {
            left: i.cutLeft !== undefined && i.leadGapFromX === undefined && k === 0,
            right: i.cutRight !== undefined && i.trailGapToX === undefined && k === last,
        };
        const ends = { left: k === 0 && !open.left, right: k === last && !open.right };
        parts.push(
            open.left || open.right
                ? openFrame(
                      s.x,
                      i.box.y,
                      s.width,
                      i.box.height,
                      i.style,
                      open,
                      { left: k === 0, right: k === last },
                      shadow,
                  )
                : stretchFrame(s.x, i.box.y, s.width, i.box.height, i.style, ends, shadow),
        );
        if (hatched && i.waveHatch) {
            const box = { x: s.x, y: i.box.y, width: s.width, height: i.box.height };
            parts.push(hatchOverlay(box, i.style, i.waveHatch, idPrefix, ends));
        }
    });
    if (i.leadGapFromX !== undefined) parts.push(gapLine(i, i.leadGapFromX, stretches[0].x));
    if (i.trailGapToX !== undefined) {
        const end = stretches[last];
        parts.push(gapLine(i, end.x + end.width, i.trailGapToX));
    }
    for (let k = 0; k < last; k += 1) {
        parts.push(
            tag('line', {
                x1: num(stretches[k].x + stretches[k].width),
                y1: num(bottom),
                x2: num(stretches[k + 1].x),
                y2: num(bottom),
                stroke: i.style.fg,
                'stroke-width': 1,
                'stroke-dasharray': '1 3',
                'data-layer': 'break-connector',
            }),
        );
    }
    return parts.join('');
}

/**
 * The dotted line of a break's gap a bound lands in: from the start bound's
 * cut to the first visible stretch (specs/render-from.md D9), or from the
 * last visible stretch to the end bound's cut (specs/render-cutoff.md).
 */
function gapLine(i: PositionedItem, fromX: number, toX: number): string {
    // A cut on the day a stretch ends leaves no gap to draw.
    if (toX - fromX < 0.01) return '';
    const y = i.box.y + i.box.height;
    return tag('line', {
        x1: num(fromX),
        y1: num(y),
        x2: num(toX),
        y2: num(y),
        stroke: i.style.fg,
        'stroke-width': 1,
        'stroke-dasharray': '1 3',
        'data-layer': 'break-connector',
    });
}

/** The bar rect, plus background work's hatch overlay when the item is one. */
function renderItemBar(i: PositionedItem, idPrefix: string, shadow: ShadowSink | null): string {
    if (i.stretches) return renderStretchedBar(i, i.stretches, idPrefix, shadow);
    const parts: string[] = [];
    const open = {
        left: i.cutLeft !== undefined && i.leadGapFromX === undefined,
        right: i.cutRight !== undefined && i.trailGapToX === undefined,
    };
    const cut = open.left || open.right;
    if (i.leadGapFromX !== undefined) parts.push(gapLine(i, i.leadGapFromX, i.box.x));
    parts.push(
        cut
            ? openFrame(
                  i.box.x,
                  i.box.y,
                  i.box.width,
                  i.box.height,
                  i.style,
                  open,
                  { left: true, right: true },
                  shadow,
              )
            : rectFrame(i.box.x, i.box.y, i.box.width, i.box.height, i.style, shadow),
    );
    if (i.trailGapToX !== undefined) parts.push(gapLine(i, i.box.x + i.box.width, i.trailGapToX));
    // Background work's hatch overlay: a second rect right after the bar
    // rect (which stays the item group's first <rect>), under the progress
    // strip, the status dot and the text.
    if (i.waveRole === 'background' && i.waveHatch) {
        parts.push(
            hatchOverlay(
                i.box,
                i.style,
                i.waveHatch,
                idPrefix,
                cut ? { left: !open.left, right: !open.right } : undefined,
            ),
        );
    }
    return parts.join('');
}

/**
 * Bottom progress strip along the bottom edge. Height comes from
 * `PROGRESS_STRIP_HEIGHT_PX` so layout's chip placement and the
 * milestone slack-arrow attach Y stay in sync if it's ever bumped.
 */
function renderItemProgress(i: PositionedItem): string {
    // A bar the cut clipped measures its progress against the bar it was
    // before the cut (from its true start when it was cut on the left), then
    // clips the strip at the box.
    const cutX = i.cutRight ? i.box.x + i.box.width : undefined;
    const cutLeftX = i.cutLeft ? i.box.x : undefined;
    const stretches = i.cutLeft?.stretches ?? i.cutRight?.stretches ?? i.stretches;
    /** A strip `[x, x + width]` clipped at the left cut; null when nothing of it is left. */
    const clipLeft = (x: number, width: number): { x: number; width: number } | null => {
        if (cutLeftX === undefined || x >= cutLeftX) return { x, width };
        const w = x + width - cutLeftX;
        return w > 0 ? { x: cutLeftX, width: w } : null;
    };
    if (stretches && i.progressFraction > 0) {
        // Progress is a share of the item's WORK. The fill runs through the
        // stretches in order, each by the share of its own work it covers, so
        // a stretch's painted width (a spanned weekend under `non-working:show`,
        // the 1 px minimum) never changes how far the fill reaches. A finished
        // item fills every stretch (specs/break.md §7).
        const y = i.box.y + i.box.height - PROGRESS_STRIP_HEIGHT_PX;
        const totalWork = stretches.reduce((sum, s) => sum + s.work, 0);
        const done = i.progressFraction >= 1;
        let left = done ? totalWork : Math.max(0, totalWork * i.progressFraction);
        const strips: string[] = [];
        for (const s of stretches) {
            if (!done && left <= 0) break;
            // A stretch with no work (zero-work item) fills whole only when done.
            const share = done || s.work <= 0 ? 1 : Math.min(1, left / s.work);
            left -= s.work;
            const width =
                cutX === undefined ? s.width * share : Math.min(s.width * share, cutX - s.x);
            if (width <= 0) continue;
            const strip = clipLeft(s.x, width);
            if (!strip) continue;
            strips.push(
                tag('rect', {
                    x: num(strip.x),
                    y: num(y),
                    width: num(strip.width),
                    height: PROGRESS_STRIP_HEIGHT_PX,
                    fill: i.style.fg,
                    opacity: 0.55,
                }),
            );
        }
        return strips.join('');
    }
    if (i.progressFraction > 0) {
        // The bar's true extent: `cutLeft` keeps its start as well as its width.
        const trueX = i.cutLeft?.x ?? i.box.x;
        const trueWidth = (i.cutLeft ?? i.cutRight)?.width ?? i.box.width;
        const pw = Math.max(0, Math.min(i.box.width, trueWidth * i.progressFraction));
        const strip =
            i.cutLeft === undefined
                ? { x: i.box.x, width: pw }
                : clipLeft(trueX, trueWidth * i.progressFraction);
        if (!strip) return '';
        const width =
            i.cutLeft === undefined ? pw : Math.min(strip.width, i.box.x + i.box.width - strip.x);
        if (width <= 0) return '';
        return tag('rect', {
            x: num(strip.x),
            y: num(i.box.y + i.box.height - PROGRESS_STRIP_HEIGHT_PX),
            width: num(width),
            height: PROGRESS_STRIP_HEIGHT_PX,
            fill: i.style.fg,
            opacity: 0.55,
        });
    }
    return '';
}

/**
 * The bar the in-bar caption and decorations sit in: the item's box, or the
 * first stretch of an item with a gap (specs/break.md §6).
 */
function captionBar(i: PositionedItem): { x: number; width: number } {
    return i.stretches ? i.stretches[0] : i.box;
}

function captionBarRightX(i: PositionedItem): number {
    const bar = captionBar(i);
    return bar.x + bar.width;
}

function renderItemStatusDot(i: PositionedItem, fonts: FontFamilies): string {
    // Status-dot color — layout resolves it from the bar bg's relative
    // luminance and the item's status (`statusDotColor`, layout's
    // `status-dot.ts`), so the dot reads on pale and dark bars alike.
    //
    // Status dot — upper-right inset inside the bar, OR pushed into
    // the spill column when the bar is too narrow to host the dot's
    // full inset (`dotSpills`). Layout pre-computes `dotSpillCx` for
    // the spilled case so the renderer stays geometry-dumb.
    const dotCx =
        i.dotSpills && i.dotSpillCx !== null
            ? i.dotSpillCx
            : captionBarRightX(i) - ITEM_STATUS_DOT_INSET_RIGHT_PX;
    const dotCy = i.box.y + ITEM_STATUS_DOT_INSET_TOP_PX;
    // A status's `icon:` takes the dot's place, centred on it, in its colour.
    if (i.statusIcon) {
        const half = ITEM_STATUS_ICON_SIZE_PX / 2;
        return entityIconMarkup(
            i.statusIcon,
            dotCx - half,
            dotCy - half,
            ITEM_STATUS_ICON_SIZE_PX,
            i.statusDotColor,
            fonts.sans,
        );
    }
    return tag('circle', {
        cx: num(dotCx),
        cy: num(dotCy),
        r: ITEM_STATUS_DOT_RADIUS_PX,
        fill: i.statusDotColor,
    });
}

/**
 * Where the title and meta lines start. Title + meta are an atomic caption.
 * When `textSpills` is set the layout has already bumped the next item to a
 * fresh row, so we draw both lines BESIDE the bar (just past its right edge,
 * stacked) at the same vertical positions they would occupy inside. When
 * they fit, both go inside at the bar's left padding.
 *
 * The spilled-decoration cluster reads `[bar] [icon?] [title]
 * [footnote?] [dot?]` — the only decoration to the LEFT of the
 * title is the link icon (the icon→title affordance must stay
 * adjacent). The dot trails the title to mirror its in-bar
 * upper-right position; the footnote walks alongside the title
 * (between title and dot) just like its in-bar `text-anchor: end`
 * placement at the upper-right.
 */
function itemCaptionX(i: PositionedItem, options: RenderOptions): number {
    // A caption the cut slices stays where the uncut render draws it.
    if (i.captionCut?.textX !== undefined) return i.captionCut.textX;
    let captionX: number;

    if (i.textSpills) {
        // A caption spilled into the first gap hangs from the first stretch,
        // every other spill from the bar's right edge (specs/break.md §6).
        const barRight = i.captionPlacement === 'gap' ? captionBarRightX(i) : i.box.x + i.box.width;
        captionX = barRight + ITEM_CAPTION_SPILL_GAP_PX;
        if (i.iconSpills) {
            captionX += ITEM_LINK_ICON_TILE_SIZE_PX + ITEM_DECORATION_SPILL_GAP_PX;
        }
    } else {
        // Same inset layout used to size the wrap: 12px, 24px past a
        // link-icon tile (spanning `box.x + 6 .. box.x + 20`), and past an
        // in-bar `after:` glyph too (22px, or 40px beside the link tile).
        // `linkIcon` is the string 'none' (truthy) for an item without a
        // `link:`, and `noLinks` omits the tile entirely, so only indent
        // for the tile when it is really drawn. An icon that spilled out
        // of the bar forces the caption to spill too, so that case never
        // reaches here.
        const hasLink = !!i.linkIcon && i.linkIcon !== 'none';
        const afterPin = i.inlineDatePins?.find((p) => p.side === 'after' && !p.spilled);
        // Layout placed an `after:` glyph beside the link tile whether or
        // not `noLinks` hides it, so the glyph's clearance keys off the
        // `link:` itself rather than off the tile being drawn.
        const insetX = afterPin
            ? itemCaptionInsetX(hasLink, { barWidth: captionBar(i).width })
            : itemCaptionInsetX(!options.noLinks && hasLink && !i.iconSpills);
        captionX = i.box.x + insetX;
    }
    return captionX;
}

/**
 * The icons of the meta line's tokens (a size's, person's or team's
 * `icon:`), where layout placed them (`MetaRun.iconX`), each in its token's
 * colour or the meta line's when the token hides its text.
 */
function renderItemMetaIcons(
    i: PositionedItem,
    captionX: number,
    baselineY: number,
    metaColor: string,
    fonts: FontFamilies,
): string {
    const parts: string[] = [];
    for (const run of i.metaRuns ?? []) {
        if (!run.icon || run.iconX === undefined) continue;
        // A spilled meta line takes the theme's colour, as its text does.
        const ink = i.textSpills ? metaColor : iconInk(run.style?.text, metaColor);
        parts.push(
            entityIconMarkup(
                run.icon,
                captionX + run.iconX,
                iconTopForBaseline(baselineY, ITEM_META_ICON_SIZE_PX),
                ITEM_META_ICON_SIZE_PX,
                ink,
                fonts[i.style.font],
            ),
        );
    }
    return parts.join('');
}

/**
 * Where the meta line ends when its last run is a token that shows only
 * its icon: past the icon, so a capacity suffix clears it. Undefined
 * otherwise, when the suffix flows on after the text.
 */
function metaIconOnlyEndX(i: PositionedItem, captionX: number): number | undefined {
    const last = i.metaRuns?.[i.metaRuns.length - 1];
    if (!last?.icon || last.text !== '' || last.iconX === undefined) return undefined;
    return captionX + last.iconX + ITEM_META_ICON_SIZE_PX;
}

/** The title lines and the meta line (with its capacity suffix). */
function renderItemCaption(
    i: PositionedItem,
    captionX: number,
    palette: Theme,
    fonts: FontFamilies,
): string {
    const parts: string[] = [];

    // When the caption spills outside the bar it renders on the
    // chart / group bg instead of the bar fill — `i.style.text` is
    // resolved against the bar (e.g. `enterprise-style` propagates
    // `text:white` from a label and audit-log's title becomes
    // white-on-blue inside, but white-on-peach when spilled onto
    // the orange-tinted audit-track group). Use the theme's
    // default item text color (always tuned for chart bg) when
    // text spills, and the per-bar color when it stays inside.
    const captionInsideTextColor = i.style.text;
    const captionOutsideTextColor = palette.entities.item.text;
    const titleColor = i.textSpills ? captionOutsideTextColor : captionInsideTextColor;
    const metaColor = i.textSpills ? captionOutsideTextColor : i.style.fg;
    // A title that auto-wrapped inside the bar, or that carries explicit
    // `\n` breaks (in-bar or spilled), arrives pre-split in `titleLines`;
    // paint one `<text>` per line at the same baselines either way, the
    // same pattern as the header card, with the meta line below the last
    // one. Everything else (a single-line title) is just `[title]`. A blank
    // line between two explicit breaks keeps its baseline slot but paints
    // nothing.
    const titleLines = i.titleLines ?? (i.title ? [i.title] : []);
    // The item's `icon:` leads the title's first line like an emoji and a
    // space: line 1 starts past it, every other line and the meta line at
    // the caption's x. A first line of `''` is the icon alone. It takes the
    // title's colour, or the theme's when `text:none` hides the title.
    const titleBaselineY = i.box.y + ITEM_CAPTION_TITLE_BASELINE_OFFSET_PX;
    const titleLeadX = i.icon ? ITEM_TITLE_ICON_SIZE_PX + ENTITY_ICON_GAP_PX : 0;
    if (i.icon) {
        parts.push(
            entityIconMarkup(
                i.icon,
                captionX,
                iconTopForBaseline(titleBaselineY, ITEM_TITLE_ICON_SIZE_PX),
                ITEM_TITLE_ICON_SIZE_PX,
                iconInk(titleColor, captionOutsideTextColor),
                fonts[i.style.font],
            ),
        );
    }
    titleLines.forEach((line, n) => {
        if (line === '') return;
        parts.push(
            textTag(
                {
                    x: num(n === 0 ? captionX + titleLeadX : captionX),
                    y: num(
                        i.box.y +
                            ITEM_CAPTION_TITLE_BASELINE_OFFSET_PX +
                            n * ITEM_CAPTION_TITLE_LINE_HEIGHT_PX,
                    ),
                    'font-family': fonts[i.style.font],
                    'font-size': ITEM_CAPTION_TITLE_FONT_SIZE_PX,
                    'font-weight': 600,
                    fill: titleColor,
                },
                line,
            ),
        );
    });
    // Meta line and capacity suffix render as a unified SVG fragment.
    // For pure-text suffixes (multiplier, literal glyph, no glyph) the
    // unified path emits a single `<text>` element with `<tspan dx>`
    // for the gap so the suffix hugs the metaText regardless of how
    // wide it actually rendered. Built-in SVG icon glyphs emit their
    // number and a sibling `<svg>` where layout placed them. See
    // `renderItemMetaLine` for the full case-by-case.
    if (i.metaText !== undefined || i.capacity) {
        const metaBaselineY = i.box.y + itemCaptionMetaBaselineOffset(titleLines.length);
        parts.push(
            renderItemMetaLine({
                metaText: i.metaText,
                metaMarkup:
                    i.metaText !== undefined
                        ? metaTextMarkup(i.metaText, i.metaRuns, fonts, captionX)
                        : '',
                metaEndX: metaIconOnlyEndX(i, captionX),
                capacity: i.capacity,
                x: captionX,
                baselineY: metaBaselineY,
                fontSize: ITEM_CAPTION_META_FONT_SIZE_PX,
                fontFamily: fonts[i.style.font],
                color: metaColor,
            }),
        );
        parts.push(renderItemMetaIcons(i, captionX, metaBaselineY, metaColor, fonts));
    }
    return parts.join('');
}

/** The footnote run, in the bar or spilled beside it. */
function renderItemFootnoteIndicators(
    i: PositionedItem,
    palette: Theme,
    fonts: FontFamilies,
    inks: FootnoteInks,
): string {
    // One run of text (`"4,12"`, or `"1,2,+"` past three), as layout chose
    // it (`itemFootnoteRun`). Two render modes:
    //   - In-bar (default): right-anchored
    //     `itemFootnoteInsetRightPx` from the bar's right edge, left of the
    //     status dot, or in its place with `hide:status`. It sits on the bar fill, so it
    //     uses the bar's resolved text color for contrast (a hardcoded red
    //     got lost on saturated mid-tone bars from `bg:blue` labels). The
    //     "footnote = red" attention cue lives on the footnote PANEL's red
    //     number column at the bottom of the chart where red reads cleanly
    //     against white.
    //   - Spilled: start-anchored at `footnoteSpillStartX` in the column
    //     right of the bar, on the chart bg, so it uses the chart-tuned
    //     default text color (same as spilled captions).
    const text = i.footnoteText;
    if (!text) return '';
    const footnoteY = i.box.y + ITEM_FOOTNOTE_INDICATOR_BASELINE_OFFSET_PX;
    const spilled = i.footnoteSpills && i.footnoteSpillStartX !== null;
    return tag(
        'text',
        {
            x: num(
                spilled
                    ? (i.footnoteSpillStartX ?? 0)
                    : captionBarRightX(i) - itemFootnoteInsetRightPx(!i.statusHidden),
            ),
            y: num(footnoteY),
            'font-family': fonts.sans,
            'font-size': ITEM_FOOTNOTE_INDICATOR_FONT_SIZE_PX,
            'font-weight': 700,
            fill: spilled ? palette.entities.item.text : i.style.text,
            'text-anchor': spilled ? null : 'end',
        },
        footnoteRunMarkup(text, inks),
    );
}

function renderItemLinkIcon(i: PositionedItem, options: RenderOptions, palette: Theme): string {
    const parts: string[] = [];

    // Link icon — colored tile + white external-link glyph. Default
    // position is the bar's UPPER-LEFT corner; on a bar too narrow
    // to host both the icon and the status-dot column with a gap
    // between them, the icon spills out to the right of the bar
    // (in front of the spilled title) so the icon→title affordance
    // stays intact. The glyph is the same outbound-arrow ↗ for
    // every link kind (linear / github / jira / generic) — they
    // only differ in tile color. The include FILE-LEVEL region
    // (`include "./other.nowline"`) uses a separate stacked-sheets
    // glyph rendered by `renderIncludeRegion`, distinct from this
    // item-level link icon.
    if (!options.noLinks && i.linkIcon && i.linkIcon !== 'none') {
        const tileX =
            i.iconSpills && i.iconSpillX !== null
                ? i.iconSpillX
                : i.box.x + ITEM_LINK_ICON_INSET_PX;
        const tileY = i.box.y + ITEM_LINK_ICON_INSET_PX;
        parts.push(linkAnchor(i.linkHref, linkTileMarkup(tileX, tileY, i.linkIcon, palette)));
    }
    return parts.join('');
}

function renderItemOverflowTail(i: PositionedItem, palette: Theme, fonts: FontFamilies): string {
    const parts: string[] = [];

    // Overflow tail — red fill + stroke + caption.
    if (i.hasOverflow && i.overflowBox) {
        const tailFill = palette.item.overflowTailFill;
        const tailStroke = palette.item.overflowTailStroke;
        const captionColor = palette.item.overflowCaption;
        // A tail the start bound clipped starts at the cut with no left edge.
        const openLeft = i.cutLeft !== undefined && i.overflowBox.x <= i.box.x + 1e-6;
        parts.push(
            openLeft
                ? openRect(
                      i.overflowBox.x,
                      i.overflowBox.y,
                      i.overflowBox.width,
                      i.overflowBox.height,
                      { fill: tailFill },
                      { stroke: tailStroke, 'stroke-width': 1 },
                      { left: true, right: false },
                  )
                : tag('rect', {
                      x: num(i.overflowBox.x),
                      y: num(i.overflowBox.y),
                      width: num(i.overflowBox.width),
                      height: num(i.overflowBox.height),
                      fill: tailFill,
                      stroke: tailStroke,
                      'stroke-width': 1,
                  }),
        );
        if (i.overflowLabel) {
            parts.push(
                textTag(
                    {
                        x: num(i.overflowLabel.x),
                        y: num(i.overflowBox.y + i.overflowBox.height / 2 + 3),
                        'font-family': fonts.sans,
                        'font-size': 9,
                        'font-weight': 700,
                        fill: captionColor,
                        'text-anchor': 'middle',
                    },
                    i.overflowLabel.text,
                ),
            );
        }
    }
    return parts.join('');
}

function renderItemLabelChips(i: PositionedItem, palette: Theme, fonts: FontFamilies): string {
    const labelText = palette.entities.label.text;
    const parts: string[] = [];

    // Label chips
    for (const chip of i.labelChips) {
        const rx = Math.min(CORNER_RADIUS_PX[chip.style.cornerRadius] ?? 8, chip.box.height / 2);
        parts.push(
            tag('rect', {
                x: num(chip.box.x),
                y: num(chip.box.y),
                width: num(chip.box.width),
                height: num(chip.box.height),
                rx: num(rx),
                ry: num(rx),
                fill: chip.style.bg === 'none' ? 'transparent' : chip.style.bg,
                stroke: chip.style.fg,
                'stroke-width': 0.5,
            }),
        );
        // A label's `icon:` leads its text; layout centred the two together
        // (`iconDx`), so the text's centre moves right by half the icon's lead.
        const lead = chip.icon ? LABEL_CHIP_ICON_PX + (chip.text ? LABEL_CHIP_ICON_GAP_PX : 0) : 0;
        if (chip.icon && chip.iconDx !== undefined) {
            parts.push(
                entityIconMarkup(
                    chip.icon,
                    chip.box.x + chip.iconDx,
                    chip.box.y + (chip.box.height - LABEL_CHIP_ICON_PX) / 2,
                    LABEL_CHIP_ICON_PX,
                    iconInk(chip.style.text, labelText),
                    fonts[chip.style.font],
                ),
            );
        }
        // The text stays centred, in the room past the icon: the chip is
        // sized from an estimate, and centring splits its error both ways.
        parts.push(
            textTag(
                {
                    x: num(chip.box.x + chip.box.width / 2 + lead / 2),
                    y: num(chip.box.y + chip.box.height / 2 + 3),
                    ...fontAttrs(chip.style, fonts, TEXT_SIZE_PX.xs),
                    'text-anchor': 'middle',
                },
                chip.text,
            ),
        );
    }
    return parts.join('');
}

/**
 * The parts of a caption the cut slices, in a group clipped to the visible
 * range (`PositionedItem.captionCut`): the clip path is a child of the group,
 * so an exporter that can't clip reads the range from it. Whole when nothing
 * is sliced.
 */
function clipToCut(i: PositionedItem, idPrefix: string, key: string, markup: string): string {
    const cut = i.captionCut;
    if (!cut || markup === '') return markup;
    const id = `${idPrefix}-cut-${key}-${i.id ?? `${Math.round(i.box.x)}-${Math.round(i.box.y)}`}`;
    // An open side reaches as far as the caption's decorations do.
    const x0 = cut.fromX ?? Math.min(i.box.x, cut.textX ?? i.box.x);
    const x1 = cut.toX ?? Math.max(i.box.x + i.box.width, i.decorationsRightX);
    const rect = tag('rect', {
        x: num(x0),
        // Only the cut sides clip: the y range takes in every title line, the meta line and the run.
        y: num(i.box.y - 200),
        width: num(x1 - x0),
        height: num(i.box.height + 400),
    });
    return tag(
        'g',
        { 'data-layer': 'caption-clip', 'clip-path': `url(#${id})` },
        tag('clipPath', { id }, rect) + markup,
    );
}

export function renderItem(
    i: PositionedItem,
    options: RenderOptions,
    idPrefix: string,
    palette: Theme,
    fonts: FontFamilies,
    inks: FootnoteInks,
): string {
    const parts: string[] = [];
    // The bar casts its shadow into `shadow`; the copies go ahead of the item's
    // group, so the group itself still opens with its title and bar.
    const shadow = shadowSink(drawnShadow(i.style.shadow));
    parts.push(renderItemTooltip(i));
    parts.push(renderItemBar(i, idPrefix, shadow));
    parts.push(renderItemProgress(i));
    // The tail sits behind every decoration and the caption, so a late
    // item keeps its title, dot and footnotes readable.
    parts.push(renderItemOverflowTail(i, palette, fonts));
    if (!i.statusHidden) {
        const dot = renderItemStatusDot(i, fonts);
        parts.push(i.dotSpills ? clipToCut(i, idPrefix, 'dot', dot) : dot);
    }
    // Inline-date pins (after:DATE / before:DATE). Same z-order family as
    // the status dot and footnote indicators — small badge in the top
    // decoration row. Color matches the bar's resolved meta (`fg`) so the
    // glyph reads against the bar fill the same way the meta text does.
    parts.push(renderInlineDatePins(i.inlineDatePins, i.style.fg));
    parts.push(
        clipToCut(
            i,
            idPrefix,
            'caption',
            renderItemCaption(i, itemCaptionX(i, options), palette, fonts) +
                renderItemFootnoteIndicators(i, palette, fonts, inks),
        ),
    );
    parts.push(renderItemLinkIcon(i, options, palette));
    parts.push(renderItemLabelChips(i, palette, fonts));
    return (
        shadowGroup(shadow) +
        tag(
            'g',
            {
                'data-layer': 'item',
                'data-id': i.id ?? null,
                'data-cut': cutAttr({
                    left: i.cutLeft !== undefined && i.leadGapFromX === undefined,
                    right: i.cutRight !== undefined && i.trailGapToX === undefined,
                }),
            },
            parts.join(''),
        )
    );
}
