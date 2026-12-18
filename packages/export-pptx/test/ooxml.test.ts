import { createHash } from 'node:crypto';
import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { exportPptx } from '../src/index.js';
import {
    appXml,
    contentTypesXml,
    createMediaStore,
    createSlideRels,
    type DeckSlide,
    deckParts,
    PART_ORDER,
    partOrder,
    presentationRelsXml,
    presentationXml,
    uriTarget,
} from '../src/ooxml.js';
import { translateSvg } from '../src/translate.js';
import { zipParts } from '../src/zip.js';
import { renderSource } from './corpus.js';
import { buildExportInputs, MINIMAL_FIXTURE } from './helpers.js';
import { assertWellFormed } from './xml.js';

const decode = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);
const sha256 = (data: Uint8Array | string): string =>
    createHash('sha256').update(data).digest('hex');

const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';

// A 1 x 1 PNG and a header-only JPEG (the translator never decodes an image).
const PNG_B64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const PNG = Uint8Array.from(atob(PNG_B64), (c) => c.charCodeAt(0));
const JPEG = Uint8Array.from(atob('/9j/4AAQ'), (c) => c.charCodeAt(0));

// A hand-written SVG with a link and both image kinds, so the one-slide hash
// below depends on this package alone, not on the renderer.
const SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200">' +
    '<rect x="0" y="0" width="400" height="200" fill="#ffffff"/>' +
    '<a href="https://example.com/"><rect x="10" y="10" width="50" height="20" fill="#3b82f6"/></a>' +
    '<text x="20" y="60" font-size="12" fill="#000000">Hello</text>' +
    '<image x="100" y="100" width="20" height="20" href="data:image/jpeg;base64,/9j/4AAQ"/>' +
    `<image x="130" y="100" width="20" height="20" href="data:image/png;base64,${PNG_B64}"/></svg>`;

describe('one slide is byte-identical to the one-slide deck', () => {
    // The hashes were taken from main before N-slide packaging (93d9c821). A
    // change to them is a change to every deck: see the determinism goldens.
    it('writes the slide-counting parts as before, by default and with N = 1', () => {
        for (const n of [undefined, 1]) {
            expect(sha256(contentTypesXml(new Set(), n))).toBe(
                'cb79f51f03c5546cfc7393c05d6b624497d8dada64d9776a42be05df69842c67',
            );
            expect(sha256(contentTypesXml(new Set(['png', 'jpeg']), n))).toBe(
                'b364d0f3766c4342f2468542ef5be90ef4b213b3c3ec2a8a2d5370ed1f0f96f9',
            );
            expect(sha256(appXml(n))).toBe(
                '75e0f98e82377a0316aaf1b267001de5f8d26ff4a91649853eba21378c24f38b',
            );
            expect(sha256(presentationXml(12192000, 6858000, n))).toBe(
                '3d4a496550d90b945ae4ec3435b1d8a9bd684b38fb44cee29da4b723315bc0e8',
            );
            expect(sha256(presentationRelsXml(n))).toBe(
                '338f9beb36acbdab12243b4b859875a80b1e54d7829161d7a8f54a4e8b7ccb7b',
            );
        }
        expect(partOrder()).toEqual([...PART_ORDER]);
        expect(PART_ORDER).toHaveLength(16);
    });

    it('zips the same deck, with a link and two images, as before', async () => {
        const inputs = await buildExportInputs(MINIMAL_FIXTURE);
        const notices: string[] = [];
        const deck = await exportPptx(inputs, SVG, { onWarning: (m) => notices.push(m) });
        expect(notices).toEqual([]);
        expect(sha256(deck)).toBe(
            'f87a0692194a2d8051db6e85f344c07d1af835648301534272e3177de9f48886',
        );
    });
});

