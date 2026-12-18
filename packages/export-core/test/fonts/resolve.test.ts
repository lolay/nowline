import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
    BUNDLED_MONO_PATH,
    BUNDLED_SANS_PATH,
    clearBundledCache,
    FontResolveError,
    resolveFonts,
} from '../../src/fonts/node.js';

afterEach(() => clearBundledCache());

// Minimal stub TTFs — 12-byte SFNT header + the literal 'fvar' tag in a fake
// table record (for VF detection). Bytes are not valid full fonts; the
// resolver only inspects the SFNT header and table-record list to detect VF.
function makeStubTtf(extra: Record<string, Uint8Array> = {}): Uint8Array {
    const tableTags = Object.keys(extra);
    const numTables = tableTags.length;
    const headerBytes = 12 + numTables * 16;
    const tablesBytes = Object.values(extra).reduce((s, b) => s + b.byteLength, 0);
    const out = new Uint8Array(headerBytes + tablesBytes);
    const view = new DataView(out.buffer);
    view.setUint32(0, 0x00010000); // sfnt version: TrueType
    view.setUint16(4, numTables);
    view.setUint16(6, 0); // searchRange
    view.setUint16(8, 0); // entrySelector
    view.setUint16(10, 0); // rangeShift
    let offset = headerBytes;
    tableTags.forEach((tag, idx) => {
        const recOffset = 12 + idx * 16;
        const tagBytes = new TextEncoder().encode(tag);
        out.set(tagBytes, recOffset);
        view.setUint32(recOffset + 4, 0); // checksum
        view.setUint32(recOffset + 8, offset);
        view.setUint32(recOffset + 12, extra[tag].byteLength);
        out.set(extra[tag], offset);
        offset += extra[tag].byteLength;
    });
    return out;
}

const NON_VF_TTF = makeStubTtf({
    glyf: new Uint8Array([0, 0, 0, 0]),
});

const VF_TTF = makeStubTtf({
    fvar: new Uint8Array([0, 0, 0, 0]),
    glyf: new Uint8Array([0, 0, 0, 0]),
});

interface MockFs {
    files: Map<string, Uint8Array>;
    fileExists: (p: string) => boolean;
    readFileBytes: (p: string) => Promise<Uint8Array>;
}

function mockFs(files: Record<string, Uint8Array>): MockFs {
    const map = new Map(Object.entries(files));
    return {
        files: map,
        fileExists: (p: string) => map.has(p),
        readFileBytes: async (p: string) => {
            const v = map.get(p);
            if (!v) throw new Error(`mockFs: ENOENT ${p}`);
            return v;
        },
    };
}

describe('resolveFonts — explicit flag', () => {
    it('takes a literal absolute path and reports source: flag', async () => {
        // resolveFonts runs flag/env paths through `path.resolve` to normalize,
        // which on Windows turns `/abs/MyFont.ttf` into `D:\\abs\\MyFont.ttf`.
        // Resolve once and key the stub on the same value so the lookup hits
        // on every platform.
        const myFontPath = path.resolve('/abs/MyFont.ttf');
        const fs = mockFs({ [myFontPath]: NON_VF_TTF });
        const result = await resolveFonts({
            fontSans: myFontPath,
            fontMono: myFontPath,
            fileExists: fs.fileExists,
            readFileBytes: fs.readFileBytes,
            platform: 'linux',
            env: {},
            isStdoutTty: true,
        });
        expect(result.sans.source).toBe('flag');
        expect(result.sans.path).toBe(myFontPath);
        expect(result.sans.bytes).toBe(NON_VF_TTF);
        expect(result.sans.isVariableFont).toBe(false);
    });

    it('flags an absent path with FontResolveError', async () => {
        const fs = mockFs({});
        await expect(
            resolveFonts({
                fontSans: '/abs/Missing.ttf',
                fileExists: fs.fileExists,
                readFileBytes: fs.readFileBytes,
                platform: 'linux',
                env: {},
                isStdoutTty: true,
            }),
        ).rejects.toBeInstanceOf(FontResolveError);
    });

    it('names the role and layer of a bad font value on FontResolveError', async () => {
        const fs = mockFs({});
        const base = {
            fileExists: fs.fileExists,
            readFileBytes: fs.readFileBytes,
            platform: 'linux' as const,
            isStdoutTty: true,
        };
        const origin = async (options: Parameters<typeof resolveFonts>[0]) => {
            const err = await resolveFonts({ ...base, ...options }).catch((e: unknown) => e);
            expect(err).toBeInstanceOf(FontResolveError);
            return (err as FontResolveError).origin;
        };
        expect(await origin({ env: {}, fontSans: '/abs/Missing.ttf' })).toEqual({
            role: 'sans',
            source: 'flag',
        });
        expect(await origin({ env: { NOWLINE_FONT_MONO: '/abs/Missing.ttf' } })).toEqual({
            role: 'mono',
            source: 'env',
        });
        expect(await origin({ env: {}, rcFontSans: '/abs/Missing.ttf' })).toEqual({
            role: 'sans',
            source: 'rc',
        });
    });

    it('guards an explicit variable font: substitutes bundled and sets variableSubstituted', async () => {
        const sfPath = path.resolve('/abs/SF.ttf');
        const fs = mockFs({ [sfPath]: VF_TTF });
        const result = await resolveFonts({
            fontSans: sfPath,
            fileExists: fs.fileExists,
            readFileBytes: fs.readFileBytes,
            platform: 'darwin',
            env: {},
            isStdoutTty: true,
        });
        // VF guard fires: the bundled static DejaVu is substituted.
        expect(result.sansVariableFontSubstituted).toBe(true);
        expect(result.sans.isVariableFont).toBe(false);
        expect(result.sans.source).toBe('bundled');
        expect(result.sans.name).toBe('DejaVu Sans');
    });
});

