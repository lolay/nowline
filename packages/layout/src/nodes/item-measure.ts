// Item measure (specs/layout-phases.md §3.6): everything about an item bar
// that does not depend on where the bar lands vertically or on what was
// placed before it. `measureItem` is the front half of `sequenceItem`
// without the start resolution and the `before:` caps: duration, width,
// style and status tint, progress, meta line, link icon, chip samples,
// caption fit, and the growth a wrapped title or a chip column adds to
// the bar. It reads the scope, the scale and the footnote index, never a
// placed item, and an entity edge only for the references of an item's
// breaks (`resolveItemBreaksX`, specs/break.md §6), so the row track can
// measure an item to size its row and hand the same measure to
// `sequenceItem`, which places it.

import type {
    EntityProperty,
    ItemDeclaration,
    LabelDeclaration,
    SymbolDeclaration,
} from '@nowline/core';
import { isAllowedLink } from '@nowline/core';
import { withDefaultProps } from '@nowline/core/internal';
import { resolveItemBreaksX } from '../break-layout.js';
import type { ResolvedBreaks } from '../break-windows.js';
import { deriveTotalEffortDays, resolveDuration } from '../calendar.js';
import {
    capacityIconDxTerms,
    estimateCapacitySuffixWidth,
    formatCapacityNumber,
    META_SUFFIX_DX_EM,
    parseCapacityValue,
    resolveCapacityIcon,
} from '../capacity.js';
import { propValue, propValues } from '../dsl-utils.js';
import { entityIconLeadPx, resolveEntityIcon } from '../entity-icon.js';
import { inlineDateTerms, pickInlineDate } from '../inline-date-pin-geometry.js';
import {
    type ChipRowSample,
    computeTitleBarExtra,
    ITEM_CAPTION_INSET_X_PX,
    ITEM_CAPTION_META_BASELINE_OFFSET_PX,
    ITEM_CAPTION_META_FONT_SIZE_PX,
    ITEM_CAPTION_SPILL_GAP_PX,
    ITEM_CAPTION_TITLE_FONT_SIZE_PX,
    ITEM_META_ICON_SIZE_PX,
    ITEM_SPILL_GUTTER_PX,
    ITEM_TITLE_ICON_SIZE_PX,
    type ItemFootnoteRun,
    itemCaptionLastBaselineOffset,
    itemFootnoteRun,
    itemTitleFirstLineRightReservePx,
    LABEL_CHIP_GAP_ABOVE_PROGRESS_STRIP_PX,
    LABEL_CHIP_GAP_BETWEEN_PX,
    LABEL_CHIP_HEIGHT_PX,
    LABEL_CHIP_ICON_GAP_PX,
    LABEL_CHIP_ICON_PX,
    LABEL_CHIP_ROW_STEP_PX,
    layoutSpillCluster,
    MIN_BAR_WIDTH_FOR_DOT_PX,
    MIN_BAR_WIDTH_FOR_LINK_AND_DOT_PX,
    packSpillChips,
    type SpillChipPack,
} from '../item-bar-geometry.js';
import { footnoteNumbersOn, type LayoutContext, scheduledItemDays } from '../layout-context.js';
import {
    entityHide,
    resolveLabelChipStyle,
    resolveStyle,
    type StyleContext,
} from '../style-resolution.js';
import { ellipsizeToWidth, estimateTextWidth } from '../text-measure.js';
import type { Theme } from '../themes/index.js';
import { PADDING_PX, PROGRESS_STRIP_HEIGHT_PX } from '../themes/shared.js';
import type {
    AuthoredStyle,
    EntityIcon,
    LinkIconKind,
    MetaRun,
    PositionedCapacity,
    PositionedLabelChip,
    ResolvedSize,
    ResolvedStyle,
    StatusKind,
} from '../types.js';
import { itemSpanPx } from '../working-span.js';
import {
    estimateItemTitleWidth,
    type ItemCaptionMeasure,
    type ItemNodeGeometry,
    itemBarInsetPx,
    itemVisualWidth,
    measureItemCaption,
    planStretches,
    resolveCaptionTitleLines,
} from './item-node.js';

/** A label chip measured at its natural width, before it is placed. */
export type ChipSample = ChipRowSample<LabelDeclaration>;

export interface ResolvedItemMeta {
    /** Secondary line text under the title, or undefined when none. */
    metaText: string | undefined;
    ownerDisplay: string | undefined;
    capacity: PositionedCapacity | null;
    /** The item's capacity when `hide:capacity` leaves its suffix out (`PositionedItem.hiddenCapacity`). */
    hiddenCapacity: number | undefined;
    /** Estimated px width of the capacity suffix (incl. its separator). */
    capacityTrailingWidth: number;
    /**
     * `metaText` cut into runs where a size token or owner carries its own
     * style; undefined when none does (`PositionedItem.metaRuns`).
     */
    metaRuns: MetaRun[] | undefined;
    /**
     * Px the styled runs add past `metaText`'s estimate (a bold or mono
     * token draws wider); 0 when no run is styled. Every meta width adds
     * it, the capacity icon's x included.
     */
    metaStyleExtraWidth: number;
}

/** A leading token of the meta line: the driver token or the owner. */
interface MetaToken {
    /** The token's text; empty for a token hidden by `text:none` that keeps its icon. */
    text: string | undefined;
    style: AuthoredStyle | undefined;
    icon: EntityIcon | undefined;
}

/**
 * Width surcharge for a bold or mono token in the meta line, over
 * `estimateTextWidth`'s regular sans estimate (as `MARKER_BOLD_WIDTH_FACTOR`
 * does for marker labels).
 */
const META_TOKEN_WIDE_FACTOR = 1.05;

/**
 * The authored style of a status (`VocabularyStyles.statuses`): `bg` tints
 * the bar, `fg` colours its border and status dot, `text` its caption, each
 * only where the item's own style chain left the theme default. Undefined
 * for a status with no style, and for a built-in one.
 */
export function itemStatusStyle(
    props: EntityProperty[],
    ctx: Pick<LayoutContext, 'vocabularyStyles'>,
): AuthoredStyle | undefined {
    const raw = propValue(props, 'status');
    return raw === undefined ? undefined : ctx.vocabularyStyles.statuses.get(raw);
}