describe('N-slide parts', () => {
    it('puts each slide and its rels, in order, after the layout parts', () => {
        const order = partOrder(3);
        const layout = order.indexOf('ppt/slideLayouts/_rels/slideLayout1.xml.rels');
        expect(order.slice(layout + 1, layout + 7)).toEqual([
            'ppt/slides/slide1.xml',
            'ppt/slides/_rels/slide1.xml.rels',
            'ppt/slides/slide2.xml',
            'ppt/slides/_rels/slide2.xml.rels',
            'ppt/slides/slide3.xml',
            'ppt/slides/_rels/slide3.xml.rels',
        ]);
        expect(order[layout + 7]).toBe('ppt/theme/theme1.xml');
        expect(order).toHaveLength(20);
        expect(new Set(order).size).toBe(order.length);
    });

    it('keeps rId1 for the master, gives the slides rId2 to rId(N+1), and shifts the rest up', () => {
        const rels = presentationRelsXml(3);
        assertWellFormed(rels, 'presentation.xml.rels');
        const items = [...rels.matchAll(/Id="(rId\d+)" Type="([^"]+)" Target="([^"]+)"/g)].map(
            (m) => [m[1], m[2].slice(R.length), m[3]],
        );
        expect(items).toEqual([
            ['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'],
            ['rId2', 'slide', 'slides/slide1.xml'],
            ['rId3', 'slide', 'slides/slide2.xml'],
            ['rId4', 'slide', 'slides/slide3.xml'],
            ['rId5', 'presProps', 'presProps.xml'],
            ['rId6', 'viewProps', 'viewProps.xml'],
            ['rId7', 'theme', 'theme/theme1.xml'],
            ['rId8', 'tableStyles', 'tableStyles.xml'],
        ]);
    });

    it('lists the slides in sldIdLst with ids from 256 and the matching r:ids', () => {
        const pres = presentationXml(12192000, 6858000, 3);
        assertWellFormed(pres, 'presentation.xml');
        expect(pres).toContain(
            '<p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId3"/>' +
                '<p:sldId id="258" r:id="rId4"/></p:sldIdLst>',
        );
        expect(pres).toContain('<p:sldMasterId id="2147483648" r:id="rId1"/>');
    });

    it('gives every slide a content type override, in slide order', () => {
        const types = contentTypesXml(new Set(['png']), 3);
        assertWellFormed(types, '[Content_Types].xml');
        const parts = [...types.matchAll(/PartName="([^"]+)" ContentType="([^"]+)"/g)];
        const slides = parts.filter((m) => m[1].startsWith('/ppt/slides/'));
        expect(slides.map((m) => m[1])).toEqual([
            '/ppt/slides/slide1.xml',
            '/ppt/slides/slide2.xml',
            '/ppt/slides/slide3.xml',
        ]);
        for (const m of slides) {
            expect(m[2]).toBe(
                'application/vnd.openxmlformats-officedocument.presentationml.slide+xml',
            );
        }
        // Overrides keep partOrder's order.
        expect(parts.map((m) => m[1].slice(1))).toEqual(
            partOrder(3).filter((p) => p !== '[Content_Types].xml' && !p.endsWith('.rels')),
        );
        expect(types).toContain('<Default Extension="png" ContentType="image/png"/>');
    });

    it('counts the slides in app.xml', () => {
        expect(appXml(3)).toContain('<Application>nowline</Application><Slides>3</Slides>');
    });

    it('rejects a slide count that is not a positive integer', () => {
        expect(() => partOrder(0)).toThrow(RangeError);
        expect(() => appXml(1.5)).toThrow(RangeError);
        expect(() => presentationRelsXml(-1)).toThrow(RangeError);
        expect(() =>
            deckParts({
                core: { title: 't', date: '2026-01-05' },
                slideWidthEmu: 1,
                slideHeightEmu: 1,
                slides: [],
            }),
        ).toThrow(RangeError);
    });
});