describe('resolveFonts — env', () => {
    it('NOWLINE_FONT_SANS wins over the probe list', async () => {
        const envFontPath = path.resolve('/abs/EnvFont.ttf');
        const fs = mockFs({
            [envFontPath]: NON_VF_TTF,
            '/System/Library/Fonts/SFNS.ttf': VF_TTF, // probe candidate
        });
        const result = await resolveFonts({
            fileExists: fs.fileExists,
            readFileBytes: fs.readFileBytes,
            platform: 'darwin',
            env: { NOWLINE_FONT_SANS: envFontPath },
            isStdoutTty: true,
        });
        expect(result.sans.source).toBe('env');
        expect(result.sans.path).toBe(envFontPath);
    });
});

describe('resolveFonts — headless', () => {
    it('--headless skips probe and lands on bundled', async () => {
        const fs = mockFs({});
        const result = await resolveFonts({
            headless: true,
            fileExists: fs.fileExists,
            readFileBytes: fs.readFileBytes,
            platform: 'linux',
            env: {},
            isStdoutTty: true,
        });
        expect(result.sans.source).toBe('headless');
        expect(result.sans.name).toBe('DejaVu Sans');
        expect(result.mono.source).toBe('headless');
        expect(result.mono.name).toBe('DejaVu Sans Mono');
        expect(result.sansFellBackToBundled).toBe(false); // headless is not "fell back"
        expect(result.monoFellBackToBundled).toBe(false);
    });

    it('NOWLINE_HEADLESS=1 implies headless', async () => {
        const fs = mockFs({});
        const result = await resolveFonts({
            fileExists: fs.fileExists,
            readFileBytes: fs.readFileBytes,
            platform: 'linux',
            env: { NOWLINE_HEADLESS: '1' },
            isStdoutTty: true,
        });
        expect(result.sans.source).toBe('headless');
    });

    it('CI=true with no TTY auto-headless when not disabled', async () => {
        const fs = mockFs({});
        const result = await resolveFonts({
            fileExists: fs.fileExists,
            readFileBytes: fs.readFileBytes,
            platform: 'linux',
            env: { CI: 'true' },
            isStdoutTty: false,
        });
        expect(result.sans.source).toBe('headless');
    });

    it('CI=true with TTY does NOT auto-headless (useSystemFonts reaches probe)', async () => {
        const fs = mockFs({
            '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf': NON_VF_TTF,
            '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf': NON_VF_TTF,
        });
        const result = await resolveFonts({
            useSystemFonts: true,
            fileExists: fs.fileExists,
            readFileBytes: fs.readFileBytes,
            platform: 'linux',
            env: { CI: 'true' },
            isStdoutTty: true,
        });
        expect(result.sans.source).toBe('probe');
    });

    it('disableAutoHeadless suppresses the CI heuristic even without a TTY', async () => {
        const fs = mockFs({
            '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf': NON_VF_TTF,
            '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf': NON_VF_TTF,
        });
        const result = await resolveFonts({
            disableAutoHeadless: true,
            useSystemFonts: true,
            fileExists: fs.fileExists,
            readFileBytes: fs.readFileBytes,
            platform: 'linux',
            env: { CI: 'true' },
            isStdoutTty: false,
        });
        expect(result.sans.source).toBe('probe');
    });
});