export interface ItemMeasure extends ItemNodeGeometry {
    node: ItemDeclaration;
    /** The snapped start the bar is measured at (`ctx.scale.startX`). */
    startX: number;
    /**
     * Where the item's first stretch starts: `startX`, or the resume of a
     * break whose pause covers the start (specs/break.md §4.2).
     */
    itemStartX: number;
    /**
     * The item's work resolved on the x axis, only for an item with breaks:
     * its pieces (one wave each) and its stretches. The item still paints as
     * one bar from the first start to the last end (`naturalWidth`).
     */
    breaks?: ResolvedBreaks;
    /**
     * Where the caption cluster goes, only for an item with a real gap
     * (`stretches`): inside the first stretch, spilled into the first gap, or
     * spilled right of the last stretch (specs/break.md §6).
     */
    captionPlacement?: 'inside' | 'gap' | 'last';
    /**
     * Only with `stretches`: for each drawn pause, the index of its gap in
     * `breaks.stretches` (a pause too narrow to draw merged its two stretches,
     * so it is not listed; specs/break.md decision 37).
     */
    drawnGaps?: number[];
    /**
     * The x the spill column hangs from, only with `stretches`: the first
     * stretch's right edge for `inside` and `gap`, the last one's for `last`.
     */
    spillBarRightX?: number;
    /** The width of the bar the caption was laid out against: the first stretch's, else `visualWidth`. */
    captionBarWidth: number;
    durationDays: number;
    /** Logical width: the item's span in time, first start to last end. */
    naturalWidth: number;
    /**
     * The bar box width (the hull, for an item with stretches): the logical extent `(startX + naturalWidth) -
     * startX` less the insets, as `ItemNode` has always computed it. The
     * caption fit, the narrow-bar spills and the chip pack read it.
     */
    visualWidth: number;
    /**
     * `naturalWidth` less the insets. Equal to `visualWidth` up to the
     * rounding of the logical extent; the inside-chip fit and the title's
     * first-line reserve read this one, as they always have.
     */
    naturalVisualWidth: number;
    /** Resolved style with the status tint applied (a copy, never the shared object). */
    style: ResolvedStyle;
    /** The `size:` declaration the item names, or null. */
    size: ResolvedSize | null;
    status: StatusKind;
    progress: number;
    meta: ResolvedItemMeta;
    link: { icon: LinkIconKind; href?: string };
    chips: {
        samples: ChipSample[];
        outside: boolean;
        pack: SpillChipPack<LabelDeclaration> | null;
        rowCount: number;
    };
    footnoteIndicators: number[];
    /** The status's `icon:`, drawn in the status dot's place; omitted without one. */
    statusIcon?: EntityIcon;
    /** False when `hide:status` leaves the status dot (and its `icon:`) out. */
    hasStatusDot: boolean;
    caption: ItemCaptionMeasure & {
        /** The title as declared (`title ?? name ?? ''`). */
        title: string;
        /** The item's `icon:`, at the head of the title's first line; omitted without one. */
        icon?: EntityIcon;
        /** Width the icon takes on line 1, gap included; 0 without one. */
        titleLeadPx: number;
        /** A narrow bar pushes the link icon, and with it the caption, out of the bar. */
        iconSpills: boolean;
        /**
         * The lines the title paints on (see `resolveCaptionTitleLines`),
         * each truncated with `…` when the spilled caption is capped at the
         * chart's end (`capCaptionAtAxisEnd`).
         */
        lines: string[];
        /** True when the cap truncated a line; the full title stays the bar's tooltip. */
        truncated: boolean;
        /** Baseline of the caption's last line, px from the bar's top. */
        lastBaseline: number;
    };
    /** Growth over the band height: max(title extra, chip extra). */
    barExtra: number;
}

export function statusFromProp(raw: string | undefined): StatusKind {
    switch (raw) {
        case 'done':
        case 'completed':
            return 'done';
        case 'in-progress':
        case 'active':
            return 'in-progress';
        case 'at-risk':
        case 'blocked':
        case 'planned':
            return raw;
        case undefined:
            return 'planned';
        default:
            return 'neutral';
    }
}

function parseProgressFraction(raw: string | undefined): number {
    if (!raw) return 0;
    const m = /^(\d{1,3})%$/.exec(raw);
    if (!m) return 0;
    return Math.max(0, Math.min(100, parseInt(m[1], 10))) / 100;
}

// Resolve a `size:NAME` value to its size declaration's effort literal, used
// by displays that want the literal duration string (not days). Returns the
// original string for raw literals (`1w`, `3d`) and undefined for missing
// values. m5 will adjust callers to apply capacity-aware derivation when the
// caller wants the calendar duration; this helper continues to expose the
// raw effort/duration literal for chips, captions, and tooltips.
function resolveDurationLiteral(
    raw: string | undefined,
    ctx: { sizes: Map<string, ResolvedSize> },
): string | undefined {
    if (!raw) return undefined;
    if (/^\d+(?:\.\d+)?[dwmqy]$/.test(raw) || /^\d+%$/.test(raw)) return raw;
    return ctx.sizes.get(raw)?.effortLiteral ?? raw;
}

// Resolve a person/team id to its declared title when present (id otherwise).
function resolveActorDisplay(
    raw: string | undefined,
    ctx: {
        teams: Map<string, import('@nowline/core').TeamDeclaration>;
        persons: Map<string, import('@nowline/core').PersonDeclaration>;
    },
): string | undefined {
    if (!raw) return undefined;
    return ctx.teams.get(raw)?.title ?? ctx.persons.get(raw)?.title ?? raw;
}

export function parseLinkIcon(link: string | undefined): { icon: LinkIconKind; href?: string } {
    // A disallowed link is NL.E0414; drop it here too, so a caller that skips
    // validation never gets a `javascript:` (or any other scheme) href.
    if (!link || !isAllowedLink(link)) return { icon: 'none' };
    const lower = link.toLowerCase();
    if (lower.includes('linear.app')) return { icon: 'linear', href: link };
    if (lower.includes('github.com')) return { icon: 'github', href: link };
    if (lower.includes('atlassian.net') || lower.includes('jira.')) {
        return { icon: 'jira', href: link };
    }
    return { icon: 'generic', href: link };
}

