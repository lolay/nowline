// The header layers: the title card, the "Powered by nowline" attribution mark,
// and the embedded logo that sits in the card, plus the base64 helper the logo
// path uses.

import type {
    BoundingBox,
    PositionedHeader,
    PositionedLogo,
    PositionedRoadmap,
    Theme,
} from '@nowline/layout';
import {
    ATTRIBUTION_BAR_LOGICAL_WIDTH,
    ATTRIBUTION_BAR_LOGICAL_X,
    ATTRIBUTION_INE_LOGICAL_X,
    ATTRIBUTION_LINK,
    ATTRIBUTION_NOW_LOGICAL_X,
    ATTRIBUTION_PREFIX_FONT_SIZE,
    ATTRIBUTION_SCALE,
    ATTRIBUTION_TEXT,
    ATTRIBUTION_WORDMARK_FONT_SIZE,
    ENTITY_ICON_GAP_PX,
    HEADER_AUTHOR_FONT_SIZE_PX,
    HEADER_AUTHOR_LINE_HEIGHT_PX,
    HEADER_CARD_PADDING_TOP,
    HEADER_CARD_PADDING_X,
    HEADER_LINK_TILE_RISE_PX,
    HEADER_OWNER_GLYPH_PX,
    HEADER_TITLE_FONT_SIZE_PX,
    HEADER_TITLE_ICON_PX,
    HEADER_TITLE_LINE_HEIGHT_PX,
    HEADER_TITLE_TO_AUTHOR_GAP_PX,
    headerOwnerIndent,
} from '@nowline/layout';
import { authoredTextAttrs, ownerGlyphMarkup } from './authored.js';
import { entityIconMarkup, iconInk, iconTopForBaseline } from './entity-icon.js';
import { LINK_REL, linkAnchor, linkTileMarkup } from './link-tile.js';
import { castBoxShadow } from './primitives.js';
import type { AssetBytes, AssetResolver, FontFamilies, RenderOptions } from './render.js';
import { sanitizeSvg, svgIntrinsicSize } from './sanitize.js';
import { shadowGroup, shadowSink } from './shadow.js';
import { num, tag, textTag } from './xml.js';

