import type {
    ColorDeclaration,
    DefaultDeclaration,
    EntityProperty,
    LabelDeclaration,
    StyleDeclaration,
    StyleProperty,
} from '@nowline/core';
import { propKey, styleLayers } from '@nowline/core/internal';
import { isNonWorkingDisplay } from './non-working-display.js';
import { resolveColor, resolveStyleColor } from './themes/index.js';
import type { EntityStyle, Theme } from './themes/shape.js';
import type { AuthoredStyle, ResolvedStyle, SizeBucket } from './types.js';

type EntityTypeKey =
    | 'roadmap'
    | 'swimlane'
    | 'item'
    | 'parallel'
    | 'group'
    | 'anchor'
    | 'milestone'
    | 'footnote'
    | 'label';

export interface StyleContext {
    theme: Theme;
    // Map of style id → StyleDeclaration (from resolveIncludes().config.styles
    // or a fallback scan of the parent file).
    styles: Map<string, StyleDeclaration>;
    // Map of `default <entity>` per entity type. May be missing entries.
    defaults: Map<string, DefaultDeclaration>;
    // Map of label id → LabelDeclaration, for the chips an item draws. A
    // label's style never reaches the entity it is on.
    labels: Map<string, LabelDeclaration>;
    // Map of color id → ColorDeclaration (resolveIncludes().config.colors):
    // a `bg:` / `fg:` / `text:` that names one takes its value for `theme`.
    colors: ReadonlyMap<string, ColorDeclaration>;
}

function entityStyleToResolved(e: EntityStyle, theme: Theme): ResolvedStyle {
    return {
        bg: resolveColor(e.bg, theme),
        fg: resolveColor(e.fg, theme),
        text: resolveColor(e.text, theme),
        border: e.border,
        icon: e.icon,
        shadow: e.shadow,
        font: e.font,
        weight: e.weight,
        italic: e.italic,
        textSize: e.textSize,
        padding: e.padding,
        spacing: e.spacing,
        headerHeight: e.headerHeight,
        cornerRadius: e.cornerRadius,
        bracket: e.bracket,
        // DSL does not expose header-position on non-roadmap entities; system
        // default `beside` applies. Roadmap entity's resolve step lifts this
        // from the 5-level chain.
        headerPosition: 'beside',
        capacityIcon: e.capacityIcon,
        // Roadmap-only readability knobs. Defaults preserve the existing
        // single-top-strip layout and keep the major-ticks-only grid.
        timelinePosition: 'top',
        minorGrid: false,
        attributionPosition: 'auto',
        nonWorking: 'hide',
        hide: [],
    };
}

/**
 * The list a `hide:` property sets: `none` (or `[]`) is the empty list, any
 * other single value a one-element list. A later layer replaces it whole.
 */
export function hideList(prop: { value?: string; values: readonly string[] }): readonly string[] {
    if (prop.value !== undefined) return prop.value === 'none' ? [] : [prop.value];
    return prop.values.filter((v) => v !== 'none');
}

// An empty list (`hide: []`) sets nothing (NL.E0408): the next layer applies.
function setsHide(prop: { value?: string; values: readonly string[] }): boolean {
    return prop.value !== undefined || prop.values.length > 0;
}

/**
 * The parts an entity hides: `hide:` on its own line wins over its style
 * chain's (specs/dsl.md rule 20 lets an item, swimlane, group or parallel set
 * this one style key itself).
 */
export function entityHide(
    properties: readonly { key: string; value?: string; values: readonly string[] }[],
    style: ResolvedStyle,
): ReadonlySet<string> {
    const own = properties.find((p) => propKey(p) === 'hide' && setsHide(p));
    return new Set(own ? hideList(own) : style.hide);
}