// Bake a named/hex color from a label's `bg:` or `fg:` into the chip style.
export function buildLabelChip(
    label: LabelDeclaration,
    ctx: StyleContext,
    x: number,
    y: number,
    symbols: ReadonlyMap<string, SymbolDeclaration>,
    maxWidth?: number,
): PositionedLabelChip {
    const style = resolveLabelChipStyle(label, ctx);
    // Title first, id as fallback, matching size and status chips. The id is
    // a file-wide unique key and often carries a prefix the reader shouldn't
    // see; chip overflow is the author's to manage by keeping titles short.
    const text = label.title ?? label.name ?? '';
    const padKey = style.padding === 'none' ? 'xs' : style.padding;
    const pad = PADDING_PX[padKey as keyof typeof PADDING_PX];
    // The label's `icon:` leads its text inside the chip, which widens by it.
    const icon = resolveEntityIcon(style.icon, symbols);
    const textWidth = text.length * 5.5;
    const lead = icon ? LABEL_CHIP_ICON_PX + (text ? LABEL_CHIP_ICON_GAP_PX : 0) : 0;
    let width = Math.max(20, Math.round(textWidth + lead + pad * 2));
    if (maxWidth !== undefined) width = Math.min(width, maxWidth);
    const chip: PositionedLabelChip = {
        text,
        style,
        box: { x, y, width, height: LABEL_CHIP_HEIGHT_PX },
    };
    if (icon) {
        // Icon and text are centred together, as the text alone is.
        chip.icon = icon;
        chip.iconDx = (width - textWidth - lead) / 2;
    }
    return chip;
}

/**
 * Status kind and 0..1 progress fraction for an item: a pure function of
 * the item's properties and the layout scope.
 */
export function resolveItemProgress(
    props: EntityProperty[],
    ctx: LayoutContext,
): { status: StatusKind; progress: number } {
    // Total work in single-engineer days, used below to normalize a literal
    // `remaining:` value into a progress fraction. Stays per-engineer
    // regardless of the item's `capacity:` so a `remaining:1w` always means
    // "one engineer-week of work left".
    const totalEffortDays = deriveTotalEffortDays(props, ctx.sizes, ctx.cal);
    const remainingDays = resolveDuration(propValue(props, 'remaining'), ctx.sizes, ctx.cal);
    const statusRaw = propValue(props, 'status');
    const status = statusFromProp(statusRaw);
    let progress = parseProgressFraction(statusRaw);
    if (progress === 0 && status === 'done') progress = 1;
    const remainingPctMatch = /^(\d{1,3})%$/.exec(propValue(props, 'remaining') ?? '');
    if (progress === 0 && status === 'in-progress' && remainingPctMatch) {
        const pct = Math.max(0, Math.min(100, parseInt(remainingPctMatch[1], 10))) / 100;
        progress = 1 - pct;
    }
    if (progress === 0 && status === 'in-progress' && remainingDays > 0 && totalEffortDays > 0) {
        // `remaining:` literal is single-engineer days; `totalEffortDays`
        // is also single-engineer days, so the ratio is unit-correct.
        // Clamp to [0, 1] — the renderer paints 100% remaining when the
        // author overshot, matching the spec's "warn-and-clamp" overflow
        // behavior. (Validation defers the warn to layout-time today; a
        // future diagnostics channel can surface it back to the user.)
        progress = Math.max(0, Math.min(1, 1 - remainingDays / totalEffortDays));
    }
    return { status, progress };
}

/**
 * Assemble an item's meta line and capacity suffix. The caption fit needs
 * the real meta width to know whether a title wraps or spills, and
 * `sequenceItem` paints from the same result.
 */