export function renderHeader(
    h: PositionedHeader,
    idPrefix: string,
    palette: Theme,
    fonts: FontFamilies,
    options: Pick<RenderOptions, 'noLinks'> = {},
): string {
    // A roadmap with an empty title and nothing to put in a card has a
    // zero-size card box (layout's `HeaderNode`): the header layer draws nothing.
    if (h.cardBox.width === 0 && h.cardBox.height === 0) return '';
    // The layout has already sized the card to its (wrapped) text content
    // and stashed the bounds in `h.cardBox`, with `h.titleLines` /
    // `h.authorLines` ready to render line-by-line. See sizeBesideHeader
    // in @nowline/layout.
    const cardX = h.box.x + h.cardBox.x;
    const cardY = h.box.y + h.cardBox.y;
    const cardWidth = h.cardBox.width;
    const cardHeight = h.cardBox.height;
    const cardFill = h.style.bg === 'none' ? palette.surface.headerBox : h.style.bg;
    const borderColor = palette.header.cardBorder;
    // The card always carries the subtle shadow, drawn ahead of the header group.
    const shadow = shadowSink('subtle');
    castBoxShadow(
        shadow,
        { x: cardX, y: cardY, width: cardWidth, height: cardHeight, r: 6 },
        { left: true, right: true },
        cardFill,
    );
    const card = tag('rect', {
        x: num(cardX),
        y: num(cardY),
        width: num(cardWidth),
        height: num(cardHeight),
        rx: 6,
        ry: 6,
        fill: cardFill,
        stroke: borderColor,
        'stroke-width': 1,
        'data-shadow': 'subtle',
    });
    // Title and author baselines come from `@nowline/layout`'s
    // `header-card-geometry` module so the renderer paints with the
    // exact metrics `sizeBesideHeader` sized the card to.
    // A logo in the card shifts the text right of it (and down, to center
    // it, when the logo made the card taller); see `h.textInset`.
    const textX = cardX + HEADER_CARD_PADDING_X + (h.textInset?.x ?? 0);
    const textTopY = cardY + (h.textInset?.y ?? 0);
    const titleParts: string[] = [];
    // The roadmap's `icon:` leads the title's first line, like an emoji and a
    // space; a first line of `''` is the icon alone.
    const titleLead = h.icon ? HEADER_TITLE_ICON_PX + ENTITY_ICON_GAP_PX : 0;
    if (h.icon) {
        titleParts.push(
            entityIconMarkup(
                h.icon,
                textX,
                iconTopForBaseline(textTopY + HEADER_CARD_PADDING_TOP, HEADER_TITLE_ICON_PX),
                HEADER_TITLE_ICON_PX,
                iconInk(h.style.text, palette.entities.roadmap.text),
                fonts[h.style.font],
            ),
        );
    }
    h.titleLines.forEach((line, i) => {
        if (line === '') return;
        titleParts.push(
            textTag(
                {
                    x: num(i === 0 ? textX + titleLead : textX),
                    y: num(textTopY + HEADER_CARD_PADDING_TOP + i * HEADER_TITLE_LINE_HEIGHT_PX),
                    'font-family': fonts[h.style.font],
                    'font-size': HEADER_TITLE_FONT_SIZE_PX,
                    'font-weight': 600,
                    fill: h.style.text,
                },
                line,
            ),
        );
    });
    const lastTitleY =
        textTopY +
        HEADER_CARD_PADDING_TOP +
        Math.max(0, h.titleLines.length - 1) * HEADER_TITLE_LINE_HEIGHT_PX;
    // A linked roadmap's title and the tile after its last line open the
    // link together. Layout sized the card for the tile either way;
    // `noLinks` leaves its slot empty.
    const titleText =
        h.link && !options.noLinks
            ? linkAnchor(
                  h.link.href,
                  titleParts.join('') +
                      linkTileMarkup(
                          textX + h.link.offsetX,
                          lastTitleY - HEADER_LINK_TILE_RISE_PX,
                          h.link.icon,
                          palette,
                      ),
              )
            : titleParts.join('');
    const authorColor = palette.header.author;
    const authorParts: string[] = [];
    h.authorLines.forEach((line, j) => {
        authorParts.push(
            textTag(
                {
                    x: num(textX),
                    y: num(
                        lastTitleY +
                            HEADER_TITLE_TO_AUTHOR_GAP_PX +
                            j * HEADER_AUTHOR_LINE_HEIGHT_PX,
                    ),
                    'font-family': fonts[h.style.font],
                    'font-size': HEADER_AUTHOR_FONT_SIZE_PX,
                    fill: authorColor,
                },
                line,
            ),
        );
    });
    // The owner lines continue the author's stack, past a person or people
    // glyph that leads the first, in the author's colour.
    const ownerIndent = headerOwnerIndent(h.ownerStyle);
    // The owner's own `text` colours its name and glyph in place of the
    // author's colour; its `font`, `weight` and `italic` set the name, on
    // every wrapped line.
    h.ownerLines.forEach((line, k) => {
        const y =
            lastTitleY +
            HEADER_TITLE_TO_AUTHOR_GAP_PX +
            (h.authorLines.length + k) * HEADER_AUTHOR_LINE_HEIGHT_PX;
        if (k === 0) {
            authorParts.push(
                ownerGlyphMarkup({
                    x: textX,
                    baselineY: y,
                    size: HEADER_OWNER_GLYPH_PX,
                    // An icon that outlives `text:none` takes the author's colour.
                    ink: iconInk(h.ownerStyle?.text, authorColor),
                    kind: h.ownerKind,
                    icon: h.ownerIcon,
                    fonts,
                }),
            );
        }
        // A name `text:none` hides leaves its glyph alone on the line.
        if (line === '') return;
        authorParts.push(
            textTag(
                {
                    x: num(textX + ownerIndent),
                    y: num(y),
                    'font-family': fonts[h.style.font],
                    'font-size': HEADER_AUTHOR_FONT_SIZE_PX,
                    fill: authorColor,
                    ...authoredTextAttrs(h.ownerStyle, fonts),
                },
                line,
            ),
        );
    });
    const authorText = authorParts.join('');
    return (
        shadowGroup(shadow) +
        tag(
            'g',
            { 'data-layer': 'header', 'data-id': `${idPrefix}-header` },
            card + titleText + authorText,
        )
    );
}

// Paint the "Powered by nowline" attribution mark inside the
// layout-supplied `attributionBox` (or `box`, a paged export's own for a page).
// The whole mark — prefix text, "now", red "l" bar, and "ine" — sits inside
// one <a href> so the entire string is clickable. Glyph anatomy (positions,
// widths, scale) lives in `themes/shared.ts` (`ATTRIBUTION_*`); the layout
// chose the slot (`attribution-position`) and reserved a box of exactly that size.
export function renderAttributionMark(
    model: PositionedRoadmap,
    fonts: FontFamilies,
    box: BoundingBox = model.header.attributionBox,
): string {
    const muted = model.palette.attribution.mark;
    const accent = model.palette.attribution.link;
    if (model.swimlanes.length === 0) return '';
    const tx = box.x;
    const ty = box.y;
    // Both texts share the wordmark's baseline (y = wordmark font size)
    // so the smaller "Powered by" sits visually above the wordmark's
    // baseline without bumping the bar's bottom up.
    const baselineY = ATTRIBUTION_WORDMARK_FONT_SIZE;
    const inner =
        textTag(
            {
                x: '0',
                y: baselineY,
                'font-family': fonts.sans,
                'font-size': ATTRIBUTION_PREFIX_FONT_SIZE,
                'font-weight': 400,
                fill: muted,
            },
            ATTRIBUTION_TEXT,
        ) +
        textTag(
            {
                x: ATTRIBUTION_NOW_LOGICAL_X,
                y: baselineY,
                'font-family': fonts.sans,
                'font-size': ATTRIBUTION_WORDMARK_FONT_SIZE,
                'font-weight': 700,
                fill: muted,
            },
            'now',
        ) +
        tag('rect', {
            x: ATTRIBUTION_BAR_LOGICAL_X,
            y: 12,
            width: ATTRIBUTION_BAR_LOGICAL_WIDTH,
            height: ATTRIBUTION_WORDMARK_FONT_SIZE,
            fill: accent,
        }) +
        textTag(
            {
                x: ATTRIBUTION_INE_LOGICAL_X,
                y: baselineY,
                'font-family': fonts.sans,
                'font-size': ATTRIBUTION_WORDMARK_FONT_SIZE,
                'font-weight': 400,
                fill: muted,
            },
            'ine',
        );
    const group = tag(
        'g',
        { transform: `translate(${num(tx)} ${num(ty)}) scale(${num(ATTRIBUTION_SCALE)})` },
        inner,
    );
    return tag(
        'a',
        {
            href: ATTRIBUTION_LINK,
            target: '_blank',
            rel: LINK_REL,
            'aria-label': 'Powered by nowline',
        },
        tag('g', { 'data-layer': 'attribution' }, group),
    );
}

