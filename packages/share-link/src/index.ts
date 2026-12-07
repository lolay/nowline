// Share-link generation for the "Share on Nowline" anchor that the
// auto-scan loop appends after each rendered SVG, and that the MCP
// render/export tools return as a `shareUrl`, and the matching decoder a
// receiving app (an editor opened from that link) runs on `location.hash`.
//
// Single source of truth for the share-link grammar (normative — defined
// in specs/embed.md):
//   #text=base64url(zlib(utf8(source)))
//   #url=<https-url>
//
// zlib = RFC 1950 via fflate zlibSync (byte-compatible with native
// CompressionStream('deflate')); base64url strips padding and maps
// +→- /→_.
//
// Sync, single code path, works in every browser and in Node — no
// feature-detect, no runtime branch. This is the leaf both @nowline/embed
// and @nowline/mcp import so the encoder never forks, and the one a
// consumer imports so the decoder never forks either.

import { unzlibSync, zlibSync } from 'fflate';

export const DEFAULT_SHARE_BASE = 'https://free.nowline.io/open';

/**
 * The `share` initialize option selects where share links point.
 *
 * - `true` — use DEFAULT_SHARE_BASE (the default).
 * - `string` — a base URL with optional path; built via the URL API so
 *   `https://foo.com/open` → `https://foo.com/open#text=…`.
 * - `false` / `'none'` — disable the share anchor entirely.
 * - `{ textUrl, remoteUrl }` — escape hatch for non-hash URL shapes;
 *   `{text}` substituted with the base64url payload, `{url}` with the
 *   percent-encoded source URL.
 */
export type ShareOption = boolean | 'none' | string | { textUrl: string; remoteUrl: string };

/**
 * Encode source text → `#text=<base64url(zlib(utf8(source)))>`.
 *
 * The return value includes the `#text=` key so callers can use it
 * directly as a URL fragment.
 *
 * Sync, single code path, no feature-detect.
 */
export function encodeText(source: string): string {
    return `#text=${_encodePayload(source)}`;
}

const TEXT_PREFIX = '#text=';

/** base64url(zlib(utf8(source))) without the `#text=` prefix. */
function _encodePayload(source: string): string {
    const bytes = new TextEncoder().encode(source);
    const compressed = zlibSync(bytes);
    // Convert Uint8Array to binary string for btoa. Chunked to avoid
    // call-stack limits on large payloads.
    const chunk = 0x8000; // 32 KB — safe below JS engine stack limits
    let bin = '';
    for (let i = 0; i < compressed.length; i += chunk) {
        bin += String.fromCharCode(...compressed.subarray(i, i + chunk));
    }
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export interface BuildShareLinkOptions {
    /** The roadmap source text (used to build the #text= fragment). */
    source: string;
    /**
     * Resolved source URL for the block (per-block → global → undefined).
     * Only `https:` URLs are emitted as `#url=`; anything else falls
     * back to the inline `#text=` encoding.
     */
    sourceUrl?: string | undefined;
    /** The `share` option from InitializeOptions. */
    share: ShareOption;
}

/**
 * Build the full "Share on Nowline" URL for a rendered block.
 *
 * Returns `null` when `share` is `false` or `'none'`, signalling that
 * no anchor should be rendered.
 */
export function buildShareLink({ source, sourceUrl, share }: BuildShareLinkOptions): string | null {
    if (share === false || share === 'none') {
        return null;
    }

    if (typeof share === 'object') {
        // Template mode: { textUrl, remoteUrl }
        if (sourceUrl !== undefined && _isHttps(sourceUrl)) {
            return share.remoteUrl.replace('{url}', encodeURIComponent(sourceUrl));
        }
        return share.textUrl.replace('{text}', _encodePayload(source));
    }

    // share === true → DEFAULT_SHARE_BASE; share is a string → custom base URL
    const base = share === true ? DEFAULT_SHARE_BASE : share;
    const url = new URL(base);

    if (sourceUrl !== undefined && _isHttps(sourceUrl)) {
        url.hash = `url=${encodeURIComponent(sourceUrl)}`;
    } else {
        url.hash = `text=${_encodePayload(source)}`;
    }

    return url.toString();
}

function _isHttps(url: string): boolean {
    try {
        return new URL(url).protocol === 'https:';
    } catch {
        return false;
    }
}

export type ShareDecodeErrorCode = 'invalid-base64url' | 'invalid-zlib' | 'invalid-utf8';

/**
 * Thrown by `decodeText` and `parseLocationHash` when a `#text=` payload
 * can't be turned back into source. `code` says which layer failed.
 */
export class ShareDecodeError extends Error {
    readonly code: ShareDecodeErrorCode;

    constructor(code: ShareDecodeErrorCode, message: string) {
        super(message);
        this.name = 'ShareDecodeError';
        this.code = code;
    }
}

/**
 * Decode `base64url(zlib(utf8(source)))` back to the source text; the
 * inverse of `encodeText`.
 *
 * Accepts the payload with or without the `#text=` prefix, so it takes
 * `encodeText`'s return value as-is. Trailing `=` padding is tolerated
 * (the encoder never writes it).
 *
 * @throws {ShareDecodeError} on bad base64url, bad zlib data or invalid UTF-8.
 */
export function decodeText(payload: string): string {
    const body = payload.startsWith(TEXT_PREFIX) ? payload.slice(TEXT_PREFIX.length) : payload;
    const bytes = _base64urlToBytes(body);

    let inflated: Uint8Array;
    try {
        inflated = unzlibSync(bytes);
    } catch (err) {
        throw new ShareDecodeError(
            'invalid-zlib',
            `Share link payload is not valid zlib data: ${_reason(err)}`,
        );
    }

    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(inflated);
    } catch {
        throw new ShareDecodeError(
            'invalid-utf8',
            'Share link payload does not decode to valid UTF-8 text',
        );
    }
}