describe('resolveFonts — precedence: flag, headless, env, rc, CI heuristic', () => {
    const flagPath = path.resolve('/abs/Flag.ttf');
    const envPath = path.resolve('/abs/Env.ttf');
    const rcPath = path.resolve('/abs/Rc.ttf');
    const files = () =>
        mockFs({ [flagPath]: NON_VF_TTF, [envPath]: NON_VF_TTF, [rcPath]: NON_VF_TTF });
    const base = (fs: MockFs) => ({
        fileExists: fs.fileExists,
        readFileBytes: fs.readFileBytes,
        platform: 'linux' as const,
        isStdoutTty: true,
    });

    it('flag beats env and rc', async () => {
        const result = await resolveFonts({
            ...base(files()),
            fontSans: flagPath,
            rcFontSans: rcPath,
            env: { NOWLINE_FONT_SANS: envPath },
        });
        expect(result.sans).toMatchObject({ source: 'flag', path: flagPath });
    });

    it('env beats rc (the rc is the lowest explicit choice)', async () => {
        const result = await resolveFonts({
            ...base(files()),
            rcFontSans: rcPath,
            rcFontMono: rcPath,
            env: { NOWLINE_FONT_SANS: envPath },
        });
        expect(result.sans).toMatchObject({ source: 'env', path: envPath });
        // No env for mono, so the rc applies; each role resolves on its own.
        expect(result.mono).toMatchObject({ source: 'rc', path: rcPath });
    });

    it('an rc font applies when nothing above it is set', async () => {
        const result = await resolveFonts({ ...base(files()), rcFontSans: rcPath, env: {} });
        expect(result.sans).toMatchObject({ source: 'rc', path: rcPath });
        expect(result.mono.source).toBe('bundled');
    });

    it('an rc font that is a variable font is substituted and flagged', async () => {
        const fs = mockFs({ [rcPath]: VF_TTF });
        const result = await resolveFonts({ ...base(fs), rcFontSans: rcPath, env: {} });
        expect(result.sans.source).toBe('bundled');
        expect(result.sansVariableFontSubstituted).toBe(true);
    });

    it('explicit headless (the MCP call) beats NOWLINE_FONT_SANS and NOWLINE_FONT_MONO', async () => {
        const result = await resolveFonts({
            ...base(files()),
            headless: true,
            env: { NOWLINE_FONT_SANS: envPath, NOWLINE_FONT_MONO: envPath },
        });
        expect(result.sans).toMatchObject({ source: 'headless', name: 'DejaVu Sans' });
        expect(result.mono).toMatchObject({ source: 'headless', name: 'DejaVu Sans Mono' });
    });

    it('explicit headless beats an rc font', async () => {
        const result = await resolveFonts({
            ...base(files()),
            headless: true,
            rcFontSans: rcPath,
            env: {},
        });
        expect(result.sans.source).toBe('headless');
    });

    it('NOWLINE_HEADLESS=1 beats env and rc fonts', async () => {
        const result = await resolveFonts({
            ...base(files()),
            rcFontSans: rcPath,
            env: { NOWLINE_HEADLESS: '1', NOWLINE_FONT_SANS: envPath },
        });
        expect(result.sans.source).toBe('headless');
    });

    it('a flag font still beats explicit headless', async () => {
        const result = await resolveFonts({
            ...base(files()),
            headless: true,
            fontSans: flagPath,
            env: {},
        });
        expect(result.sans).toMatchObject({ source: 'flag', path: flagPath });
        expect(result.mono.source).toBe('headless');
    });

    it('the CI-without-TTY heuristic does not beat NOWLINE_FONT_SANS', async () => {
        const result = await resolveFonts({
            ...base(files()),
            isStdoutTty: false,
            env: { CI: 'true', NOWLINE_FONT_SANS: envPath },
        });
        expect(result.sans).toMatchObject({ source: 'env', path: envPath });
        expect(result.mono.source).toBe('headless'); // the heuristic still covers the rest
    });

    it('the CI-without-TTY heuristic does not beat an rc font', async () => {
        const result = await resolveFonts({
            ...base(files()),
            isStdoutTty: false,
            rcFontMono: rcPath,
            env: { CI: '1' },
        });
        expect(result.mono).toMatchObject({ source: 'rc', path: rcPath });
        expect(result.sans.source).toBe('headless');
    });
});

