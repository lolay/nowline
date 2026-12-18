// `share-url`: where a share link opens, as a URL template (the MCP server's
// `share_roadmap` link and the preview strip's Nowline link; `--share-url`
// and the config key are the two ways to set it). One rule for every surface
// that takes it, so the checks and the default never fork.
//
// The template has one `{text}`, which the link builder replaces with the
// base64url payload (`@nowline/share-link`'s template mode). The default is
// the share-link package's own base, so the default has one owner.

import { DEFAULT_SHARE_BASE } from '@nowline/share-link';
import type { OptionParse, OptionSpec } from './surface-options.js';

/** The placeholder the link builder replaces with the encoded roadmap. */
export const SHARE_URL_PLACEHOLDER = '{text}';

/** The production Free app's share URL: the share-link base with the payload fragment. */
export const DEFAULT_SHARE_URL = `${DEFAULT_SHARE_BASE}#text=${SHARE_URL_PLACEHOLDER}`;

/**
 * Checks a share URL template: `{text}` exactly once, and an absolute `https:`
 * URL once it is replaced. The error is the detail without a lead, so each
 * surface names its own source (`--share-url`, `config share-url`).
 */
export function parseShareUrl(raw: unknown): OptionParse<string> {
    if (raw === undefined) return { ok: true, value: undefined };
    if (typeof raw !== 'string') {
        return { ok: false, detail: `must be a URL template containing ${SHARE_URL_PLACEHOLDER}` };
    }
    const count = raw.split(SHARE_URL_PLACEHOLDER).length - 1;
    if (count !== 1) {
        return {
            ok: false,
            detail: `must contain ${SHARE_URL_PLACEHOLDER} exactly once (found ${count})`,
        };
    }
    // The placeholder is the roadmap payload: it belongs in the path, query or fragment, never in
    // the host or port, where it would build a different (and unusable) address.
    const head = raw.slice(0, raw.indexOf(SHARE_URL_PLACEHOLDER));
    if (/^https:\/\/[^/?#]*$/i.test(head)) {
        return {
            ok: false,
            detail: `must put ${SHARE_URL_PLACEHOLDER} after the host, in the path, query or fragment`,
        };
    }
    let protocol: string | undefined;
    try {
        protocol = new URL(raw.replace(SHARE_URL_PLACEHOLDER, 'x')).protocol;
    } catch {
        // An unparsable value is reported below, as a URL that isn't absolute.
    }
    if (protocol !== 'https:') {
        return {
            ok: false,
            detail: `must be an absolute https URL once ${SHARE_URL_PLACEHOLDER} is replaced`,
        };
    }
    return { ok: true, value: raw };
}

/** How the `share-url` key is read. Only the MCP server and `--print-config` read it. */
export const SHARE_URL_SPEC: Readonly<OptionSpec<string>> = Object.freeze({
    rcKey: 'share-url',
    parse: parseShareUrl,
});