describe('shared media and per-slide relationships', () => {
    it('stores identical bytes once and numbers new media in first-occurrence order', () => {
        const media = createMediaStore();
        expect(media.add(PNG, 'png')).toBe('ppt/media/image1.png');
        expect(media.add(JPEG, 'jpeg')).toBe('ppt/media/image2.jpeg');
        expect(media.add(Uint8Array.from(PNG), 'png')).toBe('ppt/media/image1.png');
        // Same length, different bytes: a new part.
        const other = Uint8Array.from(PNG);
        other[other.length - 1] ^= 1;
        expect(media.add(other, 'png')).toBe('ppt/media/image3.png');
        expect(media.parts.map((m) => m.path)).toEqual([
            'ppt/media/image1.png',
            'ppt/media/image2.jpeg',
            'ppt/media/image3.png',
        ]);
        expect([...media.extensions]).toEqual(['png', 'jpeg']);
    });

    it('numbers links and images from rId2 on one counter per slide, sharing the media', () => {
        const media = createMediaStore();
        const first = createSlideRels(media);
        expect(first.link('https://a.example/')).toBe('rId2');
        expect(first.image(PNG, 'png')).toBe('rId3');
        expect(first.link('https://a.example/')).toBe('rId2');
        expect(first.image(Uint8Array.from(PNG), 'png')).toBe('rId3');
        expect(first.image(JPEG, 'jpeg')).toBe('rId4');

        // A second slide starts again at rId2 and points at the same logo part.
        const second = createSlideRels(media);
        expect(second.image(PNG, 'png')).toBe('rId2');
        expect(second.link('https://a.example/')).toBe('rId3');
        expect(second.items).toEqual([
            { id: 'rId2', type: `${R}image`, target: '../media/image1.png' },
            { id: 'rId3', type: `${R}hyperlink`, target: 'https://a.example/', mode: 'External' },
        ]);
        expect(media.parts).toHaveLength(2);
    });
});

describe('uriTarget', () => {
    it('keeps a URL that is already a valid URI', () => {
        const url = "https://a.example/p/x_y-z.~?q=1&r=a%20b#frag:@!$'()*+,;=[]";
        expect(uriTarget(url)).toBe(url);
    });

    // Regression: a link with a space reached the slide rels as written, and a
    // relationship Target must be a URI.
    it('percent-encodes characters a URI cannot hold', () => {
        expect(uriTarget('https://jira.example/issues/?jql=project = X')).toBe(
            'https://jira.example/issues/?jql=project%20=%20X',
        );
        expect(uriTarget('https://a.example/x|y{z}^`"<>\\')).toBe(
            'https://a.example/x%7Cy%7Bz%7D%5E%60%22%3C%3E%5C',
        );
        expect(uriTarget('https://a.example/café/🚜')).toBe(
            'https://a.example/caf%C3%A9/%F0%9F%9A%9C',
        );
    });

    it('encodes a bare percent sign but keeps an existing escape', () => {
        expect(uriTarget('https://a.example/100%/a%2Fb')).toBe('https://a.example/100%25/a%2Fb');
    });

    it('writes a lone surrogate as U+FFFD', () => {
        expect(uriTarget('https://a.example/\ud800')).toBe('https://a.example/%EF%BF%BD');
    });

    it('writes the encoded target into the slide rels and reuses its id', () => {
        const rels = createSlideRels(createMediaStore());
        expect(rels.link('https://a.example/a b')).toBe('rId2');
        expect(rels.link('https://a.example/a b')).toBe('rId2');
        expect(rels.items).toEqual([
            {
                id: 'rId2',
                type: `${R}hyperlink`,
                target: 'https://a.example/a%20b',
                mode: 'External',
            },
        ]);
    });
});