describe('resolveFonts — macOS probe list (useSystemFonts opt-in)', () => {
    it('SFNS.ttf (variable) is skipped by the VF guard; Helvetica (static) wins', async () => {
        const fs = mockFs({
            '/System/Library/Fonts/SFNS.ttf': VF_TTF,
            '/System/Library/Fonts/SFNSMono.ttf': NON_VF_TTF,
            '/System/Library/Fonts/Helvetica.ttc': NON_VF_TTF,
        });
        const result = await resolveFonts({
            useSystemFonts: true,
            fileExists: fs.fileExists,
            readFileBytes: fs.readFileBytes,
            platform: 'darwin',
            env: {},
            isStdoutTty: true,
        });
        // SFNS.ttf is a VF — probe skips it and falls to the next static candidate.
        expect(result.sans.source).toBe('probe');
        expect(result.sans.name).toBe('Helvetica');
        // SFNSMono.ttf is static — probe accepts it.
        expect(result.mono.source).toBe('probe');
        expect(result.mono.name).toBe('SF Mono');
    });

    it('SFNS.ttf missing but Helvetica.ttc present → falls to Helvetica face', async () => {
        const fs = mockFs({
            '/System/Library/Fonts/Helvetica.ttc': NON_VF_TTF,
        });
        const result = await resolveFonts({
            useSystemFonts: true,
            fileExists: fs.fileExists,
            readFileBytes: fs.readFileBytes,
            platform: 'darwin',
            env: {},
            isStdoutTty: true,
        });
        expect(result.sans.source).toBe('probe');
        expect(result.sans.name).toBe('Helvetica');
        expect(result.sans.face).toBe('Helvetica');
    });

    it('all macOS candidates absent → bundled fallback marked as fell-back', async () => {
        const fs = mockFs({});
        const result = await resolveFonts({
            useSystemFonts: true,
            fileExists: fs.fileExists,
            readFileBytes: fs.readFileBytes,
            platform: 'darwin',
            env: {},
            isStdoutTty: true,
        });
        expect(result.sans.source).toBe('bundled');
        expect(result.mono.source).toBe('bundled');
        expect(result.sansFellBackToBundled).toBe(true);
        expect(result.monoFellBackToBundled).toBe(true);
    });
});

describe('resolveFonts — Windows probe list (useSystemFonts opt-in)', () => {
    it('Segoe UI present in WINDIR\\Fonts → hits first', async () => {
        const fs = mockFs({
            'C:\\WINDOWS\\Fonts\\segoeui.ttf': NON_VF_TTF,
            'C:\\WINDOWS\\Fonts\\consola.ttf': NON_VF_TTF,
        });
        const result = await resolveFonts({
            useSystemFonts: true,
            fileExists: fs.fileExists,
            readFileBytes: fs.readFileBytes,
            platform: 'win32',
            env: { WINDIR: 'C:\\WINDOWS' },
            isStdoutTty: true,
        });
        expect(result.sans.source).toBe('probe');
        expect(result.sans.name).toBe('Segoe UI');
        expect(result.mono.name).toBe('Consolas');
    });

    it('Segoe missing → falls to Arial', async () => {
        const fs = mockFs({
            'C:\\WINDOWS\\Fonts\\arial.ttf': NON_VF_TTF,
        });
        const result = await resolveFonts({
            useSystemFonts: true,
            fileExists: fs.fileExists,
            readFileBytes: fs.readFileBytes,
            platform: 'win32',
            env: { WINDIR: 'C:\\WINDOWS' },
            isStdoutTty: true,
        });
        expect(result.sans.name).toBe('Arial');
    });
});

