// A swimlane's frame tab: everything that decides what it shows (the lane's
// owner, capacity badge, footnote indicators, link and icon) and the
// geometry `frameTabGeometry` gives it. One resolver for both callers, so
// the tab the placement draws and the tab the measure phase sizes the
// header's lane-label column by (a roadmap with no header card) are the
// same rectangle.

import type { SwimlaneDeclaration } from '@nowline/core';
import { withDefaultProps } from '@nowline/core/internal';
import {
    capacityIconDxTerms,
    estimateCapacitySuffixWidth,
    formatCapacityNumber,
    parseCapacityValue,
    resolveCapacityIcon,
} from './capacity.js';
import { propValue } from './dsl-utils.js';
import { resolveEntityIcon } from './entity-icon.js';
import { footnoteRunText, footnoteRunWidth } from './footnote-run.js';
import { type FrameTabGeometry, frameTabGeometry } from './frame-tab-geometry.js';
import { footnoteNumbersOn, type LayoutContext } from './layout-context.js';
import { resolveLinkTarget } from './link-target.js';
import { type OwnerDisplay, resolveOwnerDisplay } from './owner-display.js';
import { entityHide, resolveStyle } from './style-resolution.js';
import type { EntityIcon, LinkTarget, PositionedCapacity, ResolvedStyle } from './types.js';

/**
 * Font size (px) the renderer uses for the lane capacity badge. Mirrors
 * the owner-badge font size in `renderSwimlane` so the two reads as a
 * single info row inside the chiclet. Width estimates here must use the
 * same value or the geometry-collision math diverges from the painted
 * footprint.
 */
const LANE_CAPACITY_BADGE_FONT_SIZE_PX = 10;

/** What a lane's tab reads from the layout context, a subset the measure phase also has. */
export type LaneTabEnv = Pick<
    LayoutContext,
    | 'styleCtx'
    | 'symbols'
    | 'teams'
    | 'persons'
    | 'vocabularyStyles'
    | 'footnoteIndex'
    | 'footnoteHosts'
>;

/**
 * Compute the lane's PositionedCapacity (or null when no `capacity:` is
 * declared / value is non-positive) plus the px width the badge will
 * occupy inside the frame tab. The width includes the bare badge —
 * leading-separator handling lives in `frameTabGeometry`.
 */
function resolveLaneCapacity(
    lane: SwimlaneDeclaration,
    style: { capacityIcon: string },
    symbols: LayoutContext['symbols'],
): { capacity: PositionedCapacity | null; badgeWidthPx: number } {
    const raw = propValue(lane.properties, 'capacity');
    const value = parseCapacityValue(raw);
    if (value === null) return { capacity: null, badgeWidthPx: 0 };
    const text = formatCapacityNumber(value);
    const icon = resolveCapacityIcon(style.capacityIcon, symbols);
    const badgeWidthPx = estimateCapacitySuffixWidth(text, icon, LANE_CAPACITY_BADGE_FONT_SIZE_PX);
    const iconDxTerms = capacityIconDxTerms(text, icon, LANE_CAPACITY_BADGE_FONT_SIZE_PX);
    return {
        capacity: { value, text, icon, ...(iconDxTerms !== undefined ? { iconDxTerms } : {}) },
        badgeWidthPx,
    };
}

/**
 * The lane's owner as the frame tab shows it (`resolveOwnerDisplay`, through
 * `default swimlane owner:`), with the person's or team's own style.
 */
function resolveLaneOwner(lane: SwimlaneDeclaration, env: LaneTabEnv): OwnerDisplay | undefined {
    return resolveOwnerDisplay(
        propValue(withDefaultProps('swimlane', lane.properties, env.styleCtx.defaults), 'owner'),
        env,
    );
}

export interface ResolvedLaneTab {
    style: ResolvedStyle;
    title: string;
    /** The tab's chiclet; null for a lane with no title. */
    tab: FrameTabGeometry | null;
    owner: OwnerDisplay | undefined;
    linkTarget: LinkTarget | undefined;
    icon: EntityIcon | undefined;
    capacity: PositionedCapacity | null;
    /** Whether the capacity badge shows in the tab (`hide:capacity` drops it, the utilization stays). */
    capacityShown: boolean;
    footnoteIndicators: number[];
}

/** Resolve a lane's tab at `boxX`, the lane box's left edge. */
export function resolveLaneTab(
    lane: SwimlaneDeclaration,
    boxX: number,
    env: LaneTabEnv,
): ResolvedLaneTab {
    const style = resolveStyle('swimlane', lane.properties, env.styleCtx);
    // Resolve lane capacity early — its width feeds into the
    // chiclet's right-edge collision calculation, which determines
    // whether the first row sits at TAB_TOP_Y or TAB_BOTTOM_Y.
    // `hide:` drops the owner badge and the capacity badge from the tab;
    // the capacity still drives the utilization underline.
    const hide = entityHide(lane.properties, style);
    const { capacity, badgeWidthPx: capacityBadgeWidthPx } = resolveLaneCapacity(
        lane,
        style,
        env.symbols,
    );
    const capacityShown = !hide.has('capacity');
    const badgeWidthPx = capacityShown ? capacityBadgeWidthPx : 0;
    // Footnote indicators (the small "1, 2" red text in the upper
    // right of the chiclet) need to be reserved in the chiclet's
    // width too, otherwise they paint on top of the owner / badge
    // for shrink-wrapped chiclets. Computed up front from the
    // pre-resolved footnote index/host map.
    const footnoteIndicators = footnoteNumbersOn(lane.name, env);
    const footnoteIndicatorWidthPx =
        footnoteIndicators.length > 0
            ? footnoteRunWidth(
                  footnoteRunText(footnoteIndicators),
                  LANE_CAPACITY_BADGE_FONT_SIZE_PX,
              )
            : 0;
    // A lane without its own `owner:` takes `default swimlane owner:`.
    const owner = hide.has('owner') ? undefined : resolveLaneOwner(lane, env);
    const linkTarget = resolveLinkTarget(propValue(lane.properties, 'link'));
    const title = lane.title ?? lane.name ?? '';
    // The lane's own `icon:` leads its title in the tab.
    const icon = resolveEntityIcon(style.icon, env.symbols);
    const tab = title
        ? frameTabGeometry(
              boxX,
              title,
              owner?.text,
              badgeWidthPx,
              footnoteIndicatorWidthPx,
              Boolean(linkTarget),
              style.font,
              owner?.style,
              icon !== undefined,
          )
        : null;
    return {
        style,
        title,
        tab,
        owner,
        linkTarget,
        icon,
        capacity,
        capacityShown,
        footnoteIndicators,
    };
}

/** The right edge (px) of the widest tab among `lanes` laid at x 0; 0 when none has a title. */
export function widestLaneTabRightX(lanes: Iterable<SwimlaneDeclaration>, env: LaneTabEnv): number {
    let widest = 0;
    for (const lane of lanes) {
        widest = Math.max(widest, resolveLaneTab(lane, 0, env).tab?.rightX ?? 0);
    }
    return widest;
}
