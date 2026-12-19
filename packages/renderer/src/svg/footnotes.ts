// The footnotes layer: the panel at the bottom of the chart that lists each
// footnote's number, title and description, drawn only when the roadmap has
// footnotes.

import type { PositionedFootnoteArea, Theme } from '@nowline/layout';
import {
    ENTITY_ICON_GAP_PX,
    FOOTNOTE_HEADER_BASELINE_OFFSET_PX,
    FOOTNOTE_ICON_PX,
    FOOTNOTE_OWNER_GLYPH_PX,
    FOOTNOTE_PANEL_PADDING_PX,
} from '@nowline/layout';
import { authoredTextAttrs, ownerGlyphMarkup } from './authored.js';
import { entityIconMarkup, iconInk, iconTopForBaseline } from './entity-icon.js';
import { linkAnchor, linkTileMarkup } from './link-tile.js';
import { castBoxShadow } from './primitives.js';
import type { FontFamilies, RenderOptions } from './render.js';
import { shadowGroup, shadowSink } from './shadow.js';
import { num, tag, textTag } from './xml.js';

export function renderFootnotes(
    f: PositionedFootnoteArea,
    palette: Theme,
    fonts: FontFamilies,
    options: Pick<RenderOptions, 'noLinks'> = {},
): string {
    if (f.entries.length === 0) return '';
    const panelFill = palette.footnotePanel.fill;
    const borderColor = palette.footnotePanel.border;
    const headerColor = palette.footnotePanel.header;
    const titleColor = palette.footnotePanel.title;
    const descColor = palette.footnotePanel.description;
    const numberColor = palette.footnotePanel.number;
    const parts: string[] = [];
    // The panel always carries the subtle shadow, drawn ahead of its group.
    const shadow = shadowSink('subtle');
    castBoxShadow(shadow, { ...f.box, r: 6 }, { left: true, right: true }, panelFill);
    parts.push(
        tag('rect', {
            x: num(f.box.x),
            y: num(f.box.y),
            width: num(f.box.width),
            height: num(f.box.height),
            rx: 6,
            ry: 6,
            fill: panelFill,
            stroke: borderColor,
            'stroke-width': 1,
            'data-shadow': 'subtle',
        }),
    );
    parts.push(
        textTag(
            {
                x: num(f.box.x + FOOTNOTE_PANEL_PADDING_PX),
                y: num(f.box.y + FOOTNOTE_HEADER_BASELINE_OFFSET_PX),
                'font-family': fonts.sans,
                'font-size': 12,
                'font-weight': 700,
                fill: headerColor,
            },
            'Footnotes',
        ),
    );
    // Layout places every row: the entry's number on its first row, the
    // title and description lines (wrapped ones included) at their own
    // baselines, and a region's heading row above its first entry.
    const numberX = f.box.x + FOOTNOTE_PANEL_PADDING_PX;
    for (const e of f.entries) {
        if (e.region !== undefined && e.regionHeadingY !== undefined) {
            parts.push(
                textTag(
                    {
                        x: num(numberX),
                        y: num(e.regionHeadingY),
                        'font-family': fonts.sans,
                        'font-size': 10,
                        'font-weight': 700,
                        fill: headerColor,
                    },
                    e.region,
                ),
            );
        }
        parts.push(
            textTag(
                {
                    x: num(numberX),
                    y: num(e.y),
                    'font-family': fonts.sans,
                    'font-size': 10,
                    'font-weight': 700,
                    fill: e.authored?.fg ?? numberColor,
                },
                String(e.number),
            ),
        );
        // The footnote's `icon:` leads the title's first row, which layout
        // started past it; a first row of `''` is the icon alone.
        const first = e.titleLines[0];
        if (e.icon && first) {
            parts.push(
                entityIconMarkup(
                    e.icon,
                    first.x - FOOTNOTE_ICON_PX - ENTITY_ICON_GAP_PX,
                    iconTopForBaseline(first.y, FOOTNOTE_ICON_PX),
                    FOOTNOTE_ICON_PX,
                    iconInk(e.authored?.text, titleColor),
                    fonts.sans,
                ),
            );
        }
        const titleParts = e.titleLines.map((line) =>
            line.text === ''
                ? ''
                : textTag(
                      {
                          x: num(line.x),
                          y: num(line.y),
                          'font-family': fonts.sans,
                          'font-size': 11,
                          'font-weight': 600,
                          fill: titleColor,
                          ...authoredTextAttrs(e.authored, fonts),
                      },
                      line.text,
                  ),
        );
        // A linked footnote's title and the tile after it open the link
        // together; `noLinks` drops both the tile and the anchor.
        parts.push(
            e.link && !options.noLinks
                ? linkAnchor(
                      e.link.href,
                      titleParts.join('') +
                          linkTileMarkup(e.link.x, e.link.y, e.link.icon, palette),
                  )
                : titleParts.join(''),
        );
        // The owner follows the title and its tile, before the description:
        // a glyph, then the name in the entry's description ink, in the
        // entry's `font`, with the owner's own style over both.
        if (e.owner) {
            const { owner } = e;
            const ownerInk = owner.style?.text ?? e.authored?.text ?? descColor;
            if (owner.glyph) {
                parts.push(
                    ownerGlyphMarkup({
                        x: owner.glyph.x,
                        baselineY: owner.glyph.y,
                        size: FOOTNOTE_OWNER_GLYPH_PX,
                        // An icon that outlives `text:none` keeps a colour.
                        ink: iconInk(ownerInk, e.authored?.text ?? descColor),
                        kind: owner.kind,
                        icon: owner.icon,
                        fonts,
                    }),
                );
            }
            for (const line of owner.lines) {
                if (line.text === '') continue;
                parts.push(
                    textTag(
                        {
                            x: num(line.x),
                            y: num(line.y),
                            'font-family': e.authored?.font ? fonts[e.authored.font] : fonts.sans,
                            'font-size': 11,
                            fill: ownerInk,
                            ...authoredTextAttrs(owner.style, fonts),
                        },
                        line.text,
                    ),
                );
            }
        }
        for (const line of e.descriptionLines ?? []) {
            parts.push(
                textTag(
                    {
                        x: num(line.x),
                        y: num(line.y),
                        'font-family': fonts.sans,
                        'font-size': 11,
                        fill: e.authored?.text ?? descColor,
                        ...(e.authored?.font ? { 'font-family': fonts[e.authored.font] } : {}),
                    },
                    line.text,
                ),
            );
        }
    }
    return shadowGroup(shadow) + tag('g', { 'data-layer': 'footnotes' }, parts.join(''));
}
