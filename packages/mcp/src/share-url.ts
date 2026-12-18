// Where the MCP server's share links open: the `--share-url` flag, else
// `NOWLINE_SHARE_URL`, else the `share-url` config key, else the production
// Free app. The rule itself (the template, its checks and the default) lives
// once, in `@nowline/config`; this file only layers the sources and hands
// `@nowline/share-link` its template mode.
//
// The config key is first-file-wins like the render keys, so a project's
// `.config/nowline*.yaml` can point its company's links at its own app. A
// person who wants their own server over that sets the flag or the env var.

import {
    DEFAULT_SHARE_URL,
    parseShareUrl,
    readConfigKey,
    SHARE_URL_ENV,
    shareUrlFromEnv,
} from '@nowline/config';
import { DEFAULT_SHARE_BASE, type ShareOption } from '@nowline/share-link';
import type { McpConfigFile } from './config-file.js';
import { InputRequiredError } from './diagnostics.js';

/** A `--share-url` (or `NOWLINE_SHARE_URL`) value that isn't a share URL template; startup stops with it. */
export class InvalidShareUrlError extends Error {
    constructor(
        public readonly value: string,
        detail: string,
        source: string = '--share-url',
    ) {
        super(`${source} ${detail} (got ${value}).`);
        this.name = 'InvalidShareUrlError';
    }
}

/**
 * Checks a `--share-url` value (or, with `source`, the `NOWLINE_SHARE_URL` one), throwing
 * {@link InvalidShareUrlError}. Returns it unchanged.
 */
export function checkShareUrlFlag(raw: string, source?: string): string {
    const parsed = parseShareUrl(raw);
    if (!parsed.ok) throw new InvalidShareUrlError(raw, parsed.detail, source);
    return raw;
}

/**
 * The share URL the process was started with: `--share-url`, else `NOWLINE_SHARE_URL`, each
 * checked as the flag is. Either one outranks every config file, so it is resolved once at
 * startup; undefined leaves the choice to the config file's `share-url` and then the default.
 */
export function startupShareUrl(
    flag: string | undefined,
    env: Readonly<Record<string, string | undefined>> = process.env,
): string | undefined {
    if (flag !== undefined) return checkShareUrlFlag(flag);
    const fromEnv = shareUrlFromEnv(env);
    return fromEnv === undefined ? undefined : checkShareUrlFlag(fromEnv, SHARE_URL_ENV);
}

/**
 * The template share links use for one call: the flag (`flagUrl`, checked at
 * startup), else the config file's `share-url`, else the default. A bad file
 * value is the tool's input error, as the other config problems are.
 */
export function resolveShareOption(flagUrl: string | undefined, file: McpConfigFile): ShareOption {
    let template = flagUrl;
    if (template === undefined) {
        const fromFile = readConfigKey(file.config, 'share-url');
        const parsed = parseShareUrl(fromFile ?? undefined);
        if (!parsed.ok) {
            throw new InputRequiredError(`${file.path ?? 'config'}: share-url ${parsed.detail}.`);
        }
        template = parsed.value;
    }
    return shareOptionFor(template ?? DEFAULT_SHARE_URL);
}

/**
 * The share-link template form for a checked template. This server only builds
 * `#text=` links, so `remoteUrl` is never used; it keeps the default's
 * `#url=` shape rather than inventing a second placeholder.
 */
export function shareOptionFor(template: string): ShareOption {
    return { textUrl: template, remoteUrl: `${DEFAULT_SHARE_BASE}#url={url}` };
}
