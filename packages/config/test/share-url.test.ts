import { DEFAULT_SHARE_BASE } from '@nowline/share-link';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SHARE_URL, parseShareUrl, SHARE_URL_SPEC } from '../src/index.js';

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