export function resolveItemMeta(
    props: EntityProperty[],
    ctx: LayoutContext,
    sizeResolved: ResolvedSize | null,
    status: StatusKind,
    progress: number,
    capacityIconName: string,
    // `hide:` (specs/dsl.md): the properties whose text this meta line leaves
    // out. Each keeps its effect: bar width, progress strip, capacity math.
    hidden: ReadonlySet<string> = new Set(),
): ResolvedItemMeta {
    // Driver-only meta line (`rendering.md` § Item size chip): exactly one
    // leading token — the explicit non-empty `duration:LITERAL` when set,
    // otherwise the size chip when `size:` drives. Never both; bar width
    // already encodes derived calendar span for sized items.
    const explicitDurationLiteral = propValue(props, 'duration');
    const durationDrives =
        !!explicitDurationLiteral && /^\d+(?:\.\d+)?[dwmqy]$/.test(explicitDurationLiteral);
    const sizeChipText = sizeResolved ? (sizeResolved.title ?? sizeResolved.name) : '';
    const driverHidden = hidden.has(durationDrives ? 'duration' : 'size');
    let driverToken: string | undefined = driverHidden
        ? undefined
        : durationDrives
          ? explicitDurationLiteral
          : sizeChipText || undefined;
    const remainingRaw = propValue(props, 'remaining');
    const remainingLiteral = resolveDurationLiteral(remainingRaw, ctx);
    // A styled size token and a styled owner draw in their own runs; a
    // `text:none` hides the token (specs/dsl.md "Styles on vocabulary and
    // markers").
    const sizeStyle =
        !durationDrives && sizeResolved
            ? ctx.vocabularyStyles.sizes.get(sizeResolved.name)
            : undefined;
    // A size's `icon:` leads its token, where the token shows (the size
    // drives); it outlives `text:none`, which then leaves the icon alone.
    const sizeIcon =
        !durationDrives && sizeResolved && !driverHidden
            ? resolveEntityIcon(sizeStyle?.icon, ctx.symbols)
            : undefined;
    if (sizeStyle?.text === 'none') driverToken = sizeIcon ? '' : undefined;
    const ownerRaw = propValue(props, 'owner');
    const ownerStyle =
        ownerRaw === undefined
            ? undefined
            : (ctx.vocabularyStyles.teams.get(ownerRaw) ??
              (ctx.teams.has(ownerRaw) ? undefined : ctx.vocabularyStyles.persons.get(ownerRaw)));
    const ownerIcon =
        ownerRaw === undefined ? undefined : resolveEntityIcon(ownerStyle?.icon, ctx.symbols);
    const ownerDisplay =
        ownerStyle?.text === 'none' ? undefined : resolveActorDisplay(ownerRaw, ctx);
    // A hidden owner leaves the meta line only: `ownerDisplay` still names it
    // on the positioned item.
    const ownerToken: MetaToken = hidden.has('owner')
        ? { text: undefined, style: undefined, icon: undefined }
        : {
              text: ownerDisplay ?? (ownerIcon ? '' : undefined),
              style: ownerStyle,
              icon: ownerIcon,
          };
    const tokens: MetaToken[] = [
        { text: driverToken, style: sizeStyle, icon: sizeIcon },
        ownerToken,
    ];
    // The tokens that show: their text, or an icon alone.
    const shown = tokens.filter((t) => Boolean(t.text) || (t.text !== undefined && t.icon));
    const head = shown.map((t) => t.text ?? '').join(' ');
    let metaText: string | undefined;
    const remainingShown = !hidden.has('remaining');
    if (remainingShown && status === 'in-progress' && remainingLiteral) {
        metaText =
            shown.length > 0 ? `${head} — ${remainingLiteral} left` : `${remainingLiteral} left`;
    } else if (remainingShown && status === 'in-progress' && progress > 0 && progress < 1) {
        const pct = Math.round((1 - progress) * 100);
        metaText = shown.length > 0 ? `${head} — ${pct}% left` : `${pct}% left`;
    } else if (shown.length > 0) {
        metaText = head;
    }

    // Capacity suffix — appended after metaText at render time. Layout's
    // job here is to (a) parse the value out of `capacity:`, (b) format
    // the display number, (c) resolve `capacity-icon` to either a
    // built-in name or a literal string the renderer can paint directly,
    // and (d) feed the suffix's estimated width into the caption fit so
    // spill detection accounts for `2w 5×` rather than just `2w`. The
    // suffix disappears entirely when capacity is missing or non-positive.
    const capacityRaw = propValue(props, 'capacity');
    const parsedCapacity = parseCapacityValue(capacityRaw);
    // `hide:capacity` drops the suffix only: the value still counts toward
    // the lane's utilization (`hiddenCapacity`).
    const capacityValue = hidden.has('capacity') ? null : parsedCapacity;
    const hiddenCapacity =
        hidden.has('capacity') && parsedCapacity !== null ? parsedCapacity : undefined;
    let capacity: PositionedCapacity | null = null;
    let capacityTrailingWidth = 0;
    if (capacityValue !== null) {
        const capacityText = formatCapacityNumber(capacityValue);
        const capacityIcon = resolveCapacityIcon(capacityIconName, ctx.symbols);
        const META_FONT_SIZE_PX_LOCAL = 11;
        const iconDxTerms = capacityIconDxTerms(
            capacityText,
            capacityIcon,
            META_FONT_SIZE_PX_LOCAL,
            metaText,
        );
        capacity = {
            value: capacityValue,
            text: capacityText,
            icon: capacityIcon,
            ...(iconDxTerms !== undefined ? { iconDxTerms } : {}),
        };
        // Add a small leading separator (a single space's worth) only when
        // the suffix sits next to existing meta text, so `m 5×` has air
        // between the driver token and the count. Standalone suffix needs no
        // leading separator. A built-in SVG icon is placed past exactly the
        // `META_SUFFIX_DX_EM` separator, so reserve that, not a space's
        // estimate, or the icon ends past the reservation.
        const separatorPx =
            iconDxTerms !== undefined
                ? META_FONT_SIZE_PX_LOCAL * META_SUFFIX_DX_EM
                : estimateTextWidth(' ', META_FONT_SIZE_PX_LOCAL);
        const separatorWidth = metaText !== undefined ? separatorPx : 0;
        capacityTrailingWidth =
            separatorWidth +
            estimateCapacitySuffixWidth(capacityText, capacityIcon, META_FONT_SIZE_PX_LOCAL);
    }
    const metaRuns = styledMetaRuns(metaText, tokens);
    const metaStyleExtraWidth = metaRunsExtraWidth(metaRuns);
    // A built-in capacity icon sits past the meta text's estimate, so it
    // moves past a wider styled token too.
    if (capacity?.iconDxTerms !== undefined && metaStyleExtraWidth > 0) {
        const [metaWidth, ...rest] = capacity.iconDxTerms;
        capacity.iconDxTerms = [metaWidth + metaStyleExtraWidth, ...rest];
    }
    return {
        metaText,
        ownerDisplay,
        capacity,
        hiddenCapacity,
        capacityTrailingWidth,
        metaRuns,
        metaStyleExtraWidth,
    };
}

/**
 * Cut `metaText` into runs at its leading tokens (the driver token, then
 * the owner, space-separated: `metaHead`), giving each styled token its
 * own run. Undefined when no token is styled, so an unstyled meta line
 * stays one run.
 */
function styledMetaRuns(
    metaText: string | undefined,
    tokens: readonly MetaToken[],
): MetaRun[] | undefined {
    if (metaText === undefined) return undefined;
    const present = tokens.filter(
        (t): t is MetaToken & { text: string } =>
            Boolean(t.text) || (t.text !== undefined && t.icon !== undefined),
    );
    if (!present.some((t) => t.style !== undefined)) return undefined;
    const runs: MetaRun[] = [];
    let rest = metaText;
    present.forEach((t, i) => {
        if (i > 0) {
            runs.push({ text: ' ' });
            rest = rest.slice(1);
        }
        const run: MetaRun = { text: t.text };
        if (t.style) run.style = t.style;
        if (t.icon) run.icon = t.icon;
        runs.push(run);
        rest = rest.slice(t.text.length);
    });
    if (rest) runs.push({ text: rest });
    // Merge adjacent unstyled runs so the line has as few runs as it needs.
    const merged: MetaRun[] = [];
    for (const run of runs) {
        const last = merged[merged.length - 1];
        if (last && !last.style && !run.style) last.text += run.text;
        else merged.push({ ...run });
    }
    placeMetaIcons(merged);
    return merged;
}

/**
 * The px an icon takes ahead of its token's text: the icon and a gap, or
 * the icon alone for a token that is only its icon (the separator space
 * after it is the gap).
 */
