// Positioned-model types. One type per entity in specs/rendering.md §
// The Positioned Model. Coordinates are in SVG user units with origin at
// top-left. All colors in `ResolvedStyle` are concrete hex strings baked
// in by style-resolution; the renderer is palette-dumb.

import type { FrameTabGeometry } from './frame-tab-geometry.js';
import type { LayoutInsightData } from './layout-insights.js';
import type { NonWorkingDisplay } from './non-working-display.js';

export type SizeBucket = 'none' | 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'full';
export type ShadowKind = 'none' | 'subtle' | 'soft' | 'hard';
/** A shadow as drawn: `soft` is valid DSL but draws as `subtle`, and `none` draws nothing. */
export type DrawnShadow = 'subtle' | 'hard';
export type BorderKind = 'solid' | 'dashed' | 'dotted';
export type FontFamily = 'sans' | 'serif' | 'mono';
export type FontWeight = 'thin' | 'light' | 'normal' | 'bold';
export type BracketKind = 'none' | 'solid' | 'dashed';
export type HeaderPosition = 'beside' | 'above';
// Where the timeline date strip is rendered. Roadmap-only style property.
//   - `top` (default) — single strip above the chart (legacy behavior)
//   - `bottom` — single strip below the chart, no top strip
//   - `both` — strips at both ends; tall canvases stay readable from
//     either edge of the viewport
export type TimelinePosition = 'top' | 'bottom' | 'both';
/**
 * Where the "Powered by nowline" mark draws (roadmap-only `attribution-position`,
 * specs/rendering.md § Attribution). `auto` takes the first slot with room:
 * `swimlane`, then `header`, then `bottom`.
 */
export type AttributionPosition = 'auto' | 'swimlane' | 'header' | 'bottom';
/** The slot the mark ended up in (`auto` is never one). */
export type AttributionSlot = Exclude<AttributionPosition, 'auto'>;
export type StatusKind = 'planned' | 'in-progress' | 'done' | 'at-risk' | 'blocked' | 'neutral';
/**
 * Which hatch stroke marks background work on a fill (specs/waves.md §9.3):
 * `dark` (`wave.hatch`) on a light fill, `light` (`wave.hatchOnDark`) on a
 * dark one.
 */
export type WaveHatchKind = 'dark' | 'light';

// The style properties from specs/dsl.md § Style Properties, including the
// roadmap-only knobs (`header-height`, `header-position`, `timeline-position`,
// `minor-grid`, `non-working`).
// Every one has a concrete value after resolution (theme + defaults fill gaps).
/**
 * The style keys an author set on an entity (`resolveAuthoredStyle`): only
 * those keys are present. Vocabulary entities and markers carry it so the
 * renderer draws them over the theme's own tokens.
 */
export type AuthoredStyle = Partial<ResolvedStyle>;

export interface ResolvedStyle {
    bg: string; // hex or 'none'
    fg: string; // hex
    text: string; // hex
    border: BorderKind;
    icon: string; // identifier like 'linear' | 'github' | 'jira' | 'generic' | 'none'
    shadow: ShadowKind;
    font: FontFamily;
    weight: FontWeight;
    italic: boolean;
    textSize: SizeBucket; // 'none'..'xl'
    padding: SizeBucket; // 'none'..'xl'
    spacing: SizeBucket; // 'none'..'xl'
    headerHeight: SizeBucket; // 'none'..'xl'
    cornerRadius: SizeBucket; // 'none'..'xl'|'full'
    bracket: BracketKind;
    headerPosition: HeaderPosition;
    /**
     * Glyph used as the suffix on capacity numbers (`5×`, `5 [person]`, etc.).
     * Stores the raw value as the author wrote it: a built-in icon name
     * (`'multiplier'`, `'person'`, ...), a custom symbol id declared via
     * `symbol` in config, or an inline Unicode literal (`'💰'`). The renderer
     * resolves built-in vs custom vs literal at paint time using
     * `ResolvedConfig.symbols` and the `BUILTIN_CAPACITY_ICONS` set.
     * Default `'multiplier'`.
     */
    capacityIcon: string;
    timelinePosition: TimelinePosition;
    minorGrid: boolean;
    /** Roadmap-only, from `default roadmap attribution-position:`. Default `auto`. */
    attributionPosition: AttributionPosition;
    /**
     * How a calendar's non-working days are drawn (roadmap-only, from
     * `default roadmap non-working:`). Default `'hide'`; a surface option
     * overrides it (`LayoutOptions.nonWorking`).
     */
    nonWorking: NonWorkingDisplay;
    /**
     * The properties whose text the entity leaves out (`hide:`,
     * specs/dsl.md): any of `remaining`, `duration`, `size`, `owner`,
     * `capacity` on an item's meta line, `owner` or `capacity` on a
     * swimlane's frame tab, `owner` on a group's or parallel's header.
     * Default empty; `hide:none` sets it back to empty.
     */
    hide: readonly string[];
}

export interface BoundingBox {
    x: number;
    y: number;
    width: number;
    height: number;
}

/**
 * Calendar-resolved view of a `size NAME ["TITLE"] effort:LITERAL`
 * declaration. Built once per layout from the AST `SizeDeclaration`s
 * collected by the include-resolver and the active calendar (which
 * decides how many days a literal like `2w` maps to). Items reference
 * these via `LayoutContext.sizes` rather than walking the AST +
 * calendar each time they need an effort.
 *
 * `effortLiteral` keeps the raw literal so callers can show the size's
 * effort string (`"2w"`) on tooltips without re-formatting from
 * `effortDays`.
 *
 * `title` is the optional author-provided display label. The on-bar
 * size chip prefers `title` when present, falling back to `name` (the
 * id) verbatim — both rendered with the case the author typed. See
 * specs/rendering.md § Item size chip.
 */
export interface ResolvedSize {
    name: string;
    title?: string;
    effortDays: number;
    effortLiteral: string;
}

export interface Point {
    x: number;
    y: number;
}

// Header + attribution mark + optional logo.
export interface PositionedLogo {
    // Drawn box in canvas coordinates. Its aspect ratio matches the asset's,
    // so the logo fills it exactly.
    box: BoundingBox;
    assetRef?: string; // path as declared in DSL; renderer resolves via AssetResolver
    // The asset's own size (SVG width/height or viewBox, raster pixels),
    // which the renderer scales from.
    intrinsic?: { width: number; height: number };
}

export interface PositionedHeader {
    box: BoundingBox;
    position: HeaderPosition; // 'beside' | 'above'
    title: string; // empty string if no title set
    author?: string;
    // Word-wrapped title and author lines, sized to the resolved card
    // width (title text wraps when it exceeds HEADER_BESIDE_MAX_WIDTH_PX
    // minus padding). The renderer stacks them inside `cardBox` and does
    // not need to do any text measurement of its own.
    titleLines: string[];
    authorLines: string[];
    /**
     * The roadmap's `owner:` lines, below the author's, the first led by a
     * person or people glyph (`ownerKind`); empty without `owner:`.
     */
    ownerLines: string[];
    /** What `owner:` names, for the glyph; set exactly when `ownerLines` is non-empty. */
    ownerKind?: OwnerKind;
    /** The owner's own style, as `PositionedSwimlane.ownerStyle`; omitted when unstyled. */
    ownerStyle?: AuthoredStyle;
    /** What the owner's `icon:` draws for the glyph, as `PositionedSwimlane.ownerIcon`. */
    ownerIcon?: OwnerIcon;
    /**
     * The roadmap's `link:` as the item's link tile, after the title's last
     * line: `offsetX` from the text column's left x. Omitted without an
     * allowed `link:`; the renderer also drops it under `noLinks`.
     */
    link?: HeaderLinkTile;
    // Bounding box of the visible white card inside `box`. The card hugs
    // its content (width = max line width + padding, clamped to MIN..MAX;
    // height grows for wrapped lines). A zero-size box when the header draws
    // no card (`roadmap id ""` with no author, owner, link, logo or icon).
    cardBox: BoundingBox;
    logo?: PositionedLogo;
    // Offset applied to every title and author line, set only when a logo
    // shares the card: `x` clears the logo, `y` centers the text block
    // when the logo made the card taller than the text needs.
    textInset?: Point;
    /**
     * The roadmap's `icon:`, ahead of the title's first line, which starts
     * `HEADER_TITLE_ICON_PX` and `ENTITY_ICON_GAP_PX` further right; a first
     * line of `''` is the icon alone. Omitted without one.
     */
    icon?: EntityIcon;
    style: ResolvedStyle;
    /**
     * The "Powered by nowline" mark's box, where the model draws it: in the
     * last swimlane's label column, in the header, or in the band under the
     * content (`PositionedRoadmap.attribution.slot`).
     */
    attributionBox: BoundingBox;
}