// Apply a single style property (from `style` blocks, `default` blocks, or
// label styles) onto an accumulating ResolvedStyle. A color key that names a
// `color` with no value for this theme leaves the key as it was.
function applyProp(
    target: ResolvedStyle,
    key: string,
    value: string,
    ctx: StyleContext,
): keyof ResolvedStyle | undefined {
    switch (key) {
        case 'bg':
            return setColor(target, 'bg', value, ctx);
        case 'fg':
            return setColor(target, 'fg', value, ctx);
        case 'text':
            return setColor(target, 'text', value, ctx);
        case 'border':
            if (value === 'solid' || value === 'dashed' || value === 'dotted') {
                target.border = value;
                return 'border';
            }
            return undefined;
        case 'icon':
            target.icon = value;
            return 'icon';
        case 'shadow':
            if (value === 'none' || value === 'subtle' || value === 'soft' || value === 'hard') {
                target.shadow = value;
                return 'shadow';
            }
            return undefined;
        case 'font':
            if (value === 'sans' || value === 'serif' || value === 'mono') {
                target.font = value;
                return 'font';
            }
            return undefined;
        case 'weight':
            if (value === 'thin' || value === 'light' || value === 'normal' || value === 'bold') {
                target.weight = value;
                return 'weight';
            }
            return undefined;
        case 'italic':
            target.italic = value === 'true';
            return 'italic';
        case 'text-size':
            target.textSize = coerceSize(value, 'xl') as ResolvedStyle['textSize'];
            return 'textSize';
        case 'padding':
            target.padding = coerceSize(value, 'xl') as ResolvedStyle['padding'];
            return 'padding';
        case 'spacing':
            target.spacing = coerceSize(value, 'xl') as ResolvedStyle['spacing'];
            return 'spacing';
        case 'header-height':
            target.headerHeight = coerceSize(value, 'xl') as ResolvedStyle['headerHeight'];
            return 'headerHeight';
        case 'corner-radius':
            target.cornerRadius = coerceSize(value, 'full') as ResolvedStyle['cornerRadius'];
            return 'cornerRadius';
        case 'bracket':
            if (value === 'none' || value === 'solid' || value === 'dashed') {
                target.bracket = value;
                return 'bracket';
            }
            return undefined;
        case 'header-position':
            if (value === 'beside' || value === 'above') {
                target.headerPosition = value;
                return 'headerPosition';
            }
            return undefined;
        case 'capacity-icon':
            // Validator (rule 17e + checkSymbolReferences) has already verified
            // the value is a built-in name, a declared symbol id, or an inline
            // Unicode literal. Pass it through verbatim — interpretation
            // happens in the renderer where we have access to ResolvedConfig.symbols.
            target.capacityIcon = value;
            return 'capacityIcon';
        case 'timeline-position':
            if (value === 'top' || value === 'bottom' || value === 'both') {
                target.timelinePosition = value;
                return 'timelinePosition';
            }
            return undefined;
        case 'minor-grid':
            target.minorGrid = value === 'true';
            return 'minorGrid';
        case 'attribution-position':
            if (
                value === 'auto' ||
                value === 'swimlane' ||
                value === 'header' ||
                value === 'bottom'
            ) {
                target.attributionPosition = value;
                return 'attributionPosition';
            }
            return undefined;
        case 'non-working':
            if (isNonWorkingDisplay(value)) {
                target.nonWorking = value;
                return 'nonWorking';
            }
            return undefined;
        default:
            return undefined;
    }
}

// A color key: a `color` with no value for this theme counts as unset, so it
// leaves the key as it was and reports nothing set.
function setColor(
    target: ResolvedStyle,
    field: 'bg' | 'fg' | 'text',
    value: string,
    ctx: StyleContext,
): 'bg' | 'fg' | 'text' | undefined {
    const color = resolveStyleColor(value, ctx.theme, ctx.colors);
    if (color === undefined) return undefined;
    target[field] = color;
    return field;
}

function coerceSize(value: string, max: SizeBucket): SizeBucket {
    const order: SizeBucket[] = ['none', 'xs', 'sm', 'md', 'lg', 'xl', 'full'];
    const cap = order.indexOf(max);
    const idx = order.indexOf(value as SizeBucket);
    if (idx < 0) return 'md';
    if (idx > cap) return order[cap];
    return order[idx];
}

