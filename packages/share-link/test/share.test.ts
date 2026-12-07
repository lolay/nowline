import { unzlibSync, zlibSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import {
    buildShareLink,
    DEFAULT_SHARE_BASE,
    decodeText,
    embedBundleUrl,
    encodeText,
    parseLocationHash,
    ShareDecodeError,
} from '../src/index.js';

// ---------------------------------------------------------------------------
// encodeText — round-trip + wire-format assertions
// ---------------------------------------------------------------------------

describe('encodeText', () => {
    it('round-trips through unzlibSync', () => {
        const source = 'roadmap alpha "Hello" start:2026-01-01 scale:1w\n';
        const fragment = encodeText(source);
        expect(fragment.startsWith('#text=')).toBe(true);

        // Reverse: base64url → standard base64 → bytes → unzlib → UTF-8
        const b64 = fragment.slice('#text='.length).replace(/-/g, '+').replace(/_/g, '/');
        // Restore padding
        const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
        const binary = atob(padded);
        const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
        const decoded = new TextDecoder().decode(unzlibSync(bytes));
        expect(decoded).toBe(source);
    });

    it('produces valid RFC 1950 zlib header bytes (CMF=0x78)', () => {
        // RFC 1950 §2.2: CMF byte 0x78 = deflate with 32 KB window (the most
        // common fflate default). The first byte of the zlib stream must be
        // 0x78 so that native CompressionStream('deflate') decoders and third-
        // party receivers interoperate without wire-format changes.
        const source = 'hello';
        const fragment = encodeText(source);
        const b64 = fragment.slice('#text='.length).replace(/-/g, '+').replace(/_/g, '/');
        const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
        const binary = atob(padded);
        const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
        // CMF = 0x78 (deflate, window=32KB), FLG makes CMF*256+FLG divisible by 31
        expect(bytes[0]).toBe(0x78);
        // The second byte (FLG) together with CMF must satisfy the divisibility-by-31 check.
        expect((bytes[0] * 256 + bytes[1]) % 31).toBe(0);
    });

    it('uses base64url encoding (no +, /, or = characters)', () => {
        // Try several inputs to hit the character replacements
        const sources = ['short', 'a'.repeat(1000), 'roadmap r "R" start:2026-01-05 scale:2w\n'];
        for (const s of sources) {
            const payload = encodeText(s).slice('#text='.length);
            expect(payload).not.toMatch(/[+/=]/);
        }
    });

    it('produces deterministic output for the same input', () => {
        const source = 'hello world';
        expect(encodeText(source)).toBe(encodeText(source));
    });
});

// ---------------------------------------------------------------------------
// buildShareLink — share matrix
// ---------------------------------------------------------------------------

describe('buildShareLink — share: true (default)', () => {
    it('uses DEFAULT_SHARE_BASE and appends #text= fragment', () => {
        const source = 'hello';
        const url = buildShareLink({ source, share: true });
        expect(url).not.toBeNull();
        expect(url!.startsWith(DEFAULT_SHARE_BASE)).toBe(true);
        expect(url!).toContain('#text=');
    });

    it('returns a parseable URL', () => {
        const url = buildShareLink({ source: 'hi', share: true });
        expect(() => new URL(url!)).not.toThrow();
    });
});

describe('buildShareLink — share: string (custom base URL)', () => {
    it('uses the custom base and appends the fragment', () => {
        const base = 'https://editor.example.com';
        const url = buildShareLink({ source: 'hi', share: base });
        expect(url).not.toBeNull();
        expect(url!.startsWith(base)).toBe(true);
        expect(url!).toContain('#text=');
    });

    it('preserves an existing path in the base URL', () => {
        const base = 'https://foo.com/open';
        const url = buildShareLink({ source: 'hi', share: base });
        expect(url).not.toBeNull();
        // Path must survive; fragment is appended after the path
        expect(url!.startsWith('https://foo.com/open#')).toBe(true);
    });

    it('uses #url= when sourceUrl is an https URL', () => {
        const base = 'https://editor.example.com';
        const sourceUrl = 'https://raw.example.com/roadmap.nowline';
        const url = buildShareLink({ source: 'hi', share: base, sourceUrl });
        expect(url).not.toBeNull();
        expect(url!).toContain('#url=');
        expect(url!).not.toContain('#text=');
    });

    it('falls back to #text= when sourceUrl is not https', () => {
        const base = 'https://editor.example.com';
        const url = buildShareLink({
            source: 'hi',
            share: base,
            sourceUrl: 'http://insecure.com/r.nowline',
        });
        expect(url!).toContain('#text=');
        expect(url!).not.toContain('#url=');
    });
});

describe('buildShareLink — share: false / "none"', () => {
    it('returns null for share: false', () => {
        expect(buildShareLink({ source: 'hi', share: false })).toBeNull();
    });

    it('returns null for share: "none"', () => {
        expect(buildShareLink({ source: 'hi', share: 'none' })).toBeNull();
    });
});

describe('buildShareLink — share: { textUrl, remoteUrl } template', () => {
    const template = {
        textUrl: 'https://x.com/o?d={text}',
        remoteUrl: 'https://x.com/o?u={url}',
    };

    it('substitutes {text} for inline payloads', () => {
        const url = buildShareLink({ source: 'hello', share: template });
        expect(url).not.toBeNull();
        expect(url!.startsWith('https://x.com/o?d=')).toBe(true);
        // Payload must not contain + / = (base64url)
        const payload = url!.slice('https://x.com/o?d='.length);
        expect(payload).not.toMatch(/[+/=]/);
    });

    it('substitutes {url} when a https sourceUrl is present', () => {
        const sourceUrl = 'https://raw.example.com/r.nowline';
        const url = buildShareLink({ source: 'hi', share: template, sourceUrl });
        expect(url).not.toBeNull();
        expect(url!.startsWith('https://x.com/o?u=')).toBe(true);
        expect(url!).toContain(encodeURIComponent(sourceUrl));
    });

    it('falls back to textUrl when sourceUrl is not https', () => {
        const url = buildShareLink({
            source: 'hi',
            share: template,
            sourceUrl: 'http://insecure.com/r.nowline',
        });
        expect(url!.startsWith('https://x.com/o?d=')).toBe(true);
    });
});

describe('buildShareLink — DEFAULT_SHARE_BASE constant', () => {
    it('equals the canonical free-app open route', () => {
        expect(DEFAULT_SHARE_BASE).toBe('https://free.nowline.io/open');
    });
});

// ---------------------------------------------------------------------------
// decodeText — the inverse of encodeText
// ---------------------------------------------------------------------------

function bytesToBase64url(bytes: Uint8Array): string {
    let bin = '';
    for (const b of bytes) {
        bin += String.fromCharCode(b);
    }
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function expectDecodeError(fn: () => unknown, code: string): void {
    try {
        fn();
    } catch (err) {
        expect(err).toBeInstanceOf(ShareDecodeError);
        expect((err as ShareDecodeError).code).toBe(code);
        return;
    }
    throw new Error('expected ShareDecodeError');
}

describe('decodeText', () => {
    const sources: Record<string, string> = {
        ascii: 'roadmap alpha "Hello" start:2026-01-01 scale:1w\n',
        // Non-BMP (emoji, surrogate pairs), CJK and combining marks
        'non-ascii': 'roadmap "Launch 🚀 計画 ロードマップ café ñ é"\n',
        empty: '',
        // Big enough to span several compression blocks and the 32 KB
        // chunking in the encoder; varied so it doesn't collapse to nothing.
        large: Array.from(
            { length: 6000 },
            (_, i) => `item task${i} "Task ${i} 🚀" size:${i % 9}d`,
        ).join('\n'),
    };

    for (const [name, source] of Object.entries(sources)) {
        it(`round-trips ${name} with the #text= prefix`, () => {
            expect(decodeText(encodeText(source))).toBe(source);
        });

        it(`round-trips ${name} without the prefix`, () => {
            expect(decodeText(encodeText(source).slice('#text='.length))).toBe(source);
        });
    }

    it('keeps the large source bigger than one encoder chunk', () => {
        expect(sources.large.length).toBeGreaterThan(0x8000);
    });

    it('tolerates trailing = padding', () => {
        const payload = encodeText('padding\n').slice('#text='.length);
        expect(decodeText(`${payload}${'='.repeat((4 - (payload.length % 4)) % 4)}`)).toBe(
            'padding\n',
        );
    });

    it('rejects characters outside the base64url alphabet', () => {
        expectDecodeError(() => decodeText('#text=not base64!'), 'invalid-base64url');
        // Standard-base64 characters are not base64url.
        expectDecodeError(() => decodeText('ab+/'), 'invalid-base64url');
    });

    it('rejects a length that no byte string encodes to', () => {
        expectDecodeError(() => decodeText('abcde'), 'invalid-base64url');
    });

    it('rejects valid base64url that is not zlib data', () => {
        expectDecodeError(
            () => decodeText(bytesToBase64url(new TextEncoder().encode('hello world'))),
            'invalid-zlib',
        );
    });

    it('rejects an empty payload', () => {
        expectDecodeError(() => decodeText(''), 'invalid-zlib');
        expectDecodeError(() => decodeText('#text='), 'invalid-zlib');
    });

    it('rejects a truncated zlib stream', () => {
        const payload = encodeText(sources.large).slice('#text='.length);
        expectDecodeError(() => decodeText(payload.slice(0, 40)), 'invalid-zlib');
    });

    it('rejects zlib data that is not UTF-8', () => {
        const payload = bytesToBase64url(zlibSync(Uint8Array.from([0xff, 0xfe, 0xfd])));
        expectDecodeError(() => decodeText(payload), 'invalid-utf8');
    });

    it('throws an Error subclass with a name and message', () => {
        let caught: unknown;
        try {
            decodeText('!!');
        } catch (err) {
            caught = err;
        }
        expect(caught).toBeInstanceOf(Error);
        expect((caught as Error).name).toBe('ShareDecodeError');
        expect((caught as Error).message).toMatch(/base64url/);
    });
});

// ---------------------------------------------------------------------------
// parseLocationHash — every branch
// ---------------------------------------------------------------------------

describe('parseLocationHash', () => {
    const source = 'roadmap alpha "Héllo 🚀"\n';
    const text = encodeText(source);
    const remote = 'https://example.com/roadmaps/a b.nowline?x=1&y=2';
    const urlHash = `#url=${encodeURIComponent(remote)}`;

    it('returns decoded text for #text=', () => {
        expect(parseLocationHash(text)).toEqual({ kind: 'text', source });
    });

    it('treats the leading # as optional', () => {
        expect(parseLocationHash(text.slice(1))).toEqual({ kind: 'text', source });
        expect(parseLocationHash(urlHash.slice(1))).toEqual({ kind: 'url', url: remote });
    });

    it('returns the decoded URL for #url=', () => {
        expect(parseLocationHash(urlHash)).toEqual({ kind: 'url', url: remote });
    });

    it('lets #text= win over #url=, in either order', () => {
        expect(parseLocationHash(`${text}&${urlHash.slice(1)}`)).toEqual({ kind: 'text', source });
        expect(parseLocationHash(`${urlHash}&${text.slice(1)}`)).toEqual({ kind: 'text', source });
    });

    it('returns none for an empty or bare hash', () => {
        expect(parseLocationHash('')).toEqual({ kind: 'none' });
        expect(parseLocationHash('#')).toEqual({ kind: 'none' });
    });

    it('returns none for an unrelated hash', () => {
        expect(parseLocationHash('#section-2')).toEqual({ kind: 'none' });
        expect(parseLocationHash('#foo=bar')).toEqual({ kind: 'none' });
    });

    it('returns none for a #url= that is not https', () => {
        expect(parseLocationHash('#url=http%3A%2F%2Fexample.com%2Fa.nowline')).toEqual({
            kind: 'none',
        });
        expect(parseLocationHash('#url=javascript%3Aalert(1)')).toEqual({ kind: 'none' });
        expect(parseLocationHash('#url=not%20a%20url')).toEqual({ kind: 'none' });
        expect(parseLocationHash('#url=')).toEqual({ kind: 'none' });
    });

    it('throws on a malformed #text= payload instead of falling back to #url=', () => {
        expectDecodeError(() => parseLocationHash('#text=!!!'), 'invalid-base64url');
        expectDecodeError(
            () => parseLocationHash(`#text=!!!&${urlHash.slice(1)}`),
            'invalid-base64url',
        );
        expectDecodeError(() => parseLocationHash('#text='), 'invalid-zlib');
    });

    it('reads what buildShareLink wrote', () => {
        const inline = new URL(buildShareLink({ source, share: true }) as string);
        expect(parseLocationHash(inline.hash)).toEqual({ kind: 'text', source });

        const remoteLink = new URL(
            buildShareLink({ source, sourceUrl: remote, share: true }) as string,
        );
        expect(parseLocationHash(remoteLink.hash)).toEqual({ kind: 'url', url: remote });
    });
});

// ---------------------------------------------------------------------------
// embedBundleUrl
// ---------------------------------------------------------------------------

describe('embedBundleUrl', () => {
    it('builds the jsDelivr bundle URL for a dist-tag', () => {
        expect(embedBundleUrl('latest')).toBe(
            'https://cdn.jsdelivr.net/npm/@nowline/embed@latest/dist/nowline.min.js',
        );
    });

    it('builds it for an exact version, a range and a pre-release', () => {
        expect(embedBundleUrl('0.14.0')).toBe(
            'https://cdn.jsdelivr.net/npm/@nowline/embed@0.14.0/dist/nowline.min.js',
        );
        expect(embedBundleUrl('0.14')).toBe(
            'https://cdn.jsdelivr.net/npm/@nowline/embed@0.14/dist/nowline.min.js',
        );
        expect(embedBundleUrl('1.0.0-rc.1')).toBe(
            'https://cdn.jsdelivr.net/npm/@nowline/embed@1.0.0-rc.1/dist/nowline.min.js',
        );
    });

    it('rejects a tag that would change the URL path', () => {
        for (const bad of ['', ' ', '1.0.0/../x', '../x', '1..0', 'a b', '@x', 'a?b', 'a#b']) {
            expect(() => embedBundleUrl(bad), JSON.stringify(bad)).toThrow(RangeError);
        }
    });
});
