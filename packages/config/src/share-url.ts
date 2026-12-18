// `share-url`: where a share link opens, as a URL template (the MCP server's
// `share_roadmap` link and the preview strip's Nowline link; `--share-url`,
// `NOWLINE_SHARE_URL` and the config key set it, in that order). One rule for
// every surface that takes it, so the checks and the default never fork.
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

/** Whether `raw` holds whitespace, a control character or a backslash (the parser reads it as `/`). */
function hasUnsafeCharacter(raw: string): boolean {
    for (const ch of raw) {
        const code = ch.codePointAt(0) ?? 0;
        if (code <= 0x20 || code === 0x7f || ch === '\\' || /\s/.test(ch)) return true;
    }
    return false;
}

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
    // The check is on the string as written, not on what a URL parser makes of it: the WHATWG
    // parser trims whitespace and reads `https:x`, `https:/x` and `https:\\x` as host `x`, and the
    // link builder substitutes the raw string, so a value the parser tidies would ship untidied.
    if (hasUnsafeCharacter(raw)) {
        return {
            ok: false,
            detail: 'must not contain whitespace, control characters or backslashes',
        };
    }
    const head = raw.slice(0, raw.indexOf(SHARE_URL_PLACEHOLDER));
    if (!/^https:\/\//i.test(head)) {
        return {
            ok: false,
            detail: `must be an absolute https URL once ${SHARE_URL_PLACEHOLDER} is replaced`,
        };
    }
    // The placeholder is the roadmap payload: it belongs in the path, query or fragment, never in
    // the host or port, where it would build a different (and unusable) address.
    const afterScheme = head.slice('https://'.length);
    const hostEnd = afterScheme.search(/[/?#]/);
    if (hostEnd === -1) {
        return {
            ok: false,
            detail: `must put ${SHARE_URL_PLACEHOLDER} after the host, in the path, query or fragment`,
        };
    }
    if (hostEnd === 0) {
        return { ok: false, detail: 'must name a host after https://' };
    }
    let protocol: string | undefined;
    try {
        protocol = new URL(raw.replace(SHARE_URL_PLACEHOLDER, 'x')).protocol;
    } catch {
        // An unparsable value (a bad port, say) is reported below, as a URL that isn't absolute.
    }
    if (protocol !== 'https:') {
        return {
            ok: false,
            detail: `must be an absolute https URL once ${SHARE_URL_PLACEHOLDER} is replaced`,
        };
    }
    return { ok: true, value: raw };
}

/** The environment variable that sets the share URL: below `--share-url`, above any config file. */
export const SHARE_URL_ENV = 'NOWLINE_SHARE_URL';

/**
 * `NOWLINE_SHARE_URL` as set, or undefined when unset or empty (as `NOWLINE_FONT_SANS` is). The
 * value is unchecked: the caller runs {@link parseShareUrl} on it, as it does for the flag.
 */
export function shareUrlFromEnv(
    env: Readonly<Record<string, string | undefined>>,
): string | undefined {
    const raw = env[SHARE_URL_ENV];
    return raw === undefined || raw === '' ? undefined : raw;
}

/** Where the share URL that wins came from, with the name an error calls it by. */
export interface ShareUrlPick {
    kind: 'flag' | 'env' | 'file';
    name: string;
    /** The value as that source gave it, unchecked: run {@link parseShareUrl} on it. */
    raw: unknown;
}

/**
 * The one ranking rule for the share URL: the flag, else `NOWLINE_SHARE_URL`, else the config
 * file's key. Undefined when none is set. Every surface that shows or checks the winner calls
 * this, so the order and the names an error uses don't fork.
 */
export function pickShareUrl(
    flag: string | undefined,
    env: Readonly<Record<string, string | undefined>>,
    fromFile?: unknown,
): ShareUrlPick | undefined {
    if (flag !== undefined) return { kind: 'flag', name: '--share-url', raw: flag };
    const fromEnv = shareUrlFromEnv(env);
    if (fromEnv !== undefined) return { kind: 'env', name: SHARE_URL_ENV, raw: fromEnv };
    if (fromFile !== undefined && fromFile !== null) {
        return { kind: 'file', name: 'config share-url', raw: fromFile };
    }
    return undefined;
}

/** How the `share-url` key is read. Only the MCP server and `--print-config` read it. */
export const SHARE_URL_SPEC: Readonly<OptionSpec<string>> = Object.freeze({
    rcKey: 'share-url',
    parse: parseShareUrl,
});
