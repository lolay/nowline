// What the strip under the in-chat preview offers, listed in the tool result.
//
// The view draws exactly this list (src/ui/strip.ts), so what a caller can do
// from the preview is decided here, per result, and never by the view. A later
// result for a signed-in caller can list more (a Save, a Download) without a
// change to the view; today every caller gets Expand and the Nowline link.

import { DEFAULT_SHARE_URL } from '@nowline/config';
import { buildShareLink, type ShareOption } from '@nowline/share-link';
import { shareOptionFor } from './share-url.js';
import { PREVIEW_META_KEY, type StripAction } from './ui/payload.js';

/** The actions for a preview of `source`; `share` is how its Nowline link is built. */
export function previewActions(
    source: string,
    share: ShareOption = shareOptionFor(DEFAULT_SHARE_URL),
): StripAction[] {
    const actions: StripAction[] = [
        { id: 'expand', slot: 'center', label: 'Expand', kind: 'display-mode', mode: 'fullscreen' },
    ];
    // The Free app's share link for this source, at the server's share URL.
    const href = buildShareLink({ source, share });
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
): Record<string, unknown> {
    return { [PREVIEW_META_KEY]: { actions: previewActions(source, share) } };
}
