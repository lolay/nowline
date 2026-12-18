// What the strip under the in-chat preview offers, listed in the tool result.
//
// The view draws exactly this list (src/ui/strip.ts), so what a caller can do
// from the preview is decided here, per result, and never by the view. A later
// result for a signed-in caller can list more (a Save, more download formats)
// without a change to the view; today every caller gets Download, Expand and
// the Nowline link.

import { DEFAULT_SHARE_URL } from '@nowline/config';
import { WINDOW_FORMATS } from '@nowline/export';
import { buildShareLink, type ShareOption } from '@nowline/share-link';
import { shareOptionFor } from './share-url.js';
import { type DownloadFormat, PREVIEW_META_KEY, type StripAction } from './ui/payload.js';

/**
 * What Download offers, in order. Each is a format `export_roadmap_file` takes,
 * except `nowline`, the source itself (no call). A later format (a signed-in
 * caller's) is added here and in that tool, and nowhere else.
 */
export const DOWNLOAD_FORMATS: readonly DownloadFormat[] = [
    { id: 'pdf', label: 'PDF' },
    { id: 'png', label: 'PNG' },
    { id: 'svg', label: 'SVG' },
    { id: 'pptx', label: 'PowerPoint' },
    { id: 'xlsx', label: 'Excel' },
    { id: 'html', label: 'HTML' },
    { id: 'mermaid', label: 'Mermaid' },
    { id: 'msproj', label: 'MS Project' },
    { id: 'nowline', label: '.nowline' },
];

/**
 * The actions for a preview of `source`; `share` is how its Nowline link is
 * built, and `roadmapId` names the file Download saves the source as (the id
 * the export tool names its files with).
 */
export function previewActions(
    source: string,
    share: ShareOption = shareOptionFor(DEFAULT_SHARE_URL),
    roadmapId = 'roadmap',
): StripAction[] {
    // The Free app's share link for this source, at the server's share URL: the
    // Nowline link, and where Download goes on a host that takes no downloads
    // (the Free app exports there).
    const href = buildShareLink({ source, share });
    const actions: StripAction[] = [
        {
            id: 'download',
            slot: 'start',
            label: 'Download',
            kind: 'download',
            formats: DOWNLOAD_FORMATS.map((f) => {
                if (f.id === 'nowline') return { ...f, fileName: `${roadmapId}.nowline` };
                // The formats that draw a date axis take the window the preview shows.
                return (WINDOW_FORMATS as readonly string[]).includes(f.id)
                    ? { ...f, window: true }
                    : f;
            }),
            ...(href !== null ? { href } : {}),
        },
        { id: 'expand', slot: 'center', label: 'Expand', kind: 'display-mode', mode: 'fullscreen' },
    ];
    if (href !== null) {
        actions.push({ id: 'nowline', slot: 'end', label: 'Nowline', kind: 'link', href });
    }
    return actions;
}

/**
 * The `_meta` for a preview result: the actions, kept out of the content the
 * model reads (the share link holds the whole source).
 */
export function previewResultMeta(
    source: string,
    share: ShareOption = shareOptionFor(DEFAULT_SHARE_URL),
    roadmapId = 'roadmap',
): Record<string, unknown> {
    return { [PREVIEW_META_KEY]: { actions: previewActions(source, share, roadmapId) } };
}