describe('resolveFonts — Linux probe list (useSystemFonts opt-in, per-distro paths)', () => {
    it('Debian path resolves DejaVu', async () => {
        const fs = mockFs({
            '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf': NON_VF_TTF,
            '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf': NON_VF_TTF,
        });
        const result = await resolveFonts({
            useSystemFonts: true,
            fileExists: fs.fileExists,
            readFileBytes: fs.readFileBytes,
            platform: 'linux',
            env: {},
            isStdoutTty: true,
        });
        expect(result.sans.source).toBe('probe');
        expect(result.sans.path).toBe('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf');
    });

    it('Fedora path resolves DejaVu', async () => {
        const fs = mockFs({
            '/usr/share/fonts/dejavu/DejaVuSans.ttf': NON_VF_TTF,
            '/usr/share/fonts/dejavu/DejaVuSansMono.ttf': NON_VF_TTF,
        });
        const result = await resolveFonts({
            useSystemFonts: true,
            fileExists: fs.fileExists,
            readFileBytes: fs.readFileBytes,
            platform: 'linux',
            env: {},
            isStdoutTty: true,
        });
        expect(result.sans.path).toBe('/usr/share/fonts/dejavu/DejaVuSans.ttf');
    });

    it('Arch path resolves DejaVu', async () => {
        const fs = mockFs({
            '/usr/share/fonts/TTF/DejaVuSans.ttf': NON_VF_TTF,
            '/usr/share/fonts/TTF/DejaVuSansMono.ttf': NON_VF_TTF,
        });
        const result = await resolveFonts({
            useSystemFonts: true,
            fileExists: fs.fileExists,
            readFileBytes: fs.readFileBytes,
            platform: 'linux',
            env: {},
            isStdoutTty: true,
        });
        expect(result.sans.path).toBe('/usr/share/fonts/TTF/DejaVuSans.ttf');
    });

    it('nothing present with useSystemFonts → fell-back to bundled', async () => {
        const fs = mockFs({});
        const result = await resolveFonts({
            useSystemFonts: true,
            fileExists: fs.fileExists,
            readFileBytes: fs.readFileBytes,
            platform: 'linux',
            env: {},
            isStdoutTty: true,
        });
        expect(result.sans.source).toBe('bundled');
        expect(result.sansFellBackToBundled).toBe(true);
    });
});

describe('resolveFonts — alias resolution', () => {
    it('--font-sans sf on macOS resolves SFNS.ttf but VF guard substitutes bundled', async () => {
        const fs = mockFs({
            '/System/Library/Fonts/SFNS.ttf': VF_TTF,
        });
        const result = await resolveFonts({
            fontSans: 'sf',
            fileExists: fs.fileExists,
            readFileBytes: fs.readFileBytes,
            platform: 'darwin',
            env: {},
            isStdoutTty: true,
        });
        // SFNS.ttf is a VF — guardExplicit fires and substitutes bundled DejaVu.
        expect(result.sansVariableFontSubstituted).toBe(true);
        expect(result.sans.source).toBe('bundled');
        expect(result.sans.name).toBe('DejaVu Sans');
    });

    it('--font-sans dejavu always points at the bundled probe entry on Linux', async () => {
        const fs = mockFs({
            '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf': NON_VF_TTF,
        });
        const result = await resolveFonts({
            fontSans: 'dejavu',
            fileExists: fs.fileExists,
            readFileBytes: fs.readFileBytes,
            platform: 'linux',
            env: {},
            isStdoutTty: true,
        });
        expect(result.sans.source).toBe('flag');
        expect(result.sans.name).toBe('DejaVu Sans');
    });

    it('alias for a non-mapped role throws', async () => {
        const fs = mockFs({});
        await expect(
            resolveFonts({
                fontMono: 'helvetica',
                fileExists: fs.fileExists,
                readFileBytes: fs.readFileBytes,
                platform: 'darwin',
                env: {},
                isStdoutTty: true,
            }),
        ).rejects.toBeInstanceOf(FontResolveError);
    });
});