/**
 * What a location hash carries:
 * - `text`: an inline roadmap, already decoded.
 * - `url`: an https URL to fetch the roadmap from.
 * - `none`: neither (empty hash, another key, or an unusable `#url=`).
 */
export type LocationHashResult =
    | { kind: 'text'; source: string }
    | { kind: 'url'; url: string }
    | { kind: 'none' };

/**
 * Read a share link out of `location.hash`. The leading `#` is optional.
 *
 * `#text=` wins over `#url=` when both are present. A `#url=` is returned
 * only when it is a valid `https:` URL (the grammar emits no other scheme),
 * otherwise the result is `none`; callers never get a `javascript:` or
 * `data:` URL to act on.
 *
 * @throws {ShareDecodeError} when `#text=` is present but its payload is
 * malformed. It does not fall back to `#url=`: a broken link should say so.
 */
export function parseLocationHash(hash: string): LocationHashResult {
    const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);

    const text = params.get('text');
    if (text !== null) {
        return { kind: 'text', source: decodeText(text) };
    }

    const url = params.get('url');
    if (url !== null && _isHttps(url)) {
        return { kind: 'url', url };
    }

    return { kind: 'none' };
}

const EMBED_BUNDLE_BASE = 'https://cdn.jsdelivr.net/npm/@nowline/embed';
const EMBED_TAG = /^[A-Za-z0-9][A-Za-z0-9._+-]*$/;

/**
 * The jsDelivr URL of the `@nowline/embed` browser bundle for a dist-tag or
 * version: `embedBundleUrl('latest')`, `embedBundleUrl('0.14.0')`, or a
 * range jsDelivr resolves such as `'0.14'`.
 *
 * @throws {RangeError} when the tag could change the URL's path
 * (`/`, `..`, whitespace, an empty string).
 */
export function embedBundleUrl(tagOrVersion: string): string {
    if (!EMBED_TAG.test(tagOrVersion) || tagOrVersion.includes('..')) {
        throw new RangeError(
            `Not a valid @nowline/embed tag or version: ${JSON.stringify(tagOrVersion)}`,
        );
    }
    return `${EMBED_BUNDLE_BASE}@${tagOrVersion}/dist/nowline.min.js`;
}

function _base64urlToBytes(body: string): Uint8Array {
    const unpadded = body.replace(/=+$/, '');
    // A base64 group is 4 chars; a lone trailing char can't encode a byte.
    if (!/^[A-Za-z0-9_-]*$/.test(unpadded) || unpadded.length % 4 === 1) {
        throw new ShareDecodeError(
            'invalid-base64url',
            'Share link payload is not valid base64url',
        );
    }
    const bin = atob(unpadded.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
}

function _reason(err: unknown): string {
    return err instanceof Error ? err.message : String(err);
}