// A single tick on the timeline scale (e.g. "W1", "Q2", "Feb").
//
// `x` is the tick's BOUNDARY position (the start of the column the tick
// represents — also where the dotted grid line drops). `labelX` is where
// the label TEXT sits, centered horizontally within the column (i.e.
// halfway between this tick's x and the next tick's x). The final tick
// has no following column, so its `labelX` is undefined and the renderer
// skips drawing its label.
export interface PositionedTick {
    x: number;
    labelX?: number;
    label?: string; // undefined for thinned ticks
    major: boolean; // full-height major line vs short minor tick
}

export interface PositionedTimelineScale {
    box: BoundingBox;
    ticks: PositionedTick[];
    // Pixel-per-day used for all entities in the chart.
    pixelsPerDay: number;
    // Day 0 (the roadmap start date) is at x = originX.
    originX: number;
    startDate: Date;
    endDate: Date;
    labelStyle: ResolvedStyle;
    // Now-pill row sits at the very top of the timeline area (above the
    // date labels). Height is 0 when there's no now-line to draw.
    pillRowHeight: number;
    // Tick-label panel (the date headers). Always rendered when
    // `timelinePosition` is `top` or `both`; height is 0 when the
    // roadmap requested `bottom`-only and no top strip is wanted.
    tickPanelY: number;
    tickPanelHeight: number;
    // Marker row sits BELOW the top tick-label panel. Anchors + milestones
    // live here. The collision band sits ABOVE the in-row baseline so an
    // anchor colliding with a milestone can be bumped up. Height is 0 when
    // there are no markers to render — the renderer then omits the panel
    // entirely so we don't reserve dead space.
    markerRow: {
        y: number; // y of the in-row diamond center
        height: number; // total height of the marker row band (in-row + collision)
        collisionY: number; // y of the bumped-up diamond center
    };
    // Mirrored bottom tick-label panel. Populated when the roadmap's
    // resolved `timelinePosition` is `bottom` or `both`. Width and
    // x match the top panel (`box.x` / `box.width`); the renderer
    // emits the same fill, border, label color, and tick labels at
    // `bottomTickPanelY`. No now-pill, no marker row — the bottom strip
    // is purely a date reference for tall canvases.
    bottomTickPanelY?: number;
    bottomTickPanelHeight?: number;
    /**
     * The wave strip row (specs/waves.md §8.8): `WAVE_STRIP_HEIGHT_PX`
     * high, directly under the top tick panel (under the now-pill row
     * with `timeline-position:bottom`) and above the marker rows, which
     * move down by its height. Present only when some declared wave has
     * items (specs/waves.md §9.1); the mirrored bottom panel never has one.
     */
    waveStrip?: {
        y: number;
        height: number;
    };
    // When `true`, the renderer draws a faint dotted line at every tick
    // boundary (not just major ticks) using `theme.timeline.minorGridLine`.
    // Mirrors the roadmap's resolved `minor-grid` style property. Default
    // `false` preserves byte-stable output for existing roadmaps.
    minorGrid: boolean;
    /**
     * How the axis shows non-working days (specs/working-calendar.md §7):
     * `hide` collapses them to zero width, `show` draws them at full width.
     * Present, with `nonWorking`, only when the window holds a non-working
     * day.
     */
    nonWorkingDisplay?: NonWorkingDisplay;
    /** The window's non-working runs, left to right; see `PositionedNonWorkingRun`. */
    nonWorking?: PositionedNonWorkingRun[];
    /**
     * The window's labelled working exceptions, left to right; see
     * `PositionedWorkingException`. Omitted when there are none.
     */
    workingExceptions?: PositionedWorkingException[];
}

/**
 * One run of days that titled dated `working` rules turn from non-working
 * to working (specs/working-calendar.md §7.4, §7.5). It is labelled in the
 * marker row like a titled non-working run, but never drawn as a cut line
 * or a band: a working day removes no time.
 */
export interface PositionedWorkingException {
    /** The run's first day: its column start under `hide`, its day start under `show` (clamped to the window). */
    x: number;
    /** First day the rules turn (UTC midnight). */
    from: Date;
    /** Last day the rules turn, inclusive (UTC midnight). */
    through: Date;
    /** Titles of the titled dated working rules that turn a day of the run. */
    titles: string[];
    /** The titles joined with `, `, then ` · +Nd` for the N days turned. */
    label: string;
    /** Resolved placement of `label` in the marker row, like `PositionedNonWorkingRun.labelBox`. */
    labelBox?: BoundingBox;
    labelSide?: 'left' | 'right';
}

/**
 * One maximal run of non-working days in (or straddling) the window
 * (specs/working-calendar.md §7.5). Under `hide` its `width` is 0 and `x`
 * is the start of the next working day. Under `show` it spans its days,
 * with `x` and the right edge clamped to the window; `from` / `through`
 * keep the run's real dates.
 */
export interface PositionedNonWorkingRun {
    x: number;
    width: number;
    /** First non-working date of the run (UTC midnight). */
    from: Date;
    /** Last non-working date of the run, inclusive. */
    through: Date;
    /** Titles of the dated rules inside it; omitted for a plain weekend. */
    titles?: string[];
    /**
     * The marker-row label of a titled run: its titles joined with `, `,
     * then ` · Nd` for the N working days of the open-ended week the run
     * closes (dropped when N is 0). Omitted on a run without titles.
     */
    label?: string;
    /**
     * Resolved placement of `label` in the marker row, exactly like
     * `PositionedMilestone.labelBox` / `labelSide`. Omitted on a run
     * without titles.
     */
    labelBox?: BoundingBox;
    labelSide?: 'left' | 'right';
    /**
     * Set under `hide` on a titled run, at every scale: the renderer draws
     * the named cut line at `x` from the label row down through the chart
     * (spec §7.2, "a named seam always draws"). Independent of `seam`.
     */
    cut?: true;
    /**
     * Set at the days scale when the run lies strictly inside the chart and
     * no grid line is drawn at its x; the renderer draws a seam there.
     * Never set under `show`.
     */
    seam?: true;
    /**
     * Set under `show` at the days and weeks scales, or when the run has
     * titles: the renderer paints the run as a shaded band. Coarser scales
     * leave a plain weekend unpainted.
     */
    band?: true;
}

/**
 * How the now-pill is positioned relative to the now-line.
 *
 *   - `center` — pill centered on the line (default). Used when both
 *     edges have at least `NOW_PILL_WIDTH_PX/2` of clearance from the
 *     chart's left/right edges.
 *   - `flag-right` — line at the pill's left edge, pill extends to the
 *     right with the right side rounded and the label left-aligned.
 *     Used when the line lands close enough to `chartLeftX` that a
 *     centered pill would overlap the header card / canvas left edge.
 *   - `flag-left` — line at the pill's right edge, pill extends to the
 *     left with the left side rounded and the label right-aligned.
 *     Used when the line lands close enough to `chartRightX` that a
 *     centered pill would clip past the canvas right edge.
 *
 * In both flag modes the squared edge IS the now-line, so the pill
 * visually anchors to the line without growing the canvas.
 */
export type NowPillMode = 'center' | 'flag-right' | 'flag-left';

export interface PositionedNowline {
    x: number;
    // Top of the vertical red line. Sits at the BOTTOM of the now-pill —
    // just above the tick-label panel — so the line drops through the
    // date headers and any marker row, into the chart.
    topY: number;
    // Bottom of the vertical red line (chart bottom).
    bottomY: number;
    // Top edge of the pill rectangle. Pill height is fixed in the
    // renderer; the layout reserves the space at the very top of the
    // timeline area so the pill sits ABOVE the date headers.
    pillTopY: number;
    /** How the pill aligns to the line (see `NowPillMode`). */
    pillMode: NowPillMode;
    /**
     * Locale-resolved string painted inside the pill (`'now'` for `en-US`,
     * `'maint.'` for `fr`). Layout owns the locale lookup; the renderer
     * just paints the string. See `packages/layout/src/i18n.ts`.
     */
    label: string;
    /**
     * Width (px) of the pill. Floored at `NOW_PILL_WIDTH_PX` so en-US
     * (`'now'`) keeps its byte-stable 36 px footprint; longer locale
     * strings (e.g. `'maint.'` for fr) grow the pill to fit instead of
     * clipping. Computed in `buildNowline` from `estimateTextWidth(label)`.
     */
    pillWidth: number;
    style: ResolvedStyle;
}

/**
 * One inline-date pin (`after:DATE` / `before:DATE`) attached to an entity.
 * The renderer paints a small calendar glyph at `glyphTopLeft` with side
 * length `glyphSize`, fills with the entity's resolved meta color, and emits
 * a `<title>` child carrying `isoDate` for native browser tooltips. There is
 * no inline date caption — see specs/rendering.md "Inline-date glyph".
 *
 * `side` decides which corner the glyph belongs in (top-LEFT for `after`,
 * top-RIGHT for `before`). The validator enforces "at most one inline date
 * per direction" so `inlineDatePins` carries 0..2 entries.
 *
 * `spilled === true` means the entity (item bar) was too narrow to host the
 * glyph inside its decoration row, so `glyphTopLeft` points at the spill
 * column outside the bar instead. Group and parallel containers never spill;
 * they always have room for the glyph in their bounding box.
 */
