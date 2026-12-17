// The origin share links open: the Free app of the environment the server
// belongs to. One rule for every surface that takes it (`--share-origin` on
// `npx @nowline/mcp` and on `nowline --mcp`, and the `shareOrigin` server
// option), so the wording and the checks never fork.

import { DEFAULT_SHARE_BASE } from '@nowline/share-link';

/** The production Free app: the origin of the share-link package's default base. */
export const DEFAULT_SHARE_ORIGIN = new URL(DEFAULT_SHARE_BASE).origin;

/** The path the Free app serves share links on, appended to the origin. */
const OPEN_PATH = '/open';

/** A `--share-origin` value that isn't an https origin (scheme, host, optional port). */
export class InvalidShareOriginError extends Error {
    constructor(public readonly value: string) {
        super(
            `--share-origin must be an https origin: a scheme, host and optional port, with no path, query or fragment (got ${value}).`,
        );
        this.name = 'InvalidShareOriginError';
    }
}

/**
 * Parses `--share-origin`, throwing {@link InvalidShareOriginError} unless it is
 * `https://host[:port]` and nothing more. Returns the origin without a trailing slash.
 */
export function parseShareOrigin(raw: string): string {
    const trimmed = raw.trim();
    let url: URL;
    try {
        url = new URL(trimmed);
    } catch {
        throw new InvalidShareOriginError(raw);
    }
    const bare =
        url.protocol === 'https:' &&
        url.hostname !== '' &&
        url.username === '' &&
        url.password === '' &&
        (url.pathname === '/' || url.pathname === '') &&
        url.search === '' &&
        url.hash === '' &&
        // `new URL` accepts `https://host/?` and `https://host/#`; the text must not carry them.
        !/[?#]/.test(trimmed);
    if (!bare) throw new InvalidShareOriginError(raw);
    return url.origin;
}

/** The base URL `buildShareLink` takes for a validated share origin: the origin plus `/open`. */
export function shareBaseFor(origin: string | undefined): string {
    return origin === undefined ? DEFAULT_SHARE_BASE : `${origin}${OPEN_PATH}`;
}