describe('a three-slide deck', () => {
    const SOURCE = `nowline v1

roadmap logo-png "Logo" author:"Acme" logo:"./logo.png" start:2026-01-05

swimlane build "Build"
  item design "Design" duration:1w status:done
`;

    /** Three SVGs with the same logo; the second also has a JPEG and a link of its own. */
    async function threeSlides(): Promise<Record<string, Uint8Array>> {
        const svg = await renderSource(SOURCE, { 'logo.png': { bytes: PNG, mime: 'image/png' } });
        const extra = svg.replace(
            '</svg>',
            '<a href="https://example.com/"><rect x="0" y="0" width="9" height="9" fill="#000"/></a>' +
                '<image x="0" y="0" width="9" height="9" href="data:image/jpeg;base64,/9j/4AAQ"/></svg>',
        );
        const media = createMediaStore();
        const slides: DeckSlide[] = [svg, extra, svg].map((s) => {
            const rels = createSlideRels(media);
            const { shapesXml, background } = translateSvg(s, {
                emuPerPx: 9525,
                offsetX: 0,
                offsetY: 0,
                linkRel: rels.link,
                imageRel: rels.image,
                onWarning: () => {},
            });
            return { shapesXml, background, rels: rels.items };
        });
        const parts = deckParts({
            core: { title: 'Three', author: 'Acme', date: '2026-01-05' },
            slideWidthEmu: 12192000,
            slideHeightEmu: 6858000,
            slides,
            media,
        });
        return unzipSync(zipParts(parts, new Date(Date.UTC(2026, 0, 5))));
    }

    it('stores the parts in partOrder, then one media part per distinct image', async () => {
        const files = await threeSlides();
        expect(Object.keys(files)).toEqual([
            ...partOrder(3),
            'ppt/media/image1.png',
            'ppt/media/image2.jpeg',
        ]);
        for (const [path, bytes] of Object.entries(files)) {
            if (path.startsWith('ppt/media/')) continue;
            assertWellFormed(decode(bytes), path);
        }
        expect(decode(files['docProps/app.xml'])).toContain('<Slides>3</Slides>');
    });

    it('points every slide at the one logo part', async () => {
        const files = await threeSlides();
        for (const n of [1, 2, 3]) {
            const rels = decode(files[`ppt/slides/_rels/slide${n}.xml.rels`]);
            const logo =
                /<Relationship Id="(rId\d+)" Type="[^"]*\/image" Target="\.\.\/media\/image1\.png"\/>/.exec(
                    rels,
                );
            expect(logo, `slide ${n}`).not.toBeNull();
            expect(decode(files[`ppt/slides/slide${n}.xml`])).toContain(
                `<a:blip r:embed="${logo?.[1]}">`,
            );
        }
        const second = decode(files['ppt/slides/_rels/slide2.xml.rels']);
        expect(second).toContain('Target="../media/image2.jpeg"');
        expect(second).toContain('Target="https://example.com/" TargetMode="External"');
    });

    it('resolves every relationship, ids are unique, and every part has a content type', async () => {
        const files = await threeSlides();
        const names = Object.keys(files);
        for (const rel of names.filter((p) => p.endsWith('.rels'))) {
            const xml = decode(files[rel]);
            const ids = [...xml.matchAll(/ Id="([^"]+)"/g)].map((m) => m[1]);
            expect(new Set(ids).size, rel).toBe(ids.length);
            const dir = rel.replace(/_rels\/[^/]*$/, '');
            for (const m of xml.matchAll(/Target="([^"]+)"( TargetMode="External")?/g)) {
                if (m[2]) continue;
                const target = new URL(m[1], `http://x/${dir}`).pathname.slice(1);
                expect(names, `${rel} -> ${m[1]}`).toContain(target);
            }
        }
        // Every r:id in presentation.xml names a relationship of the right type.
        const pres = decode(files['ppt/presentation.xml']);
        const presRels = decode(files['ppt/_rels/presentation.xml.rels']);
        const sldIds = [...pres.matchAll(/<p:sldId id="(\d+)" r:id="(rId\d+)"\/>/g)];
        expect(sldIds.map((m) => m[1])).toEqual(['256', '257', '258']);
        sldIds.forEach((m, i) => {
            expect(presRels).toContain(
                `Id="${m[2]}" Type="${R}slide" Target="slides/slide${i + 1}.xml"`,
            );
        });

        const types = decode(files['[Content_Types].xml']);
        const overrides = [...types.matchAll(/PartName="\/([^"]+)"/g)].map((m) => m[1]);
        const defaults = [...types.matchAll(/Extension="([^"]+)"/g)].map((m) => m[1]);
        for (const part of names) {
            if (part === '[Content_Types].xml') continue;
            const ext = part.slice(part.lastIndexOf('.') + 1);
            if (ext === 'rels' || part.startsWith('ppt/media/')) expect(defaults).toContain(ext);
            else expect(overrides, part).toContain(part);
        }
        for (const part of overrides) expect(names).toContain(part);
        expect(defaults).toEqual(['rels', 'xml', 'png', 'jpeg']);
    });
});