function metaIconLeadPx(run: MetaRun): number {
    if (!run.icon) return 0;
    return run.text === ''
        ? ITEM_META_ICON_SIZE_PX
        : entityIconLeadPx(run.icon, ITEM_META_ICON_SIZE_PX);
}

/** A run's estimated width, a bold or mono token's surcharge included. */
function metaRunTextWidth(run: MetaRun): number {
    const width = estimateTextWidth(run.text, ITEM_CAPTION_META_FONT_SIZE_PX);
    return run.style?.weight === 'bold' || run.style?.font === 'mono'
        ? width * META_TOKEN_WIDE_FACTOR
        : width;
}

/**
 * Place each token icon on the meta line (`MetaRun.iconX`) and the text
 * that has to clear it (`MetaRun.x`), from the line's estimated widths.
 * The icon is a sibling `<svg>`, so its x can only come from the estimate;
 * the text after it starts from the same estimate, so the two agree.
 */
function placeMetaIcons(runs: MetaRun[]): void {
    if (!runs.some((run) => run.icon)) return;
    let x = 0;
    let clearIcon = false;
    for (const run of runs) {
        if (run.icon) {
            run.iconX = x;
            x += metaIconLeadPx(run);
            if (run.text !== '') run.x = x;
            clearIcon = run.text === '';
        } else if (clearIcon) {
            run.x = x;
            clearIcon = false;
        }
        x += metaRunTextWidth(run);
    }
}

function metaRunsExtraWidth(runs: readonly MetaRun[] | undefined): number {
    let extra = 0;
    for (const run of runs ?? []) {
        if (run.style?.weight === 'bold' || run.style?.font === 'mono') {
            extra +=
                estimateTextWidth(run.text, ITEM_CAPTION_META_FONT_SIZE_PX) *
                (META_TOKEN_WIDE_FACTOR - 1);
        }
        extra += metaIconLeadPx(run);
    }
    return extra;
}

/**
 * How far the title's first line must stay from the bar's right edge so
 * it clears the top-right decoration cluster.
 */
export function resolveTitleFirstLineReserve(
    barWidth: number,
    footnoteIndicators: readonly number[],
    glyphs: { hasLinkIcon: boolean; afterRaw: readonly string[]; beforeRaw: readonly string[] },
    hasStatusDot = true,
): number {
    const hasBeforeGlyph = pickInlineDate(glyphs.beforeRaw) !== undefined;
    return itemTitleFirstLineRightReservePx({
        barWidth,
        footnoteRun: itemFootnoteRun({
            numbers: footnoteIndicators,
            barWidth,
            hasLinkIcon: glyphs.hasLinkIcon,
            hasAfterGlyph: pickInlineDate(glyphs.afterRaw) !== undefined,
            hasBeforeGlyph,
            hasStatusDot,
        }),
        hasBeforeGlyph,
        hasStatusDot,
    });
}

/** `StatusKind` to the key `Theme.status` and `Theme.statusTint` use. */
const THEME_STATUS_KEY = {
    done: 'done',
    'in-progress': 'inProgress',
    'at-risk': 'atRisk',
    blocked: 'blocked',
    planned: 'planned',
    neutral: 'neutral',
} as const satisfies Record<StatusKind, keyof Theme['status']>;

/**
 * Copy of an item's resolved style with the theme's status tint as `bg` when
 * `bg` is still `entities.item.bg`, and the status color as `fg` when `fg` is
 * still `entities.item.fg`.
 */
function applyStatusTheme(
    resolved: ResolvedStyle,
    status: StatusKind,
    theme: Theme,
    statusStyle: AuthoredStyle | undefined,
): ResolvedStyle {
    const key = THEME_STATUS_KEY[status];
    const style = { ...resolved };
    if (style.bg === theme.entities.item.bg) {
        style.bg = statusStyle?.bg ?? theme.statusTint[key];
    }
    if (style.fg === theme.entities.item.fg) {
        style.fg = statusStyle?.fg ?? theme.status[key];
    }
    if (statusStyle?.text !== undefined && style.text === theme.entities.item.text) {
        style.text = statusStyle.text;
    }
    return style;
}

/**
 * Compute the extra vertical px the bar grows to fit its label chips
 * (a spilled chip column, or inside-bar chips stacked below a caption
 * that reaches past the default chip row). The bar's painted footprint
 * becomes `bandwidth + chipBarExtra`, the progress strip rides the new
 * bottom, and chip rows pack inside the taller bar (anchored from the
 * bar TOP so row 0 doesn't shift when the bar grows).
 *
 * Returns 0 when chips fit inside the bar, when there are no chips,
 * or when the spilled column happens to fit inside `bandwidth` (a
 * single row with the caption inside, for instance).
 *
 * `captionLastBaseline` is the in-bar caption's last text baseline
 * (px from the bar's top): the meta baseline when the item has a meta
 * line, otherwise the last title line's baseline. A wrapped title
 * pushes it down; see `itemCaptionLastBaselineOffset`.
 *
 * The bar's final growth is `max(titleBarExtra, chipBarExtra)`; the
 * same number is the row-pitch increase the swimlane / group
 * row-packer reserves so the next row clears the taller bar.
 */