export interface InlineDatePin {
    side: 'after' | 'before';
    isoDate: string;
    glyphTopLeft: Point;
    glyphSize: number;
    spilled: boolean;
}

/**
 * What an entity's `icon:` draws (`resolveEntityIcon`): a library icon by
 * name, drawn as SVG in `currentColor`, or text (a `symbol`'s `unicode:`,
 * an inline literal, `×` for `multiplier`).
 */
export type EntityIcon = { kind: 'svg'; name: string } | { kind: 'text'; text: string };

/**
 * An owner's `icon:`, which replaces its person or people glyph
 * (`PositionedSwimlane.ownerIcon`): the icon, or `none` to drop the glyph.
 */
export type OwnerIcon = EntityIcon | { kind: 'none' };

/** One run of an item's meta line; `style` is set on a styled token only. */
export interface MetaRun {
    /** The run's text; empty for a token that shows only its icon. */
    text: string;
    style?: AuthoredStyle;
    /** The token's `icon:` (a size's, person's or team's), drawn before its text. */
    icon?: EntityIcon;
    /** Where the icon starts, px from the meta line's x; set exactly when `icon` is. */
    iconX?: number;
    /**
     * Where the run's text starts, px from the meta line's x, when it has to
     * clear an icon before it (the token's own, or the icon-only token just
     * before it); omitted when the text flows on from the run before.
     */
    x?: number;
}

export interface PositionedItem {
    kind: 'item';
    id?: string;
    /**
     * The full, unwrapped title exactly as authored, explicit line breaks
     * included (`"Technology\nSelection"` keeps its newline here). Always
     * present, wrapped or not.
     */
    title: string;
    /**
     * The title split into the lines the renderer paints, one `<text>` per
     * line. Present when the painted lines differ from `[title]`:
     *
     *   - the title word-wrapped INSIDE the bar (`length === 2`, at most
     *     `ITEM_CAPTION_TITLE_MAX_LINES`), or
     *   - the title carries explicit `\n` breaks (any `length >= 2`, in-bar
     *     or spilled to the right of the bar). Lines are trimmed, leading
     *     and trailing empty lines are dropped, interior empty lines stay as
     *     blank entries. An explicit title never auto-wraps.
     *
     * Omitted for a one-line title, and for a break-free title that spilled
     * to the right (always one line), unless the caption cap at the chart's
     * end truncated it (`titleTruncated`). Line `n` (0-based) sits at baseline
     * `ITEM_CAPTION_TITLE_BASELINE_OFFSET_PX + n * ITEM_CAPTION_TITLE_LINE_HEIGHT_PX`
     * from the bar's top, and the meta line follows at
     * `itemCaptionMetaBaselineOffset(titleLines.length)`. A multi-line
     * caption with a meta line grows the bar (`box.height`) by 16px per
     * extra line.
     */
    titleLines?: string[];
    /**
     * True when a spilled caption that would run past the axis end was
     * capped at the overhang budget past it: `titleLines` carries the lines truncated
     * with `…`, and the renderer gives the bar the full `title` as its
     * `<title>` tooltip (specs/rendering.md § "Caption cap at the chart's
     * end"). Omitted otherwise.
     */
    titleTruncated?: true;
    box: BoundingBox;
    /**
     * The bars of an item with a real gap, left to right: present only with
     * two or more stretches (specs/break.md §6). `box` stays the hull (first
     * stretch's left to last stretch's right), so the packer, arrows and every
     * consumer of one box keep working. An outer end keeps its seam; a side
     * that faces a gap sits exactly on the stop or resume date. An item whose
     * breaks all collapse has none and is positioned as a plain item. `work`
     * is the stretch's working days (the item's total is their sum), which
     * the progress fill allocates by: progress is a share of the work, not of
     * the painted width.
     */
    stretches?: Array<{ x: number; width: number; work: number }>;
    /**
     * Where the caption cluster (title, meta, link icon, footnotes, dot, chips
     * outside) sits, only with `stretches` (specs/break.md §6): `inside` the
     * first stretch, `gap` (spilled into the first gap, right of the first
     * stretch) or `last` (a normal spill right of the last stretch, which
     * raises `NL.I1000`). Everything in the bar is laid out against the first
     * stretch.
     */
    captionPlacement?: 'inside' | 'gap' | 'last';
    /**
     * One localized line per gap, `Paused 2026-02-02 to 2026-02-23`, appended
     * to the bar's tooltip. Present only with `stretches`.
     */
    pauseTooltips?: string[];
    /**
     * The item's dates in x: its scheduled start and end through the time
     * scale. The bar (`box`) is drawn inside them, a seam in from each
     * (specs/true-width-layout.md §3.1); dependency arrows and milestone
     * slack lines read them (§3.4, §3.5).
     */
    dateSpan: { startX: number; endX: number };
    status: StatusKind;
    /**
     * The status dot's resolved colour: the theme's `statusDot.onLight` or
     * `onDark` entry for `status`, picked by the luminance of `style.bg`
     * (`statusDotColor` in `status-dot.ts`).
     */
    statusDotColor: string;
    progressFraction: number; // 0..1; 1 == fully filled
    footnoteIndicators: number[]; // 1-based superscript numbers, empty when no footnotes
    /**
     * The footnote run as painted: `"4,12"`, or `"1,2,+"` past three
     * numbers (`footnoteRunText`). In the bar it ends
     * `itemFootnoteInsetRightPx(!statusHidden)` from the right edge; spilled
     * it starts at `footnoteSpillStartX`. Omitted without footnotes.
     */
    footnoteText?: string;
    labelChips: PositionedLabelChip[];
    /** Inline-date pins attached to this item (`after:DATE` / `before:DATE`).
     *  Empty (or undefined) when the item has no inline-date pins. See
     *  `InlineDatePin` and specs/rendering.md "Inline-date glyph". */
    inlineDatePins?: InlineDatePin[];
    /** True when the chip row's natural total width exceeded the bar's
     *  effective inner width and the whole row spilled past the bar's
     *  right edge. The chips' `box.x` already reflects the spilled
     *  position; this flag exists for the row-packer to reserve the
     *  spilled extent and for the renderer / debug overlays to know
     *  the row sits outside the bar's painted footprint. */
    chipsOutside: boolean;
    /** Logical right x reached by the chip row, INCLUDING the chips
     *  whether painted inside or outside the bar. Equals the start x
     *  when there are no chips. The row-packer's spill reservation
     *  uses this to grow the chart canvas / bump siblings. */
    chipsRightX: number;
    linkIcon?: LinkIconKind;
    linkHref?: string;
    hasOverflow: boolean; // true when before: forced the item past its natural end
    overflowBox?: BoundingBox; // the offending tail, flagged red
    // The id of the `before:` cap the item overran (`NL.I1003`).
    overflowAnchorId?: string;
    // The tail's `past <id>` label: its centre x and text. Omitted when the
    // part of the tail clear of an in-bar caption is too narrow for it.
    overflowLabel?: { x: number; text: string };
    owner?: string; // owner id (person/team) for annotation
    description?: string;
    // Pre-formatted secondary line shown under the title inside the item bar
    // (e.g. "1w" or "2w — 50% left"). Layout assembles this so the
    // renderer stays palette-and-string-dumb.
    metaText?: string;
    /**
     * `metaText` cut into runs where a token carries its own style: a size
     * token styled by its `size` declaration, an owner styled by its
     * `person` or `team` (`text`, `font`, `weight`, `italic`). The runs'
     * texts join to `metaText`. Omitted when no token is styled.
     */
    metaRuns?: MetaRun[];
    // True when the title OR the meta line is wider than the bar's inner
    // padded width AND a word-wrap of the title can't make it fit (see
    // `titleLines`). We treat title + meta as an atomic block: if either
    // one wouldn't fit inside the bar, BOTH get drawn beside the bar
    // (stacked, just past its right edge) so they read as one caption
    // rather than splitting across the bar boundary. The layout also
    // bumps the next item to a fresh row so the spilled caption has
    // empty space to occupy. A title that wrapped inside the bar has
    // `textSpills === false` and reserves no spill extent.
    textSpills: boolean;
    /** True when the bar is too narrow to host the status dot inside
     *  with its full inset (`MIN_BAR_WIDTH_FOR_DOT_PX`). The dot
     *  renders in the spill column to the right of the bar instead
     *  of overshooting the bar's left edge. */
    dotSpills: boolean;
    /** True when the bar is too narrow to host the link-icon tile
     *  inside without colliding with the status dot column
     *  (`itemLinkIconSpills`). The icon spills out and
     *  renders ahead of the (also-spilled) title so the icon stays
     *  visually attached to the title text. Implies `textSpills`. */
    iconSpills: boolean;
    /** True when the footnote run doesn't fit
     *  the bar's top row (`itemFootnoteRun`), or the bar is under
     *  `MIN_BAR_WIDTH_FOR_FOOTNOTE_PX`. The run then renders in the
     *  spill column trailing the title text instead of at the bar's
     *  upper-right corner. */
    footnoteSpills: boolean;
    /** Pre-computed x positions for the spilled decorations. `null`
     *  when the matching `*Spills` flag is false (decoration stays
     *  inside the bar at its inset-anchored position). */
    dotSpillCx: number | null;
    iconSpillX: number | null;
    /** Left x of the spilled footnote run (`footnoteText`, start-anchored)
     *  in the spill column; null when the run stays in the bar or is absent. */
    footnoteSpillStartX: number | null;
    /** Right edge of the spilled-decoration cluster (inclusive of
     *  spilled title and footnote glyphs). Used by the row-packer
     *  to size the row's spill reservation so the next chained item
     *  doesn't land underneath. */
    decorationsRightX: number;
    /**
     * The item's `icon:`, at the head of the title's first line (in-bar or
     * spilled), like an emoji and a space; omitted without one. A first
     * line that is `''` holds the icon alone, the title on line 2.
     */
    icon?: EntityIcon;
    /** The status's `icon:`, drawn in the status dot's place and colour; omitted without one. */
    statusIcon?: EntityIcon;
    /**
     * `hide:status`: the status dot (and a status `icon:`) is not drawn and
     * reserves no room. The status still tints the bar. Omitted when the dot draws.
     */
    statusHidden?: true;
    /**
     * Capacity suffix data when the item declares `capacity:N`. Null when
     * the item has no capacity, the value is non-positive, or the resolved
     * `capacity-icon` is `none` and no number should render either way.
     *
     * Renders alongside the item's `metaText` (or stand-alone when no meta
     * is present) per specs/rendering.md § Item capacity suffix. The `text`
     * is the formatted number (`'5'`, `'0.5'`, `'1.25'`); `icon` tells the
     * renderer which glyph to draw and whether to use the SVG library, the
     * `×` text node, or an inline literal.
     */
    capacity: PositionedCapacity | null;
    /**
     * The item's capacity when `hide:capacity` leaves its suffix out
     * (`capacity` is then null). Lane utilization still counts it. Omitted
     * otherwise.
     */
    hiddenCapacity?: number;
    /**
     * Resolved size when the item declared `size:NAME`. Null when the item
     * sized itself with a literal `duration:` or didn't declare a size at
     * all. Used by the renderer for the size chip on the meta line (m6) and
     * by the layout for capacity-aware duration derivation (m5).
     */
    size: ResolvedSize | null;
    style: ResolvedStyle;
    /**
     * Wave membership (specs/waves.md §8.7): `member` for an item with an
     * effective wave, `background` for one without. Set on every item, in
     * the main lanes and in isolated regions, when the roadmap declares
     * waves; omitted otherwise.
     */
    waveRole?: 'member' | 'background';
    /**
     * The hatch kind for the bar's fill (`waveHatchKind` in
     * `wave-hatch.ts`). Set exactly on background items; omitted otherwise.
     */
    waveHatch?: WaveHatchKind;
    /**
     * The hover tooltip line wave membership adds to the bar, localized
     * (`Background (no wave)`; specs/waves.md §9.3). Set only on
     * background items; omitted otherwise.
     */
    waveTooltip?: string;
    /**
     * Present when the item's `after:DATE` pin falls on a non-working day
     * and that pin set the start (NL.I1008, specs/working-calendar.md §6):
     * `key` / `pin` are the pin as written, `start` the working day the
     * item starts on (YYYY-MM-DD). Omitted when a later `after:` ref, the
     * lane cursor or a wave floor set the start.
     */
    nonWorkingPin?: { key: 'after'; pin: string; start: string };
    /**
     * Set when a render stopped at a date (`PositionedRoadmap.cut`) clipped
     * the bar at the cutoff: `box` (and the last of `stretches`) ends at
     * `cut.x`, open on the right. It keeps the bar as it was before the cut,
     * `width` and `stretches`, which the progress strip is measured against
     * before it is clipped too. Omitted on a bar the cut left whole.
     */
    cutRight?: CutBar;
    /**
     * Set when a render started at a date (`PositionedRoadmap.cut.left`)
     * clipped the bar at the start bound: `box` (and the first of
     * `stretches`) starts at `cut.left.x`, open on the left. It keeps the
     * bar as it was before any cut, `x` included, so the progress strip is
     * measured from the bar's true start. Omitted on a bar the left cut
     * left whole.
     */
    cutLeft?: CutBar;
    /**
     * Set when a cut slices the caption instead of fitting it
     * (specs/render-from.md D12): the caption (title and meta lines, the
     * footnote run, a spilled status dot) is drawn where the uncut render
     * draws it and clipped to `fromX` .. `toX`, so the cut line cuts through
     * the text and no ellipsis is added. The title keeps its full text in the
     * file. `textX` is where the caption starts when that is not where the bar
     * now puts it (a left cut moved the bar). Omitted when the caption fits or
     * spills whole.
     */
    captionCut?: { textX?: number; fromX?: number; toX?: number };
    /**
     * Set when the start bound falls inside a break's gap and the bar's first
     * visible stretch lies right of it (specs/render-from.md D9, as changed by
     * C6): the x of the cut, where the gap's dotted line starts and runs to
     * the first visible stretch. Omitted otherwise.
     */
    leadGapFromX?: number;
    /**
     * Set when the end bound falls inside a break's gap and the last visible
     * stretch lies left of it (specs/render-cutoff.md, the right-hand mirror
     * of `leadGapFromX`): the x of the cut, where the gap's dotted line ends,
     * running on from the last visible stretch. That stretch keeps its closed
     * gap edge instead of the open end a cut through a stretch draws. Omitted
     * otherwise.
     */
    trailGapToX?: number;
}