// Draws the logo into its layout box. Layout sized the box to the asset's
// aspect ratio, so scaling the asset to the box fills it exactly whether
// the source is larger or smaller; `meet` (fit) only matters if the two
// disagree, and then it letterboxes rather than cropping or distorting.
export async function embedLogo(
    logo: PositionedLogo,
    resolver: AssetResolver | undefined,
    idPrefix: string,
    options: RenderOptions,
): Promise<string> {
    const logoRef = logo.assetRef ?? '';
    const { x, y, width, height } = logo.box;
    let asset: AssetBytes;
    try {
        if (options.logo && options.logo.ref === logoRef) {
            asset = options.logo.asset;
        } else if (resolver) {
            asset = await resolver(logoRef);
        } else {
            return '';
        }
    } catch (err) {
        const msg = `logo file not found: ${logoRef} (${err instanceof Error ? err.message : String(err)})`;
        if (options.strict) throw err;
        options.warn?.(msg);
        return '';
    }
    const mime = (asset.mime ?? '').toLowerCase();
    if (mime === 'image/svg+xml') {
        const raw = new TextDecoder().decode(asset.bytes);
        const intrinsic = logo.intrinsic ?? svgIntrinsicSize(raw) ?? { width, height };
        // The root loses its own size so it fills this viewport; the
        // viewport's viewBox then scales the asset's units to the box.
        // One warning per logo listing what the sanitizer removed, not one
        // per attribute; editor metadata it removes silently.
        const removed = new Set<string>();
        const cleaned = sanitizeSvg(raw, {
            idPrefix: `${idPrefix}-logo`,
            onWarn: (msg) => removed.add(msg.replace(/^sanitizer: dropping /, '')),
            stripRootSize: true,
        });
        // A warning even under strict: callers promote warnings themselves
        // (the export kernel throws, the browser pipeline returns rows).
        if (removed.size > 0) {
            options.warn?.(
                `logo ${logoRef}: removed unsupported SVG content: ${[...removed].join(', ')}`,
            );
        }
        return tag(
            'svg',
            {
                'data-layer': 'logo',
                x: num(x),
                y: num(y),
                width: num(width),
                height: num(height),
                viewBox: `0 0 ${num(intrinsic.width)} ${num(intrinsic.height)}`,
                preserveAspectRatio: 'xMidYMid meet',
                overflow: 'hidden',
            },
            cleaned,
        );
    }
    if (
        mime === 'image/png' ||
        mime === 'image/jpeg' ||
        mime === 'image/jpg' ||
        mime === 'image/webp'
    ) {
        const b64 = bytesToBase64(asset.bytes);
        return tag('image', {
            'data-layer': 'logo',
            href: `data:${mime};base64,${b64}`,
            x: num(x),
            y: num(y),
            width: num(width),
            height: num(height),
            preserveAspectRatio: 'xMidYMid meet',
        });
    }
    const msg = `unsupported logo format: ${mime} (${logoRef})`;
    if (options.strict) throw new Error(msg);
    options.warn?.(msg);
    return '';
}

// Base64 without depending on Node's Buffer (renderer stays browser-safe).
function bytesToBase64(bytes: Uint8Array): string {
    if (typeof btoa !== 'undefined') {
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        return btoa(bin);
    }
    // Node fallback without importing Buffer directly; use lazy dynamic require.
    const g = globalThis as {
        Buffer?: { from: (b: Uint8Array) => { toString: (enc: string) => string } };
    };
    if (g.Buffer) return g.Buffer.from(bytes).toString('base64');
    throw new Error('renderer: no base64 encoder available');
}