function applyStyleDecl(
    target: ResolvedStyle,
    decl: StyleDeclaration | undefined,
    ctx: StyleContext,
    set?: Set<keyof ResolvedStyle>,
): void {
    if (!decl) return;
    for (const p of decl.properties as StyleProperty[]) {
        const key = propKey(p);
        // `hide:` sets no authored field: no entity draws it as a style
        // (persons, sizes and markers would otherwise count it authored).
        if (key === 'hide') {
            if (setsHide(p)) target.hide = hideList(p);
            continue;
        }
        if (p.value === undefined) continue;
        const field = applyProp(target, key, p.value, ctx);
        if (field) set?.add(field);
    }
}

function applyProperties(
    target: ResolvedStyle,
    props: readonly EntityProperty[],
    ctx: StyleContext,
    set?: Set<keyof ResolvedStyle>,
): void {
    for (const p of props) {
        const key = propKey(p);
        if (key === 'hide') {
            if (setsHide(p)) target.hide = hideList(p);
        } else if (p.value !== undefined) {
            const field = applyProp(target, key, p.value, ctx);
            if (field) set?.add(field);
        }
    }
}

// Precedence chain from specs/rendering.md § Style Precedence:
// 1. system default (theme's EntityStyle for this type)
// 2-3. core's `styleLayers`: the config `default <entity>` line (its `style:`
//    ref, then its raw properties), then the entity's own `style:` ref. The
//    entity's own raw style keys are no layer: NL.E0804 warns and they are
//    ignored. A style this file does not declare changes nothing. Labels add nothing: a label's style is its
//    chip's (`resolveLabelChipStyle`), never the host's (specs/dsl.md).
export function resolveStyle(
    entityType: EntityTypeKey,
    props: EntityProperty[],
    ctx: StyleContext,
): ResolvedStyle {
    const baseEntity = ctx.theme.entities[entityType];
    const out = entityStyleToResolved(baseEntity, ctx.theme);
    for (const layer of styleLayers(entityType, props, ctx)) {
        switch (layer.level) {
            case 'default':
                applyProperties(out, layer.props, ctx);
                break;
            default:
                applyStyleDecl(out, layer.decl, ctx);
        }
    }
    return out;
}

/**
 * The style keys an author set for an entity, through its `default` line
 * and its `style:` (the same chain `resolveStyle` walks), and nothing the
 * theme supplies. Empty when the author set none. Vocabulary entities
 * (`person`, `team`, `size`, `status`) have no `default` line and no theme
 * style, so this is the only style they have; on an anchor, milestone or
 * footnote the renderer draws these over its own theme tokens, so an
 * unstyled file keeps its exact render.
 */
export function resolveAuthoredStyle(
    entityType: string,
    props: readonly EntityProperty[],
    ctx: StyleContext,
): AuthoredStyle {
    const out = entityStyleToResolved(ctx.theme.entities.item, ctx.theme);
    const set = new Set<keyof ResolvedStyle>();
    for (const layer of styleLayers(entityType, props, ctx)) {
        switch (layer.level) {
            case 'default':
                applyProperties(out, layer.props, ctx, set);
                break;
            default:
                applyStyleDecl(out, layer.decl, ctx, set);
        }
    }
    const authored: Record<string, unknown> = {};
    for (const field of set) authored[field] = out[field];
    return authored as AuthoredStyle;
}

/** True when `resolveAuthoredStyle` found no key. */
export function isAuthoredStyleEmpty(style: AuthoredStyle): boolean {
    return Object.keys(style).length === 0;
}

// Resolve a label's *display* style (bg/fg/text + bracket etc.) as used on
// label chips rendered on items. The chip uses the label entity type.
export function resolveLabelChipStyle(label: LabelDeclaration, ctx: StyleContext): ResolvedStyle {
    return resolveStyle('label', label.properties, ctx);
}