/**
 * A bar the cut clipped, as it was before the cut (`PositionedItem.cutRight`,
 * `PositionedItem.cutLeft`). On a bar cut on both sides both hold the same
 * uncut bar.
 */
export interface CutBar {
    /** The bar's true start; set on `cutLeft` only (a right cut keeps `box.x`). */
    x?: number;
    width: number;
    stretches?: Array<{ x: number; width: number; work: number }>;
}

/**
 * Positioned capacity suffix shared by `PositionedItem` and (in m7) the lane
 * frame-tab badge. The shape stays small and serializable: a formatted number
 * string plus a discriminated union for the glyph. The renderer paints both.
 *
 * `icon === null` means the resolved `capacity-icon` was `'none'` — render
 * the bare number with no glyph or separator.
 */
export interface PositionedCapacity {
    /** Numeric capacity, post-percent-sugar conversion (e.g. `50%` → 0.5). */
    value: number;
    /** Display string per spec number-formatting rules (`'5'`, `'0.5'`). */
    text: string;
    /** Resolved glyph instruction, or `null` when the icon is `'none'`. */
    icon: ResolvedCapacityIconRef | null;
    /**
     * For a built-in SVG icon (person, people, points, time): the px terms
     * that, added in order to the start x of the text run the suffix is
     * painted in (the item caption x, or the lane badge x), give the icon's
     * x, from `capacityIconDxTerms`. Kept apart so the sum rounds the same
     * as adding each width to x in turn. Omitted for every other glyph,
     * which paints inside the `<text>`.
     */
    iconDxTerms?: readonly number[];
}

/**
 * Renderer-facing capacity-icon reference. Mirrors the layout-internal
 * `ResolvedCapacityIcon` from `capacity.ts` but lives in the shared
 * positioned-model types so the renderer can read it without importing
 * layout internals.
 */
export type ResolvedCapacityIconRef =
    | { kind: 'builtin'; name: 'multiplier' | 'person' | 'people' | 'points' | 'time' }
    | { kind: 'literal'; text: string };

export type LinkIconKind = 'linear' | 'github' | 'jira' | 'generic' | 'none';

/** What an `owner:` names, for the glyph that leads it: a person, or a team (or an unknown id). */
export type OwnerKind = 'person' | 'team';

/** A drawn link: the tile's colour family and the href it opens. */
export interface LinkTarget {
    icon: Exclude<LinkIconKind, 'none'>;
    href: string;
}

/** The roadmap header's link tile, placed after the title's last line. */
export interface HeaderLinkTile extends LinkTarget {
    /** Left x of the tile, measured from the text column's left x. */
    offsetX: number;
}

