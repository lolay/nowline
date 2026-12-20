import { DEFAULT_SHARE_BASE } from '@nowline/share-link';
import { describe, expect, it } from 'vitest';
import {
    DEFAULT_SHARE_URL,
    parseShareUrl,
    pickShareUrl,
    SHARE_URL_ENV,
    SHARE_URL_SPEC,
    shareUrlFromEnv,
} from '../src/index.js';

describe('DEFAULT_SHARE_URL', () => {
    it('is the share-link base with the payload fragment, and passes its own check', () => {
        expect(DEFAULT_SHARE_URL).toBe(`${DEFAULT_SHARE_BASE}#text={text}`);
        expect(parseShareUrl(DEFAULT_SHARE_URL)).toEqual({ ok: true, value: DEFAULT_SHARE_URL });
    });
});

describe('parseShareUrl', () => {
    it.each([
        'https://app.example.test/open#text={text}',
        'https://app.example.test:8443/nowline/open#text={text}',
        'https://app.example.test/open?data={text}',
    ])('accepts %j', (raw) => {
        expect(parseShareUrl(raw)).toEqual({ ok: true, value: raw });
    });

    it('treats an absent value as unset', () => {
        expect(parseShareUrl(undefined)).toEqual({ ok: true, value: undefined });
    });

    it('refuses a template with no {text}', () => {
        expect(parseShareUrl('https://app.example.test/open')).toEqual({
            ok: false,
            detail: 'must contain {text} exactly once (found 0)',
        });
    });

    it('refuses a template with two {text}', () => {
        expect(parseShareUrl('https://app.example.test/open#text={text}&again={text}')).toEqual({
            ok: false,
            detail: 'must contain {text} exactly once (found 2)',
        });
    });

    it.each([
        'https://{text}.app.example.test/open',
        'https://app.example.test:{text}/open',
        'https://app.example.test{text}',
        'https://{text}',
    ])('refuses %j: {text} must come after the host', (raw) => {
        expect(parseShareUrl(raw)).toEqual({
            ok: false,
            detail: 'must put {text} after the host, in the path, query or fragment',
        });
    });

    it.each([
        'http://app.example.test/open#text={text}',
        'ftp://app.example.test/open#text={text}',
        'app.example.test/open#text={text}',
        '/open#text={text}',
        '{text}',
    ])('refuses %j: not an absolute https URL', (raw) => {
        expect(parseShareUrl(raw)).toEqual({
            ok: false,
            detail: 'must be an absolute https URL once {text} is replaced',
        });
    });

    // The WHATWG parser tidies each of these into a valid URL, but the link builder substitutes
    // the raw string, so the check must refuse what it would have tidied.
    it.each([
        ['https:{text}', 'must be an absolute https URL once {text} is replaced'],
        [
            'https:/app.example.test/#text={text}',
            'must be an absolute https URL once {text} is replaced',
        ],
        [
            'https:app.example.test/#text={text}',
            'must be an absolute https URL once {text} is replaced',
        ],
        [
            'https:\\\\app.example.test/#text={text}',
            'must not contain whitespace, control characters or backslashes',
        ],
        [
            ' https://app.example.test/#text={text}',
            'must not contain whitespace, control characters or backslashes',
        ],
        [
            'https://app.example.test/#text={text}\n',
            'must not contain whitespace, control characters or backslashes',
        ],
        [
            'https://app.example.test/#text={text} ',
            'must not contain whitespace, control characters or backslashes',
        ],
        [
            'https://app.example.test/\t#text={text}',
            'must not contain whitespace, control characters or backslashes',
        ],
        ['https:///open#text={text}', 'must name a host after https://'],
        ['https://#text={text}', 'must name a host after https://'],
    ])('refuses the unclean %j', (raw, detail) => {
        expect(parseShareUrl(raw)).toEqual({ ok: false, detail });
    });

    it('takes an upper-case scheme', () => {
        const raw = 'HTTPS://app.example.test/open#text={text}';
        expect(parseShareUrl(raw)).toEqual({ ok: true, value: raw });
    });

    it.each([42, true, ['https://x.test/#text={text}'], null])(
        'refuses a non-string: %j',
        (raw) => {
            expect(parseShareUrl(raw)).toMatchObject({ ok: false });
        },
    );
});

describe('SHARE_URL_SPEC', () => {
    it('is the share-url config key', () => {
        expect(SHARE_URL_SPEC.rcKey).toBe('share-url');
    });
});

describe('shareUrlFromEnv', () => {
    it('is NOWLINE_SHARE_URL', () => {
        expect(SHARE_URL_ENV).toBe('NOWLINE_SHARE_URL');
    });

    it('reads the variable, and treats unset or empty as unset', () => {
        expect(shareUrlFromEnv({ NOWLINE_SHARE_URL: 'https://x.test/#text={text}' })).toBe(
            'https://x.test/#text={text}',
        );
        expect(shareUrlFromEnv({})).toBeUndefined();
        expect(shareUrlFromEnv({ NOWLINE_SHARE_URL: '' })).toBeUndefined();
    });
});

describe('pickShareUrl', () => {
    const env = { NOWLINE_SHARE_URL: 'https://env.test/#text={text}' };
    const file = 'https://file.test/#text={text}';

    it('ranks the flag, then the variable, then the config file', () => {
        expect(pickShareUrl('https://flag.test/#text={text}', env, file)).toMatchObject({
            kind: 'flag',
            name: '--share-url',
        });
        expect(pickShareUrl(undefined, env, file)).toMatchObject({
            kind: 'env',
            name: 'NOWLINE_SHARE_URL',
            raw: env.NOWLINE_SHARE_URL,
        });
        expect(pickShareUrl(undefined, {}, file)).toMatchObject({
            kind: 'file',
            name: 'config share-url',
            raw: file,
        });
    });

    it('is undefined when nothing sets it, and an empty flag still counts as the flag', () => {
        expect(pickShareUrl(undefined, {}, undefined)).toBeUndefined();
        expect(pickShareUrl(undefined, { NOWLINE_SHARE_URL: '' }, null)).toBeUndefined();
        expect(pickShareUrl('', env, file)).toMatchObject({ kind: 'flag', raw: '' });
    });
});