export function computeChipBarExtra(
    chipsOutside: boolean,
    captionSpills: boolean,
    chipRowCount: number,
    bandwidth: number,
    captionLastBaseline: number,
): number {
    if (chipRowCount === 0) return 0;
    // Row 0 anchor relative to the bar's TOP — three regimes:
    //
    //   1. chipsOutside + captionSpills → chips stack below the
    //      spilled meta line. A break-free spilled caption is the
    //      single-line title + meta stack, so this clears the classic
    //      meta baseline; a spilled block with explicit breaks is
    //      taller, so it clears its own last baseline instead.
    //   2. chips INSIDE the bar → chip top must clear the caption's
    //      last baseline (meta line, else the last title line); the
    //      natural `baseTop` sits ABOVE the meta line at default
    //      bandwidth (=56) and above line 2 of a wrapped title, so we
    //      take whichever is lower of base/captionStack. For a
    //      single-line title with no meta the caption bottom is above
    //      `baseTop`, so this is `baseTop`.
    //   3. otherwise (chipsOutside w/o caption spill) → row 0 hugs
    //      the bar bottom at `baseTop`.
    //
    // Cases (2) and (3-with-multi-row-spill) can both grow the bar;
    // case (3-with-single-row-inside-no-meta) never grows.
    const baseTop =
        bandwidth -
        PROGRESS_STRIP_HEIGHT_PX -
        LABEL_CHIP_HEIGHT_PX -
        LABEL_CHIP_GAP_ABOVE_PROGRESS_STRIP_PX;
    let chipRow0Top: number;
    if (chipsOutside && captionSpills) {
        chipRow0Top =
            Math.max(ITEM_CAPTION_META_BASELINE_OFFSET_PX, captionLastBaseline) +
            LABEL_CHIP_GAP_ABOVE_PROGRESS_STRIP_PX;
    } else if (!chipsOutside) {
        chipRow0Top = Math.max(
            baseTop,
            captionLastBaseline + LABEL_CHIP_GAP_ABOVE_PROGRESS_STRIP_PX,
        );
    } else {
        chipRow0Top = baseTop;
    }
    const lastRowBottomTop =
        chipRow0Top + (chipRowCount - 1) * LABEL_CHIP_ROW_STEP_PX + LABEL_CHIP_HEIGHT_PX;
    // The bar must be tall enough to fit `lastRowBottomTop` plus a
    // GAP above the progress strip plus the progress strip itself.
    const requiredHeight =
        lastRowBottomTop + LABEL_CHIP_GAP_ABOVE_PROGRESS_STRIP_PX + PROGRESS_STRIP_HEIGHT_PX;
    return Math.max(0, requiredHeight - bandwidth);
}

/** What `capCaptionAtAxisEnd` needs from the item measure. */
interface CaptionCapInput {
    /** The caption spills right of the bar (a forced icon spill included). */
    textSpills: boolean;
    iconSpills: boolean;
    /** The item's `icon:` ahead of line 1, gap included; 0 without one. */
    titleLeadPx: number;
    /** The bar's visual right edge, where the spill column starts. */
    barRightX: number;
    visualWidth: number;
    /** The footnote run at the bar's visual width (`itemFootnoteRun`). */
    footnoteRun: ItemFootnoteRun | undefined;
    meta: ResolvedItemMeta;
    /** False when `hide:status` leaves the dot out of the spill column. */
    hasStatusDot: boolean;
}

/**
 * Cap a spilled caption at the chart's end (specs/scheduler-unification.md
 * §8 decision 12). When the spill column (`layoutSpillCluster`: icon,
 * caption, footnotes, dot) would end past `AxisColumns.captionCapX`, the
 * overhang budget past the axis end, every title line wider than the room
 * left is truncated with `…` so the column ends there; finalize f2 grows the
 * axis by the columns it reaches. The meta line is never truncated. A
 * caption in the middle of the chart, or one that ends inside the budget,
 * keeps its lines.
 */
function capCaptionAtAxisEnd(
    lines: string[],
    input: CaptionCapInput,
    ctx: LayoutContext,
): { lines: string[]; truncated: boolean } {
    const columns = ctx.axisColumns;
    if (!input.textSpills || !columns) return { lines, truncated: false };
    const titleWidth = estimateItemTitleWidth(lines, input.titleLeadPx);
    const { metaText, capacityTrailingWidth, metaStyleExtraWidth } = input.meta;
    const metaWidth =
        (metaText ? estimateTextWidth(metaText, ITEM_CAPTION_META_FONT_SIZE_PX) : 0) +
        capacityTrailingWidth +
        metaStyleExtraWidth;
    const captionWidth = Math.max(titleWidth, metaWidth);
    const spill = layoutSpillCluster({
        barRightX: input.barRightX,
        iconSpills: input.iconSpills,
        captionWidth,
        footnoteWidth: input.footnoteRun?.spills ? input.footnoteRun.width : 0,
        dotSpills: input.hasStatusDot && input.visualWidth < MIN_BAR_WIDTH_FOR_DOT_PX,
    });
    const capX = columns.captionCapX(input.barRightX);
    if (spill.rightX <= capX + CAPTION_CAP_TOLERANCE_PX || spill.captionX === null) {
        return { lines, truncated: false };
    }
    // The room for a title line: up to the cap, less what trails the caption.
    const trailing = spill.rightX - (spill.captionX + captionWidth);
    const room = capX - spill.captionX - trailing;
    let truncated = false;
    const out = lines.map((line, n) => {
        // Line 1 shares its room with the icon that leads it.
        const lineRoom = n === 0 ? room - input.titleLeadPx : room;
        const fitted = ellipsizeToWidth(line, lineRoom, ITEM_CAPTION_TITLE_FONT_SIZE_PX);
        if (fitted !== line) truncated = true;
        return fitted;
    });
    return { lines: out, truncated };
}

/** Width of a spilled caption column: the widest title line or the whole meta line. */
function captionColumnWidth(
    lines: readonly string[],
    meta: ResolvedItemMeta,
    titleLeadPx: number,
): number {
    // Line 1 counts the item's `icon:` ahead of it.
    const titleW = estimateItemTitleWidth(lines, titleLeadPx);
    const metaW =
        (meta.metaText ? estimateTextWidth(meta.metaText, ITEM_CAPTION_META_FONT_SIZE_PX) : 0) +
        meta.capacityTrailingWidth;
    return Math.max(titleW, metaW);
}

/** The widest packed chip row, chips and the gaps between them. */
function widestChipRow(rows: ReadonlyArray<ReadonlyArray<{ width: number }>>): number {
    let widest = 0;
    for (const row of rows) {
        let width = 0;
        for (let i = 0; i < row.length; i += 1) {
            if (i > 0) width += LABEL_CHIP_GAP_BETWEEN_PX;
            width += row[i].width;
        }
        widest = Math.max(widest, width);
    }
    return widest;
}

/** Pixel float noise the caption cap ignores. */
const CAPTION_CAP_TOLERANCE_PX = 1e-6;

/**
 * Measure `node` as a bar starting at `startX`, the snapped start
 * (`ctx.scale.startX`) it will be placed at. Pure: it writes nothing to
 * `ctx`.
 */