/** A link tile at a fixed canvas position (swimlane frame tab, footnote entry). */
export interface PositionedLinkTile extends LinkTarget {
    /** Top-left of the tile. */
    x: number;
    y: number;
}

export interface PositionedLabelChip {
    text: string;
    style: ResolvedStyle;
    // Chip box is laid out inside the item bar; coordinates are absolute.
    box: BoundingBox;
    /** The label's `icon:`, ahead of its text in the chip; omitted without one. */
    icon?: EntityIcon;
    /** Where the icon starts, px from `box.x`; set exactly when `icon` is. The
     *  text follows one `LABEL_CHIP_ICON_GAP_PX` past it. */
    iconDx?: number;
}

/**
 * Footnote superscripts at the right end of a group's or parallel's title
 * row (specs/rendering.md § Parallel and Group Rendering, "Footnote superscripts"). Placed by
 * `containerHeaderRightSlots`, so they never collide with a `before:` glyph.
 */
export interface ContainerHeaderFootnotes {
    /** 1-based footnote numbers, ascending. */
    numbers: number[];
    /** The painted run, `"1,2"` (`footnoteRunText`). */
    text: string;
    /** Right x of the run (`text-anchor: end`). */
    rightX: number;
    /** Baseline y of the numbers. */
    baselineY: number;
}

/**
 * A group's or parallel's `before:` overrun: its end in time (a group's last
 * child end, a parallel's latest track end) passes the earliest cap it names
 * (specs/rendering.md "Before Constraints").
 */
export interface ContainerOverrun {
    /** Where the red starts, running to the box's right edge: the earliest
     *  cap's x, or the box's left edge when the cap falls before it. */
    x: number;
    /** The cap as written: an id or an inline ISO date. */
    anchorId: string;
    /** The `past <cap>` caption in the header's title row, right-aligned
     *  (`text-anchor: end`) short of the `before:` glyph and footnote run;
     *  omitted without a header or when it would reach the title. */
    caption?: { text: string; rightX: number; baselineY: number };
}

export interface PositionedGroup {
    kind: 'group';
    id?: string;
    title?: string;
    /** The whole container: `box.y` is the header's top, `box.x` and
     *  `box.width` span exactly its children's dates
     *  (specs/true-width-layout.md §3.3). */
    box: BoundingBox;
    /** Header band height above the body (title, glyphs, bracket); 0 when
     *  there is no header. The body runs from `box.y + headerHeight` to the
     *  box's bottom. */
    headerHeight: number;
    children: PositionedTrackChild[];
    /** Inline-date pins attached to this group (`after:DATE` / `before:DATE`).
     *  See `InlineDatePin` and specs/rendering.md "Inline-date glyph". */
    inlineDatePins?: InlineDatePin[];
    /** Footnotes whose `on:` names this group; omitted when none. */
    headerFootnotes?: ContainerHeaderFootnotes;
    /** The `owner:` display name, after the title in the header; omitted without one. */
    owner?: string;
    /** What `owner` names, for its glyph; set exactly when `owner` is. */
    ownerKind?: OwnerKind;
    /** The owner's own style, as `PositionedSwimlane.ownerStyle`; omitted when unstyled. */
    ownerStyle?: AuthoredStyle;
    /** What the owner's `icon:` draws for the glyph, as `PositionedSwimlane.ownerIcon`. */
    ownerIcon?: OwnerIcon;
    /** The group's own `icon:`, ahead of its title in the header; omitted without one. */
    icon?: EntityIcon;
    style: ResolvedStyle;
    /**
     * True for an untitled group with no `style:`, no footnote naming it and
     * no owner (the `default group owner:` included) that carries `wave:`,
     * in a roadmap with waves (`labels:` doesn't count, NL.W0706): it only assigns wave
     * membership, so the renderer draws nothing for it (specs/waves.md §9.7).
     * Omitted otherwise.
     */
    waveOnly?: true;
    /** The `before:` overrun; omitted when the group meets its caps. */
    overrun?: ContainerOverrun;
    /**
     * Set when the cut (`PositionedRoadmap.cut`) clipped the box at the
     * cutoff: its body is open on the right. Omitted otherwise.
     */
    cutRight?: true;
    /**
     * Set when the left cut (`PositionedRoadmap.cut.left`) clipped the box
     * at the start bound: its body is open on the left and its header
     * starts at the cut. Omitted otherwise.
     */
    cutLeft?: true;
}

export interface PositionedParallel {
    kind: 'parallel';
    id?: string;
    title?: string;
    /** The whole container, as `PositionedGroup.box`. */
    box: BoundingBox;
    /** Header band height above the body, as `PositionedGroup.headerHeight`. */
    headerHeight: number;
    children: PositionedTrackChild[]; // sub-tracks stacked vertically
    /** Inline-date pins attached to this parallel (`after:DATE` / `before:DATE`).
     *  See `InlineDatePin` and specs/rendering.md "Inline-date glyph". */
    inlineDatePins?: InlineDatePin[];
    /** Footnotes whose `on:` names this parallel; omitted when none. */
    headerFootnotes?: ContainerHeaderFootnotes;
    /** The `owner:` display name, as `PositionedGroup.owner`. */
    owner?: string;
    /** What `owner` names, as `PositionedGroup.ownerKind`. */
    ownerKind?: OwnerKind;
    /** The owner's own style, as `PositionedGroup.ownerStyle`. */
    ownerStyle?: AuthoredStyle;
    /** What the owner's `icon:` draws, as `PositionedGroup.ownerIcon`. */
    ownerIcon?: OwnerIcon;
    /** The parallel's own `icon:`, as `PositionedGroup.icon`. */
    icon?: EntityIcon;
    style: ResolvedStyle;
    /** The `before:` overrun, as `PositionedGroup.overrun`. */
    overrun?: ContainerOverrun;
    /** As `PositionedGroup.cutRight`. */
    cutRight?: true;
    /** As `PositionedGroup.cutLeft`. */
    cutLeft?: true;
}

export type PositionedTrackChild = PositionedItem | PositionedParallel | PositionedGroup;

export interface PositionedSwimlane {
    id?: string;
    title: string; // display name; falls back to id
    box: BoundingBox;
    bandIndex: number; // zero-based; even/odd drives tint
    children: PositionedTrackChild[];
    nested: PositionedSwimlane[]; // recursive sub-swimlanes
    style: ResolvedStyle;
    // Owner display string ("Platform Team", "Sam Chen") rendered inside
    // the frame tab. Resolved from team/person id → title (nested teams
    // included); the bare id when it names neither.
    owner?: string;
    /**
     * What `owner` names, for the glyph that leads it in the frame tab:
     * `person` for a declared person, `team` otherwise (a team, or an id
     * that names neither). Set exactly when `owner` is.
     */
    ownerKind?: OwnerKind;
    /**
     * The owner's own style, from its `person` or `team` declaration:
     * `text` colours the name and its glyph, `font`, `weight` and `italic`
     * set the name, and `icon` replaces the glyph. Omitted when unstyled.
     */
    ownerStyle?: AuthoredStyle;
    /**
     * What the owner's `icon:` draws in place of the person / people glyph:
     * a library icon by name, a text glyph (a symbol's `unicode:`, an inline
     * literal, `×` for `multiplier`), or nothing (`none`). Omitted when the
     * owner sets no icon, or one the library has no drawing for, and the
     * glyph stays.
     */
    ownerIcon?: OwnerIcon;
    /**
     * The lane's own `icon:`, ahead of its title in the frame tab
     * (`tab.iconX`); omitted without one, or without a tab.
     */
    icon?: EntityIcon;
    /**
     * The lane's `link:` as the item's link tile, in the frame tab right of
     * the title (`tab.linkX`). Omitted without an allowed `link:`; the
     * renderer also drops it under `noLinks`.
     */
    link?: PositionedLinkTile;
    // Footnote indicator numbers attached to this swimlane (via `on:` in the
    // footnote declaration). Rendered in the upper-right of the frame tab.
    footnoteIndicators: number[];
    /**
     * Lane-level capacity badge data when the swimlane declares
     * `capacity:N`. Null when no capacity is set or the value parses to
     * zero. The renderer paints the badge inside the frame tab after the
     * owner badge (or after the lane title when no owner is present),
     * per specs/rendering.md § Lane capacity badge.
     *
     * `capacity-icon:none` resolves to `icon: null` here (just the bare
     * number renders, no glyph) but the badge still appears. `hide:capacity`
     * sets this to null and keeps the utilization underline, which reads
     * the capacity on its own.
     */
    capacity: PositionedCapacity | null;
    /**
     * The frame tab's geometry, from `frameTabGeometry` with the lane's
     * box x, its title, the owner display title and the capacity badge and
     * footnote-indicator widths. Layout sizes the tab's collision box from
     * it and the renderer draws it as is. Null when the lane has no title.
     */
    tab: FrameTabGeometry | null;
    /**
     * Tri-state utilization underline data when the lane declares
     * `capacity:` AND has at least one item contributing load AND has not
     * opted out of every color band via `utilization-*-at:none`. Null
     * otherwise — the renderer paints no underline.
     *
     * Computed in m12 by `computeLaneUtilization` (see
     * `lane-utilization.ts`) per specs/rendering.md § Lane utilization
     * underline. The renderer paints one rectangle per coalesced segment
     * along the bottom edge of the band, colored from the resolved theme's
     * `swimlane.utilizationOk` / `…Warn` / `…Over` tokens.
     */
    utilization: PositionedLaneUtilization | null;
    /**
     * The overrun of this swimlane's `before:` cap: from the cap (or from its first work
     * when it starts past the cap) to its duration end, over the full band height.
     * The renderer tints it behind the children with the item tail's
     * colours (specs/rendering.md "Before Constraints"). Omitted when the
     * swimlane has no cap or ends by it.
     */
    overflowBox?: BoundingBox;
    /** The `before:` element that set the overrun's cap (`NL.I1003`). */
    overflowAnchorId?: string;
    /**
     * Set on every lane of a cut model (`PositionedRoadmap.cut`): a lane
     * spans the whole axis, so the cut always crosses it, and the cut line
     * marks its right end. Omitted otherwise.
     */
    cutRight?: true;
    /**
     * Set on every lane of a model cut on the left (`PositionedRoadmap.cut.left`).
     * The lane keeps its tab, owner and badge left of the axis. Omitted otherwise.
     */
    cutLeft?: true;
}