describe('resolveFonts — bundled fallback determinism', () => {
    it('two consecutive calls return byte-identical bundled bytes', async () => {
        const fs = mockFs({});
        const a = await resolveFonts({
            headless: true,
            fileExists: fs.fileExists,
            readFileBytes: fs.readFileBytes,
            platform: 'linux',
            env: {},
            isStdoutTty: true,
        });
        clearBundledCache();
        const b = await resolveFonts({
            headless: true,
            fileExists: fs.fileExists,
            readFileBytes: fs.readFileBytes,
            platform: 'linux',
            env: {},
            isStdoutTty: true,
        });
        // Buffer.compare is O(n) native memcmp; vitest's `toEqual` walks the
        // typed array element-by-element, which on Windows CI workers can push
        // ~740 KB + ~330 KB comparisons past the default 5 s test budget.
        expect(a.sans.bytes.byteLength).toBe(b.sans.bytes.byteLength);
        expect(a.mono.bytes.byteLength).toBe(b.mono.bytes.byteLength);
        expect(Buffer.compare(a.sans.bytes, b.sans.bytes)).toBe(0);
        expect(Buffer.compare(a.mono.bytes, b.mono.bytes)).toBe(0);
    });

    it('bundled DejaVu bytes are non-empty', async () => {
        const result = await resolveFonts({ headless: true });
        expect(result.sans.bytes.byteLength).toBeGreaterThan(100_000);
        expect(result.mono.bytes.byteLength).toBeGreaterThan(100_000);
    });

    it('bundled paths point at the on-disk DejaVu files', () => {
        expect(BUNDLED_SANS_PATH.endsWith('DejaVuSans.ttf')).toBe(true);
        expect(BUNDLED_MONO_PATH.endsWith('DejaVuSansMono.ttf')).toBe(true);
    });
});

describe('resolveFonts — fellBackToBundled flag', () => {
    it('explicit headless does NOT mark fellBack', async () => {
        const result = await resolveFonts({
            headless: true,
            platform: 'linux',
            env: {},
            isStdoutTty: true,
            fileExists: () => false,
            readFileBytes: async () => new Uint8Array(),
        });
        expect(result.sansFellBackToBundled).toBe(false);
    });

    it('bundled-first default (no useSystemFonts) does NOT mark fellBack', async () => {
        // Bundled is the intended default, not a fallback — fellBack stays false.
        const result = await resolveFonts({
            platform: 'linux',
            env: {},
            isStdoutTty: true,
            fileExists: () => false,
            readFileBytes: async () => new Uint8Array(),
        });
        expect(result.sansFellBackToBundled).toBe(false);
        expect(result.monoFellBackToBundled).toBe(false);
    });

    it('useSystemFonts opt-in with no system fonts present marks fellBack', async () => {
        const result = await resolveFonts({
            useSystemFonts: true,
            platform: 'linux',
            env: {},
            isStdoutTty: true,
            fileExists: () => false,
            readFileBytes: async () => new Uint8Array(),
        });
        expect(result.sansFellBackToBundled).toBe(true);
        expect(result.monoFellBackToBundled).toBe(true);
    });
});

describe('resolveFonts — bundled-first default', () => {
    it('no options → bundled DejaVu on macOS (no probe needed)', async () => {
        const result = await resolveFonts({
            fileExists: () => false, // system fonts absent — irrelevant; no probe runs
            readFileBytes: async () => new Uint8Array(),
            platform: 'darwin',
            env: {},
            isStdoutTty: true,
        });
        expect(result.sans.source).toBe('bundled');
        expect(result.sans.name).toBe('DejaVu Sans');
        expect(result.mono.source).toBe('bundled');
        expect(result.mono.name).toBe('DejaVu Sans Mono');
        expect(result.sansFellBackToBundled).toBe(false);
        expect(result.sansVariableFontSubstituted).toBe(false);
    });

    it('no options → bundled DejaVu on Windows (no probe needed)', async () => {
        const result = await resolveFonts({
            fileExists: () => false,
            readFileBytes: async () => new Uint8Array(),
            platform: 'win32',
            env: { WINDIR: 'C:\\WINDOWS' },
            isStdoutTty: true,
        });
        expect(result.sans.source).toBe('bundled');
        expect(result.sans.name).toBe('DejaVu Sans');
    });

    it('no options → bundled DejaVu on Linux (no probe needed)', async () => {
        const result = await resolveFonts({
            fileExists: () => false,
            readFileBytes: async () => new Uint8Array(),
            platform: 'linux',
            env: {},
            isStdoutTty: true,
        });
        expect(result.sans.source).toBe('bundled');
        expect(result.sans.name).toBe('DejaVu Sans');
    });
});