export function measureItem(
    node: ItemDeclaration,
    startX: number,
    ctx: LayoutContext,
): ItemMeasure {
    // `default item` supplies `status:`, `labels:` and `capacity:` the item
    // does not set (specs/dsl.md § Defaults); style keys come through
    // `resolveStyle`'s own chain, from the raw properties.
    const props = withDefaultProps('item', node.properties, ctx.styleCtx.defaults);
    const resolvedStyle = resolveStyle('item', node.properties, ctx.styleCtx);
    // Sizing precedence (specs/dsl.md § "Sizing precedence"):
    //   1. `duration:LITERAL` wins as the calendar duration — `size:NAME`
    //      becomes a pure annotation (chip only).
    //   2. Otherwise, `size:NAME` derives `effort ÷ capacity` (default
    //      capacity = 1).
    // The validator requires one of the two on every item.
    const sizeRef = propValue(props, 'size');
    const sizeResolved = sizeRef ? (ctx.sizes.get(sizeRef) ?? null) : null;
    const durationDays = scheduledItemDays(ctx, node);
    const afterRaw = inlineDateTerms(props, 'after', ctx);
    const beforeRaw = inlineDateTerms(props, 'before', ctx);

    // The bar spans exactly its dates (specs/true-width-layout.md §3.1):
    // the logical width is the span, and the box `ItemNode` paints is that
    // span less its seams, at least the 1 px floor.
    // An item with breaks spans its first start to its last end.
    const breaks = resolveItemBreaksX(node, startX, durationDays, ctx);
    const itemStartX = breaks ? breaks.start : startX;
    const naturalWidth = breaks ? breaks.end - breaks.start : itemSpanPx(ctx, startX, durationDays);
    const visualWidth = itemVisualWidth(naturalWidth);
    // An item with a real gap draws one bar per stretch and lays its caption
    // out ONCE, against the first (specs/break.md §6): every fit below reads
    // that bar's width, `visualWidth` stays the hull `ItemNode` boxes.
    // Pauses too narrow to draw merge their neighbours into one bar
    // (`planStretches`); with one bar left the item paints as a plain one.
    const plan =
        breaks && breaks.stretches.length > 1
            ? planStretches(
                  breaks.stretches,
                  itemStartX + itemBarInsetPx(naturalWidth),
                  visualWidth,
              )
            : undefined;
    const stretches = plan && plan.boxes.length > 1 ? plan.boxes : undefined;
    const drawnGaps = stretches ? plan?.gaps : undefined;
    const captionBarWidth = stretches ? stretches[0].width : visualWidth;

    const link = parseLinkIcon(propValue(props, 'link'));
    const hasLinkIcon = link.icon !== 'none';

    // The chip row: every chip at its NATURAL text-fit width on a single
    // horizontal row, never truncated. Only the total row width matters
    // here, to decide whether the row fits inside the bar; `sequenceItem`
    // places the chips once the bar box is known.
    //
    // Chips sit at the bar's bottom (just above the progress strip) and
    // the link icon (when present) sits in the bar's UPPER-LEFT corner,
    // so they never share a vertical band: chips have the full
    // caption-inset-bounded inner width whether or not a link icon is
    // rendered. The link-icon column's horizontal cost is borne by the
    // caption (title/meta) inset instead, see `measureItemCaption`.
    const naturalVisualWidth = stretches ? captionBarWidth : itemVisualWidth(naturalWidth);
    const labelIds = propValues(props, 'labels');
    const chipSamples: ChipSample[] = [];
    for (const labelId of labelIds) {
        const label = ctx.labels.get(labelId);
        if (!label) continue;
        const sample = buildLabelChip(label, ctx.styleCtx, 0, 0, ctx.symbols);
        chipSamples.push({ id: label, width: sample.box.width });
    }
    let chipRowWidth = 0;
    for (let i = 0; i < chipSamples.length; i += 1) {
        if (i > 0) chipRowWidth += LABEL_CHIP_GAP_BETWEEN_PX;
        chipRowWidth += chipSamples[i].width;
    }
    const chipInsideAvailWidth = Math.max(0, naturalVisualWidth - 2 * ITEM_CAPTION_INSET_X_PX);
    const chipsOutside = chipSamples.length > 0 && chipRowWidth > chipInsideAvailWidth;

    const { status, progress } = resolveItemProgress(props, ctx);

    // Apply the status-tinted item background and status border when the
    // resolved bg / fg is still the theme default. Authors who set explicit
    // `bg:` / `fg:` keep their override. Per m2d handoff Resolution 3: layout
    // owns this so the renderer stays palette-dumb. The tokens live in the
    // theme (`statusTint`, `status`); the style is copied, never mutated.
    const statusStyle = itemStatusStyle(props, ctx);
    const style = applyStatusTheme(resolvedStyle, status, ctx.styleCtx.theme, statusStyle);
    // A status's `icon:` takes the status dot's place; the item's own leads
    // its title (specs/rendering.md "Entity icons").
    const statusIcon = resolveEntityIcon(statusStyle?.icon, ctx.symbols);
    const icon = resolveEntityIcon(resolvedStyle.icon, ctx.symbols);
    const titleLeadPx = entityIconLeadPx(icon, ITEM_TITLE_ICON_SIZE_PX);

    // The secondary line shown inside the item bar, plus the capacity
    // suffix that renders after it.
    const hide = entityHide(node.properties, resolvedStyle);
    const hasStatusDot = !hide.has('status');
    const meta = resolveItemMeta(
        props,
        ctx,
        sizeResolved,
        status,
        progress,
        style.capacityIcon,
        hide,
    );

    const title = node.title ?? node.name ?? '';
    // Footnote indicators and the `before:` glyph share the bar's
    // upper-right with the title's first line, so resolve them BEFORE the
    // caption is fit: the first line stops short of that cluster.
    const footnoteIndicators = footnoteNumbersOn(node.name, ctx);
    const captionFit = measureItemCaption({
        title,
        visualWidth: captionBarWidth,
        metaText: meta.metaText,
        metaTrailingWidth: meta.capacityTrailingWidth + meta.metaStyleExtraWidth,
        hasLinkIcon,
        hasAfterGlyph: pickInlineDate(afterRaw) !== undefined,
        titleLeadPx,
        titleFirstLineRightReservePx: resolveTitleFirstLineReserve(
            naturalVisualWidth,
            footnoteIndicators,
            { hasLinkIcon, afterRaw, beforeRaw },
            hasStatusDot,
        ),
    });

    // A bar too narrow for the link icon spills it, and the caption with
    // it, so the icon and the title stay adjacent; see `sequenceItem`.
    const iconSpills = hasLinkIcon && captionBarWidth < MIN_BAR_WIDTH_FOR_LINK_AND_DOT_PX;
    const textSpills = captionFit.fit.textSpills || iconSpills;
    // The lines the title paints on. A title that word-wrapped INSIDE the
    // bar paints on two lines; if a narrow-bar icon spill forces the caption
    // out anyway, that wrap is dropped (a spilled break-free title is a
    // single line to the right). A title with explicit `\n` breaks keeps the
    // author's lines whether it stays in-bar or spills.
    // A spilled caption that would run past the axis end is truncated to
    // end within the overhang budget past it (specs/rendering.md § "Caption
    // cap at the chart's end").
    const footnoteRun = itemFootnoteRun({
        numbers: footnoteIndicators,
        barWidth: captionBarWidth,
        hasLinkIcon,
        hasAfterGlyph: pickInlineDate(afterRaw) !== undefined,
        hasBeforeGlyph: pickInlineDate(beforeRaw) !== undefined,
        hasStatusDot,
    });
    const titleLines = resolveCaptionTitleLines(title, captionFit.fit, iconSpills);
    // A chip set that does not fit inside the bar moves to the spill column
    // and packs into rows capped at the bar's visual width.
    const chipPack = chipsOutside ? packSpillChips(chipSamples, captionBarWidth) : null;

    // With stretches, the caption cluster has three places (specs/break.md
    // §6): inside the first stretch when nothing spills, else right of the
    // first stretch, into the first gap, when the cluster ends a gutter
    // before the second stretch's left edge, else right of the last stretch
    // as a normal spill.
    let captionPlacement: ItemMeasure['captionPlacement'];
    let spillBarRightX: number | undefined;
    if (stretches) {
        const firstRight = stretches[0].x + stretches[0].width;
        const dotSpills = hasStatusDot && captionBarWidth < MIN_BAR_WIDTH_FOR_DOT_PX;
        const anySpill =
            textSpills || chipsOutside || dotSpills || iconSpills || !!footnoteRun?.spills;
        if (!anySpill) {
            captionPlacement = 'inside';
            spillBarRightX = firstRight;
        } else {
            const cluster = layoutSpillCluster({
                barRightX: firstRight,
                iconSpills,
                captionWidth: textSpills ? captionColumnWidth(titleLines, meta, titleLeadPx) : null,
                footnoteWidth: footnoteRun?.spills ? footnoteRun.width : 0,
                dotSpills,
            });
            const chipsRight =
                chipPack && chipsOutside
                    ? firstRight + ITEM_CAPTION_SPILL_GAP_PX + widestChipRow(chipPack.rows)
                    : 0;
            const clusterRight = Math.max(cluster.rightX, chipsRight);
            // The gap holds the cluster with the gutter a spill keeps before the
            // next bar elsewhere: one exactly as wide as the gap would touch it.
            if (clusterRight + ITEM_SPILL_GUTTER_PX <= stretches[1].x) {
                captionPlacement = 'gap';
                spillBarRightX = firstRight;
            } else {
                captionPlacement = 'last';
                const lastBox = stretches[stretches.length - 1];
                spillBarRightX = lastBox.x + lastBox.width;
            }
        }
    }
    // The caption cap at the chart's end applies where the spill column
    // really is: a normal item's, or the last stretch's. A cluster in the
    // first gap is inside the axis by construction.
    const capped =
        captionPlacement === 'gap' || captionPlacement === 'inside'
            ? { lines: titleLines, truncated: false }
            : capCaptionAtAxisEnd(
                  titleLines,
                  {
                      textSpills,
                      iconSpills,
                      titleLeadPx,
                      barRightX:
                          spillBarRightX ?? itemStartX + itemBarInsetPx(naturalWidth) + visualWidth,
                      visualWidth: captionBarWidth,
                      footnoteRun,
                      meta,
                      hasStatusDot,
                  },
                  ctx,
              );
    const lines = capped.lines;

    const chipRowCount = chipPack ? chipPack.rows.length : chipSamples.length > 0 ? 1 : 0;
    // Capacity suffix renders on the same line as metaText. Treat the meta
    // line as present whenever EITHER metaText OR a capacity suffix will
    // paint, so chip-row pitch reserves the right amount of vertical space.
    const hasMeta = meta.metaText !== undefined || meta.capacity !== null;
    // Baseline (px from the bar's top) of the caption's last line: the
    // meta line when present, else the last title line. Chips stacked
    // inside the bar must clear it.
    const lastBaseline = itemCaptionLastBaselineOffset(lines.length, hasMeta);
    const titleBarExtra = computeTitleBarExtra(lines.length, hasMeta);
    const chipBarExtra = computeChipBarExtra(
        chipsOutside,
        textSpills,
        chipRowCount,
        ctx.bandScale.bandwidth(),
        lastBaseline,
    );

    return {
        node,
        id: node.name ?? '',
        startX,
        itemStartX,
        ...(breaks ? { breaks } : {}),
        ...(stretches ? { stretches, drawnGaps, captionPlacement, spillBarRightX } : {}),
        captionBarWidth,
        durationDays,
        naturalWidth,
        visualWidth,
        naturalVisualWidth,
        style,
        size: sizeResolved,
        status,
        progress,
        meta,
        link,
        chips: {
            samples: chipSamples,
            outside: chipsOutside,
            pack: chipPack,
            rowCount: chipRowCount,
        },
        footnoteIndicators,
        ...(statusIcon ? { statusIcon } : {}),
        hasStatusDot,
        caption: {
            ...captionFit,
            title,
            ...(icon ? { icon } : {}),
            titleLeadPx,
            iconSpills,
            lines,
            truncated: capped.truncated,
            lastBaseline,
        },
        barExtra: Math.max(titleBarExtra, chipBarExtra),
    };
}