/**
 * One classification for a lane utilization segment. `green` includes the
 * zero-load case so the underline reads as a continuous health bar; the spec
 * intentionally avoids a separate "idle" color.
 */
export type UtilizationClassification = 'green' | 'yellow' | 'red';

/**
 * One half-open `[startX, endX)` segment of the lane's utilization underline,
 * pre-classified for the renderer. Adjacent same-classification segments are
 * coalesced upstream so the renderer paints one rectangle per visible color
 * band rather than per event boundary.
 *
 * `load` is the absolute concurrent capacity at this segment (sum of active
 * items' `capacity:` values). Useful for tooltips and debug overlays; the
 * paint color is determined by `classification` alone.
 */
export interface PositionedUtilizationSegment {
    startX: number;
    endX: number;
    load: number;
    classification: UtilizationClassification;
}

/**
 * Resolved utilization model for a swimlane. Carries the segment list plus
 * the resolved thresholds and capacity so downstream consumers (renderer,
 * tooltips, exporters) can describe the model without re-resolving config.
 *
 * `warnFraction` / `overFraction`: each is either a positive fraction of
 * `capacityValue` (the lane paints that color band when load reaches the
 * fraction) or `null` to mean "this color band is opted out via
 * `utilization-*-at:none`".
 */
export interface PositionedLaneUtilization {
    segments: PositionedUtilizationSegment[];
    capacityValue: number;
    warnFraction: number | null;
    overFraction: number | null;
}

/** A marker's footnote run after its label (specs/rendering.md § Footnotes). */
export interface MarkerFootnoteRun {
    text: string;
    width: number;
}

export interface PositionedAnchor {
    id?: string;
    title: string;
    center: Point; // diamond center (post-collision-resolution)
    radius: number;
    style: ResolvedStyle;
    // Non-binding predecessor edges: small arrows from prior items, drawn by renderer.
    predecessorPoints: Point[];
    // Vertical span of the anchor's "cut line" through the swimlane area,
    // drawn by the renderer after items so it overlays the lane fills.
    cutTopY: number;
    cutBottomY: number;
    // True when this anchor was bumped above the in-row baseline because a
    // milestone shares the same x-column.
    bumpedUp: boolean;
    // Resolved label placement. The marker-row packer decides whether the
    // title sits to the right (default) or the left of the diamond, and
    // whether the entity drops to a lower row to avoid colliding with
    // earlier markers' label boxes. Renderer uses `labelBox.x/y` directly
    // (start-anchored text) — no further geometry decisions.
    labelBox: BoundingBox;
    labelSide: 'left' | 'right';
    /**
     * Footnotes whose `on:` names the anchor: the run's text (`"1,3"`) and
     * width. It ends at `labelBox`'s right end, which includes it; the
     * label text takes the rest. Omitted without footnotes.
     */
    footnoteRun?: MarkerFootnoteRun;
    /**
     * The keys the anchor's style chain sets that an anchor draws: `bg`
     * fills the diamond, `fg` outlines it and colours the cut line,
     * `border` dashes the cut line, `shadow` shades the diamond, and
     * `text`, `font`, `weight`, `italic` set the label. Omitted when none
     * is set.
     */
    authored?: AuthoredStyle;
    /**
     * Its `icon:`, between the diamond and the label (mirrored when the
     * label flips left); `labelBox` includes it. Omitted without one.
     */
    icon?: EntityIcon;
    /**
     * The anchor's `date:` (YYYY-MM-DD) when it falls on a non-working day
     * the axis hides; the renderer surfaces it as a `<title>`. Omitted on a
     * working day and under a calendar with no non-working days.
     */
    hiddenDate?: string;
}

export interface PositionedMilestone {
    id?: string;
    title: string;
    center: Point;
    radius: number;
    fixed: boolean; // true for date: style, false for after: style
    // One slack arrow per non-binding predecessor. Each entry's (x, y) is
    // the predecessor's right-edge midpoint; the arrow runs horizontally
    // from there to (center.x - 6) at y. Empty / undefined when the
    // milestone has zero or one predecessor.
    slackArrows?: Array<{ x: number; y: number }>;
    isOverrun: boolean; // true when the aggregated predecessor end exceeds `date:`
    /**
     * Where an overrun dated milestone actually lands: the end of its
     * latest predecessor or overrunning wave. `center` stays on the
     * planned date; the renderer draws that diamond in the overrun colour,
     * a dotted span on the same row to a second diamond at `slip.x`, and
     * puts the label and the cut line there (specs/rendering.md,
     * Milestones). Omitted when the milestone does not overrun, or when
     * the two diamonds would meet.
     */
    slip?: { x: number };
    style: ResolvedStyle;
    // Vertical span of the milestone's cut line through the swimlane area.
    cutTopY: number;
    cutBottomY: number;
    // See PositionedAnchor.labelBox — same packing logic applies.
    labelBox: BoundingBox;
    labelSide: 'left' | 'right';
    /** As `PositionedAnchor.footnoteRun`. */
    footnoteRun?: MarkerFootnoteRun;
    /**
     * As `PositionedAnchor.authored`, for the diamond where the milestone
     * lands, its label and its cut line. The overrun colour of a missed
     * date stays the theme's: it marks the slip, not the milestone.
     */
    authored?: AuthoredStyle;
    /**
     * Its `icon:`, between the diamond and the label (mirrored when the
     * label flips left); `labelBox` includes it. Omitted without one.
     */
    icon?: EntityIcon;
    /**
     * True when the diamond sits on a wave boundary (within 0.5 px of any
     * `S_k` or `E_k` other than the origin; specs/waves.md §9.2). The
     * boundary line carries the vertical, so the cut line is not drawn.
     * Omitted when false and when the roadmap has no waves.
     */
    onWaveBoundary?: boolean;
    /**
     * The wave that runs past this dated milestone: its `after:` lists the
     * wave and the wave's end `E_k` lies past `date:` (NL.I1007). The
     * latest-ending such wave; omitted when none.
     */
    overrunByWave?: string;
    /**
     * The milestone's own `date:` (YYYY-MM-DD), set together with
     * `overrunByWave`, so NL.I1007 never reads the date back off x.
     */
    overrunDate?: string;
    /**
     * The milestone's `date:` (YYYY-MM-DD) when it falls on a non-working
     * day the axis hides; the renderer surfaces it as a `<title>`. Omitted
     * on a working day, for after-only milestones, and under a calendar
     * with no non-working days.
     */
    hiddenDate?: string;
}

/**
 * Result of packing a marker-row entity (anchor or milestone) into the
 * dynamic row stack. `rowIndex == 0` is the in-row baseline; positive
 * indices push the diamond DOWN by `step` px each. The label box is
 * absolute and already accounts for left/right side flipping when the
 * preferred side would overflow the chart.
 */
export interface MarkerRowPlacement {
    rowIndex: number;
    centerY: number;
    labelBox: BoundingBox;
    labelSide: 'left' | 'right';
}

/**
 * Horizontal corridor occupied by a milestone's slack arrow. Sits at
 * the slack predecessor's row Y, running from the predecessor's right
 * edge to the milestone's column. Items whose natural placement would
 * intersect this band must drop to a row whose Y does not match `y`,
 * so the arrow has clear horizontal space to travel.
 */
export interface SlackCorridor {
    xStart: number; // slack pred's right edge (logical chart x)
    xEnd: number; // binding pred's right edge / milestone center.x
    y: number; // slack pred's slack-arrow attach y, in the chart's local frame
    slackPredId: string; // exempt from bumping (owns the arrow's origin)
    milestoneId: string;
}

export interface PositionedDependencyEdge {
    fromId: string;
    toId: string;
    /**
     * Orthogonal path on the dates (specs/true-width-layout.md §3.4): first
     * = source port, last = target port, where the arrowhead's tip lands.
     * Item and container sources route vertical, horizontal (in a gap
     * between rows), vertical; a target on its source's row and a marker
     * stub are one horizontal leg.
     */
    waypoints: Point[];
    /** The target waits on its source: the horizontal legs are dotted. */
    slack: boolean;
    /**
     * Arrowhead width across its leg, scaled down to the target's width;
     * a target narrower than `ARROW_HEAD_MIN_PX` gets a dot that wide
     * (`head: 'dot'`) instead (§8 O6). An edge the cut clipped
     * (`PositionedRoadmap.cut`) ends at the cutoff as a stub with no head
     * (`head: 'none'`).
     */
    headWidth: number;
    head: 'arrow' | 'dot' | 'none';
    style: ResolvedStyle;
}

export interface PositionedFootnoteIndicator {
    // Not a separate geometry in the chart — rendered as a superscript on the
    // host item. Kept in the model for completeness, keyed to the host item id.
    number: number;
    hostItemId: string;
    style: ResolvedStyle;
}

export interface PositionedFootnoteArea {
    box: BoundingBox;
    entries: PositionedFootnoteEntry[];
}

export interface PositionedFootnoteEntry {
    /**
     * The title of the isolated region the footnote comes from; the
     * renderer heads each region's run of entries with it. Omitted on the
     * host's own footnotes.
     */
    region?: string;
    /**
     * Baseline of the region's heading row, on the first entry of each
     * region's run only.
     */
    regionHeadingY?: number;
    number: number;
    /** Baseline of the entry's first row, where its number sits. */
    y: number;
    title: string;
    /** The title's rows: one unless it is wider than the panel. */
    titleLines: PositionedFootnoteLine[];
    description?: string;
    /**
     * The description's rows, the first led by `— `: beside the title when
     * its first word fits there, the rest wrapped at the title's x. Omitted
     * when the footnote has no description.
     */
    descriptionLines?: PositionedFootnoteLine[];
    /**
     * The footnote's `link:` as the item's link tile, after the title's last
     * row. Omitted without an allowed `link:`; the renderer also drops it
     * under `noLinks`.
     */
    link?: PositionedLinkTile;
    /**
     * The footnote's `owner:`, after the title (and its link tile) and
     * before the description. Omitted without one, and when its style sets
     * `text:none`.
     */
    owner?: PositionedFootnoteOwner;
    style: ResolvedStyle;
    /**
     * The keys the footnote's style chain sets that a footnote draws: `fg`
     * colours its number here and every superscript of it, `text` its title
     * and description, `font` both, `weight` and `italic` the title.
     * Omitted when none is set.
     */
    authored?: AuthoredStyle;
    /**
     * The footnote's `icon:`, ahead of its title's first row, which starts
     * past it (`titleLines[0].x`); a first row of `''` is the icon alone.
     * Omitted without one.
     */
    icon?: EntityIcon;
}

/** One row of footnote text, at its baseline. */
/**
 * A footnote entry's owner. It is one unit: the glyph leads the first line,
 * so it travels with the name when the whole owner does not fit beside the
 * title and drops to a row of its own; a name wider than the panel wraps
 * under its first line, past the glyph.
 */
export interface PositionedFootnoteOwner {
    kind: OwnerKind;
    /** Left x and baseline y of the glyph, on the first line; absent under `icon:none`. */
    glyph?: Point;
    /** The name's lines, each at its own x past the glyph. */
    lines: PositionedFootnoteLine[];
    /** The owner's own style, as `PositionedSwimlane.ownerStyle`; omitted when unstyled. */
    style?: AuthoredStyle;
    /** What the owner's `icon:` draws for the glyph, as `PositionedSwimlane.ownerIcon`. */
    icon?: OwnerIcon;
}

export interface PositionedFootnoteLine {
    x: number;
    y: number;
    text: string;
}

export interface PositionedIncludeRegion {
    sourcePath: string; // relative to the parent file
    label: string; // e.g. the child roadmap's title or basename
    box: BoundingBox;
    // Nested swimlanes laid out inside the region. They share the parent's
    // timeline (originX, pixelsPerDay) so cross-region dates align with the
    // tick row above the region.
    nestedSwimlanes: PositionedSwimlane[];
    style: ResolvedStyle;
    /**
     * Wave crossings over this region's background bars (specs/waves.md
     * §9.3, §9.8), re-emitted inside the region because its opaque fill
     * hides the global layers. Omitted when there are none.
     */
    waveCrossings?: PositionedWaveCrossing[];
    /**
     * The region's own anchors and milestones, in its own marker row
     * under the label tab; their cut lines stop at its last lane. Omitted
     * when it has none to draw.
     */
    anchors?: PositionedAnchor[];
    milestones?: PositionedMilestone[];
    /**
     * The region's own dependency edges, routed among its lanes. Omitted
     * when it has none.
     */
    edges?: PositionedDependencyEdge[];
    /**
     * Set when the cut (`PositionedRoadmap.cut`) ended the region's box at
     * the cutoff: its border is open on the right. Omitted otherwise.
     */
    cutRight?: true;
    /**
     * Reserved for a region open on the left at the start bound. Layout
     * doesn't set it: a region is kept whole on the left, as a lane is, its
     * tab and file chip left of the axis (specs/render-from.md, Deviations).
     */
    cutLeft?: true;
}

/**
 * One wave's solved span (specs/waves.md §5.1, §8.7), in declaration order.
 * Only present in a roadmap that declares waves.
 */
export interface PositionedWave {
    id: string;
    /** The wave's title, else its id. */
    title: string;
    /** 0-based declaration order. */
    index: number;
    /** `S_k` in logical px. */
    startX: number;
    /** `E_k` in logical px; equals `startX` for an empty wave. */
    endX: number;
    /** `S_k` as a whole UTC day. */
    startDate: Date;
    /** `E_k` as a whole UTC day, exclusive. */
    endDate: Date;
    /** Members placed in the main lanes and first-level isolated regions. */
    memberCount: number;
    /** True when the wave has no members (it spans no time). */
    empty: boolean;
    /**
     * The member that sets `E_k` (its id, else its title). Omitted when no
     * member's end equals `E_k` with `E_k > S_k` (§5.1 "Held by").
     */
    heldBy?: string;
    /** The wave's `after:` value that set `S_k`, when it beat `E_{k-1}`. */
    floorRef?: string;
    /**
     * 0-based position among the non-empty waves; drives the strip-cell
     * alternation (even: `wave.stripFill`, odd: `wave.stripFillAlt`), so
     * empty waves and gaps never break it. Omitted for an empty wave.
     */
    visibleOrdinal?: number;
    /** The wave's column: `startX..endX` × `chartTopY..swimlaneBottomY`. */
    columnBox: BoundingBox;
    /** The wave's strip cell (specs/waves.md §9.1). */
    strip: PositionedWaveStrip;
    /** Resolved colours (specs/waves.md §9.4). */
    style: PositionedWaveStyle;
    /** 1-based numbers of the footnotes whose `on:` names this wave, ascending. */
    footnoteIndicators: number[];
    /**
     * Set when the cut (`PositionedRoadmap.cut`) clipped the wave's column
     * and strip box at the cutoff: no boundary line closes it on the right.
     * `endX` and `endDate` stay the wave's own. Omitted otherwise.
     */
    cutRight?: true;
    /**
     * Set when the left cut (`PositionedRoadmap.cut.left`) clipped the
     * wave's column and strip box at the start bound: no boundary line on
     * the left. `startX` and `startDate` stay the wave's own. Omitted otherwise.
     */
    cutLeft?: true;
}

/** One wave's strip cell (specs/waves.md §9.1). */
export interface PositionedWaveStrip {
    /** `startX..endX` at `waveStrip.y`; zero width for an empty wave. */
    box: BoundingBox;
    /** The label text; omitted when `labelKind` is `none`. */
    label?: string;
    /**
     * The painted cell: `box` clipped to the timeline's backing panel and
     * inset by `WAVE_CELL_INSET_PX` (half the panel's stroke) so it never
     * covers the panel border. Omitted for an empty wave and for one that
     * lies outside the timeline.
     */
    cell?: BoundingBox;
    /**
     * Where the label is drawn when the wave has a `cell`: `x` is the text
     * centre (`labelX`, moved left when the superscripts would cover it)
     * and `halo` the backing box in the cell's fill. Omitted when there is
     * no label or no cell.
     */
    labelDraw?: {
        x: number;
        halo: BoundingBox;
        /**
         * The wave's `icon:`, ahead of the label: the two centre as one run
         * and the halo spans both. Omitted without one, and when no label
         * fits beside it (the icon is then dropped).
         */
        icon?: EntityIcon;
        /** Left x of `icon`; set exactly when it is. */
        iconX?: number;
    };
    /**
     * The calendar glyph for a declared date floor (`wave launch after:2026-11-02`),
     * at the cell's left, vertically centred in the strip, whether or not the
     * floor opened a gap. The label clears it. Omitted when the wave has no
     * date floor, no `cell`, or the cell is too narrow to host it.
     */
    inlineDatePin?: InlineDatePin;
    /**
     * The footnote run when `footnotesShown` and the wave has a `cell`:
     * `text` as painted (`"1,2"`, `footnoteRunText`), `rightX` its right edge (end-anchored) and `halo` its backing
     * box. Omitted otherwise.
     */
    superscripts?: { text: string; rightX: number; halo: BoundingBox };
    /**
     * Which step of the fit chain won: the title, the id, the title
     * ellipsized to 3 or more characters plus "…", the 1-based `#k`, or
     * no label. Always `none` for an empty wave (it has no cell).
     */
    labelKind: 'title' | 'id' | 'ellipsis' | 'ordinal' | 'none';
    /**
     * Centre of the visible part of the span (clipped to the timeline);
     * `startX` for an empty wave, which is not drawn.
     */
    labelX: number;
    /**
     * The cell's hover text, e.g. `Launch · 2026-02-02 – 2026-02-23 · held
     * by i2` (end exclusive). An empty wave reads `title · date · no items`.
     */
    tooltip: string;
    /**
     * True when `footnoteIndicators` are drawn right-aligned in the cell;
     * false when there are none or they did not fit (they are then not
     * drawn; the footnote panel still lists the footnote).
     */
    footnotesShown: boolean;
    /**
     * The floor reference (`fy-budget`, `2026-02-02`) centred in the gap
     * this wave's start floor opened before it (`S_k > E_{k-1}`, k >= 2),
     * when it fits; drawn in muted italics. `halo` is its backing box in the
     * panel's fill, sized from the text's estimated width at 10 px (the one
     * its fit was tested at). Omitted otherwise.
     */
    gapLabel?: { text: string; x: number; halo: BoundingBox };
}

/** A wave's resolved colours (specs/waves.md §9.4). */
export interface PositionedWaveStyle {
    /** The style's `bg`: the column tint and the strip-cell overlay. Omitted when unset. */
    tint?: string;
    /** The cell's base fill by `visibleOrdinal` parity. */
    stripFill: string;
    /** Label colour: the style's `text`, else `wave.labelText`, else a dark or light pick at 4.5:1. */
    text: string;
    /** Boundary colour: the style's `fg`, else `wave.boundary`. */
    boundary: string;
    /** `4 2` for `border:dashed`, `1 2` for `dotted`, null for solid. */
    boundaryDash: string | null;
}

/**
 * One wave boundary line (specs/waves.md §9.2), at a distinct x in
 * `{S_k} ∪ {E_k}` of the non-empty waves other than the origin. It runs
 * from the top of the strip down to `swimlaneBottomY`.
 */
export interface PositionedWaveBoundary {
    x: number;
    topY: number;
    bottomY: number;
    stroke: string;
    dash: string | null;
}

/**
 * A boundary drawn over a background bar whose visual extent strictly
 * contains it (specs/waves.md §9.3), from the bar's top to its bottom.
 */
export interface PositionedWaveCrossing {
    x: number;
    topY: number;
    bottomY: number;
    stroke: string;
}

/** One legend entry (specs/waves.md §9.5). */
export interface WaveLegendEntry {
    /** The hatch swatch for background work, the legend's only entry. */
    kind: 'background';
    /** The entry's full text. */
    text: string;
    /** The swatch box: a hatched bar. */
    swatch: BoundingBox;
    /** The swatch's hatch kind, a default item bar's fill. */
    hatch: WaveHatchKind;
    /** The text, one run on the swatch's line. `y` is the text baseline. */
    runs: Array<{ text: string; x: number; y: number }>;
}

/** The wave legend below the chart (specs/waves.md §9.5). */
export interface PositionedWaveLegend {
    box: BoundingBox;
    entries: WaveLegendEntry[];
}

/**
 * The attribution mark's slot (specs/layout-phases.md f16). `fallback` is set
 * when an explicit `swimlane` or `header` had no room and the mark drew in the
 * `bottom` band instead (NL.I1009); `from` names the slot that had none.
 */
export interface PositionedAttribution {
    /** The style key's value. */
    requested: AttributionPosition;
    /** Where the mark draws. */
    slot: AttributionSlot;
    fallback?: { from: 'swimlane' | 'header' };
    /**
     * The band slot's box (under the content), whichever slot was chosen: a
     * paged export that finds no room on some page draws every page's mark here.
     */
    bottomBox: BoundingBox;
}

// Top-level result handed to the renderer.
export interface PositionedRoadmap {
    width: number;
    height: number;
    theme: import('./themes/index.js').ThemeName;
    /**
     * Resolved palette — every color the renderer reads. m2.5d moved
     * theme resolution into the layout side, so the renderer no longer
     * branches on `theme === 'dark'`. The `theme` field above stays for
     * `data-theme` SVG attribution; all color decisions read `palette`.
     */
    palette: import('./themes/index.js').Theme;
    backgroundColor: string; // resolved from theme.surface.page
    header: PositionedHeader;
    timeline: PositionedTimelineScale;
    nowline: PositionedNowline | null;
    swimlanes: PositionedSwimlane[];
    anchors: PositionedAnchor[];
    milestones: PositionedMilestone[];
    edges: PositionedDependencyEdge[];
    footnotes: PositionedFootnoteArea;
    includes: PositionedIncludeRegion[];
    /** Where the attribution mark draws and why (`header.attributionBox` is its box). */
    attribution: PositionedAttribution;
    // Frame (chart area) in chart-space. Useful for renderer overlays.
    chartBox: BoundingBox;
    /**
     * The wave barrier driver's result (specs/waves.md §8.7): the passes it
     * ran and whether it hit the `n + 1` cap (NL.W1002, invalid input).
     * Present only when the roadmap declares waves.
     */
    waveSolve?: { passes: number; capped: boolean };
    /** The waves in declaration order; present only when the roadmap declares waves. */
    waves?: PositionedWave[];
    /** Wave boundary lines, left to right; omitted when there are none. */
    waveBoundaries?: PositionedWaveBoundary[];
    /** Crossings over the main lanes' background bars; omitted when there are none. */
    waveCrossings?: PositionedWaveCrossing[];
    /** The wave legend; present only when one of its triggers holds (§9.5). */
    waveLegend?: PositionedWaveLegend;
    /**
     * Present when the render was windowed (`LayoutOptions.from`,
     * `LayoutOptions.until`) and a bound fell inside the uncut axis;
     * omitted otherwise, and the model is then the uncut one. See
     * `PositionedCut`.
     */
    cut?: PositionedCut;
}

/**
 * A windowed render (specs/render-cutoff.md, specs/render-from.md): the
 * whole roadmap was scheduled and placed, then what lies outside the window
 * was left out and what crosses a bound was clipped, each clipped entity
 * flagged `cutRight` or `cutLeft`. The renderer draws one cut line at each
 * bound present.
 */
export interface PositionedCut {
    /** The right bound, when `until` cut the view: where the axis ends. */
    right?: PositionedCutRight;
    /** The left bound, when `from` cut the view: where the axis starts (its origin). */
    left?: PositionedCutLeft;
    /**
     * The layout insights of the uncut roadmap, before their messages are
     * formatted (`collectLayoutInsights` reads them, so insights describe
     * the roadmap, not the view). NL.W1000 is not among them: it depends on
     * the caller's `today`.
     */
    insights: LayoutInsightData[];
}

/** The right bound of a windowed render (`PositionedCut.right`). */
export interface PositionedCutRight {
    /** Where the axis ends: the start of the day after `date`. */
    x: number;
    /** The cutoff: the last day drawn (UTC midnight). */
    date: Date;
    /** Where the uncut axis would end (exclusive, UTC midnight). */
    naturalEndDate: Date;
}

/** The left bound of a windowed render (`PositionedCut.left`). */
export interface PositionedCutLeft {
    /** Where the axis starts (`timeline.originX`): the start of `date`'s first drawn day. */
    x: number;
    /** The start bound as given: the first day drawn (UTC midnight). */
    date: Date;
    /** Where the uncut axis starts (UTC midnight): `start:`, else the now-line date. */
    naturalStartDate: Date;
}
