// The OOXML parts of an N-slide deck, as string templates.
//
// Spec: specs/pptx-export.md § Design > Packaging, and specs/paged-export.md
// D7 for N slides. Everything here is a pure function of its arguments: no
// clock, no locale, no randomness. Each slide's shape tree comes from
// `translate.ts`; this file knows nothing about SVG. With one slide (every
// `slideCount` defaults to 1) the parts are byte-identical to the one-slide
// deck the exporter wrote before N slides.

const DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const NS_ALL = `xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}"`;

/** `R` in the design: the relationship-type prefix. */
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const REL_CORE =
    'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties';
const CT = 'application/vnd.openxmlformats-officedocument.presentationml.';

export function escapeXml(text: string): string {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function escapeAttr(text: string): string {
    return escapeXml(text).replace(/"/g, '&quot;');
}

export interface Relationship {
    id: string;
    type: string;
    target: string;
    /** `External` for a target outside the package (a hyperlink). */
    mode?: 'External';
}

/**
 * A hyperlink target as a valid URI. A `link:` is written as the author typed
 * it, so it can hold a space (a Jira `?jql=` search), `|`, `{` or non-ASCII
 * text; browsers accept those, but a relationship `Target` must be a URI and
 * PowerPoint offers to repair a deck whose link isn't one. Each such
 * character becomes its UTF-8 `%XX` bytes; an existing `%XX` escape and every
 * character RFC 3986 allows are kept, so a valid URL comes back unchanged.
 */
export function uriTarget(url: string): string {
    return url.replace(/%(?![0-9A-Fa-f]{2})|[^A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]/gu, (ch) => {
        try {
            return encodeURIComponent(ch);
        } catch {
            // A lone surrogate has no UTF-8 form: write U+FFFD.
            return '%EF%BF%BD';
        }
    });
}

/** Relationship type URIs: `R` of the design's relationships table. */
export const REL_TYPE = {
    hyperlink: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink',
    image: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
} as const;

function relationships(items: readonly Relationship[]): string {
    const body = items
        .map(
            (r) =>
                `<Relationship Id="${r.id}" Type="${r.type}" Target="${escapeAttr(r.target)}"` +
                `${r.mode ? ` TargetMode="${r.mode}"` : ''}/>`,
        )
        .join('');
    return `${DECL}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${body}</Relationships>`;
}

/** `ppt/slides/slide<n>.xml`: slide `n`, counted from 1. */
export function slidePartPath(n: number): string {
    return `ppt/slides/slide${n}.xml`;
}

/** `ppt/slides/_rels/slide<n>.xml.rels`: slide `n`'s relationships. */
export function slideRelsPartPath(n: number): string {
    return `ppt/slides/_rels/slide${n}.xml.rels`;
}

function assertSlideCount(slideCount: number): void {
    if (!Number.isInteger(slideCount) || slideCount < 1) {
        throw new RangeError(`slide count must be a positive integer, got ${slideCount}`);
    }
}

/**
 * Every fixed part's path (no leading slash) in the order the zip stores
 * them: each slide and its rels, in slide order, sit after the layout parts.
 * Media parts follow these.
 */
export function partOrder(slideCount = 1): string[] {
    assertSlideCount(slideCount);
    const slides: string[] = [];
    for (let n = 1; n <= slideCount; n++) slides.push(slidePartPath(n), slideRelsPartPath(n));
    return [
        '[Content_Types].xml',
        '_rels/.rels',
        'docProps/core.xml',
        'docProps/app.xml',
        'ppt/presentation.xml',
        'ppt/_rels/presentation.xml.rels',
        'ppt/slideMasters/slideMaster1.xml',
        'ppt/slideMasters/_rels/slideMaster1.xml.rels',
        'ppt/slideLayouts/slideLayout1.xml',
        'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
        ...slides,
        'ppt/theme/theme1.xml',
        'ppt/presProps.xml',
        'ppt/viewProps.xml',
        'ppt/tableStyles.xml',
    ];
}

/** The one-slide deck's 16 fixed parts, in zip order. */
export const PART_ORDER: readonly string[] = Object.freeze(partOrder(1));

/** Parts that carry an `Override` content type, in `partOrder` order. */
function overrides(slideCount: number): Array<readonly [string, string]> {
    const slides: Array<readonly [string, string]> = [];
    for (let n = 1; n <= slideCount; n++) slides.push([`/${slidePartPath(n)}`, `${CT}slide+xml`]);
    return [
        ['/docProps/core.xml', 'application/vnd.openxmlformats-package.core-properties+xml'],
        [
            '/docProps/app.xml',
            'application/vnd.openxmlformats-officedocument.extended-properties+xml',
        ],
        ['/ppt/presentation.xml', `${CT}presentation.main+xml`],
        ['/ppt/slideMasters/slideMaster1.xml', `${CT}slideMaster+xml`],
        ['/ppt/slideLayouts/slideLayout1.xml', `${CT}slideLayout+xml`],
        ...slides,
        ['/ppt/theme/theme1.xml', 'application/vnd.openxmlformats-officedocument.theme+xml'],
        ['/ppt/presProps.xml', `${CT}presProps+xml`],
        ['/ppt/viewProps.xml', `${CT}viewProps+xml`],
        ['/ppt/tableStyles.xml', `${CT}tableStyles+xml`],
    ];
}

/** `Default` content types for the media extensions a deck uses, in this fixed order. */
const MEDIA_TYPES: ReadonlyArray<readonly [string, string]> = [
    ['png', 'image/png'],
    ['jpeg', 'image/jpeg'],
];

export function contentTypesXml(
    mediaExtensions: ReadonlySet<string> = new Set(),
    slideCount = 1,
): string {
    assertSlideCount(slideCount);
    const media = MEDIA_TYPES.filter(([ext]) => mediaExtensions.has(ext))
        .map(([ext, type]) => `<Default Extension="${ext}" ContentType="${type}"/>`)
        .join('');
    const parts = overrides(slideCount)
        .map(([part, type]) => `<Override PartName="${part}" ContentType="${type}"/>`)
        .join('');
    return (
        `${DECL}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        `<Default Extension="xml" ContentType="application/xml"/>${media}` +
        `${parts}</Types>`
    );
}

export function rootRelsXml(): string {
    return relationships([
        { id: 'rId1', type: `${R}officeDocument`, target: 'ppt/presentation.xml' },
        { id: 'rId2', type: REL_CORE, target: 'docProps/core.xml' },
        { id: 'rId3', type: `${R}extended-properties`, target: 'docProps/app.xml' },
    ]);
}

export interface CoreProps {
    title: string;
    author?: string;
    /** `YYYY-MM-DD` of the UTC date; written as midnight Z. */
    date: string;
}

export function coreXml(props: CoreProps): string {
    const stamp = `${props.date}T00:00:00Z`;
    const creator = props.author ? `<dc:creator>${escapeXml(props.author)}</dc:creator>` : '';
    return (
        `${DECL}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ` +
        'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ' +
        'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
        `<dc:title>${escapeXml(props.title)}</dc:title>${creator}` +
        `<dcterms:created xsi:type="dcterms:W3CDTF">${stamp}</dcterms:created>` +
        `<dcterms:modified xsi:type="dcterms:W3CDTF">${stamp}</dcterms:modified>` +
        '</cp:coreProperties>'
    );
}

// app.xml carries no `TitlesOfParts`/`HeadingPairs`, so `Slides` is the only
// count in it.
export function appXml(slideCount = 1): string {
    assertSlideCount(slideCount);
    return (
        `${DECL}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">` +
        `<Application>nowline</Application><Slides>${slideCount}</Slides></Properties>`
    );
}

/** `presentation.xml.rels` id of slide `n`: rId1 is the master, so slide n is rId(n + 1). */
function slideRelId(n: number): string {
    return `rId${n + 1}`;
}

export function presentationXml(
    slideWidthEmu: number,
    slideHeightEmu: number,
    slideCount = 1,
): string {
    assertSlideCount(slideCount);
    // Slide ids start at 256, the lowest ST_SlideId allows.
    let sldIds = '';
    for (let n = 1; n <= slideCount; n++) {
        sldIds += `<p:sldId id="${255 + n}" r:id="${slideRelId(n)}"/>`;
    }
    return (
        `${DECL}<p:presentation ${NS_ALL}>` +
        '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>' +
        `<p:sldIdLst>${sldIds}</p:sldIdLst>` +
        `<p:sldSz cx="${slideWidthEmu}" cy="${slideHeightEmu}"/>` +
        '<p:notesSz cx="6858000" cy="9144000"/>' +
        '<p:defaultTextStyle><a:lvl1pPr><a:defRPr sz="1800"/></a:lvl1pPr></p:defaultTextStyle>' +
        '</p:presentation>'
    );
}

/**
 * rId1 is the master, rId2 to rId(N + 1) the slides in order, then presProps,
 * viewProps, theme and tableStyles.
 */
export function presentationRelsXml(slideCount = 1): string {
    assertSlideCount(slideCount);
    const items: Relationship[] = [
        { id: 'rId1', type: `${R}slideMaster`, target: 'slideMasters/slideMaster1.xml' },
    ];
    for (let n = 1; n <= slideCount; n++) {
        items.push({ id: slideRelId(n), type: `${R}slide`, target: `slides/slide${n}.xml` });
    }
    const tail: Array<readonly [string, string]> = [
        ['presProps', 'presProps.xml'],
        ['viewProps', 'viewProps.xml'],
        ['theme', 'theme/theme1.xml'],
        ['tableStyles', 'tableStyles.xml'],
    ];
    for (const [type, target] of tail) {
        items.push({ id: `rId${items.length + 1}`, type: `${R}${type}`, target });
    }
    return relationships(items);
}

const EMPTY_SP_TREE =
    '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree>';

export function slideMasterXml(): string {
    const style = (size: number): string => `<a:lvl1pPr><a:defRPr sz="${size}"/></a:lvl1pPr>`;
    return (
        `${DECL}<p:sldMaster ${NS_ALL}><p:cSld>${EMPTY_SP_TREE}</p:cSld>` +
        '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" ' +
        'accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" ' +
        'hlink="hlink" folHlink="folHlink"/>' +
        '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>' +
        `<p:txStyles><p:titleStyle>${style(4400)}</p:titleStyle><p:bodyStyle>${style(1800)}</p:bodyStyle>` +
        `<p:otherStyle>${style(1800)}</p:otherStyle></p:txStyles></p:sldMaster>`
    );
}

export function slideMasterRelsXml(): string {
    return relationships([
        { id: 'rId1', type: `${R}slideLayout`, target: '../slideLayouts/slideLayout1.xml' },
        { id: 'rId2', type: `${R}theme`, target: '../theme/theme1.xml' },
    ]);
}

export function slideLayoutXml(): string {
    return (
        `${DECL}<p:sldLayout ${NS_ALL} type="blank" preserve="1">` +
        `<p:cSld name="Blank">${EMPTY_SP_TREE}</p:cSld>` +
        '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>'
    );
}

export function slideLayoutRelsXml(): string {
    return relationships([
        { id: 'rId1', type: `${R}slideMaster`, target: '../slideMasters/slideMaster1.xml' },
    ]);
}

/** The slide: the optional solid background, then the translated shape tree. */
export function slideXml(shapesXml: string, background: string | undefined): string {
    const bg = background
        ? `<p:bg><p:bgPr><a:solidFill><a:srgbClr val="${background}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>`
        : '';
    return (
        `${DECL}<p:sld ${NS_ALL}><p:cSld>${bg}` +
        '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
        '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' +
        `${shapesXml}</p:spTree></p:cSld>` +
        '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>'
    );
}

/** Slide relationships: the layout is rId1; m2 appends links and images. */
export function slideRelsXml(extra: ReadonlyArray<Relationship> = []): string {
    return relationships([
        { id: 'rId1', type: `${R}slideLayout`, target: '../slideLayouts/slideLayout1.xml' },
        ...extra,
    ]);
}

/** A media part: its zip path and bytes. */
export interface MediaPart {
    /** `ppt/media/image<N>.<ext>`. */
    path: string;
    bytes: Uint8Array;
}

/**
 * The deck's media parts, shared by every slide. `add` returns the part path
 * for the bytes, writing a new `ppt/media/image<N>.<ext>` (N from 1, in
 * first-occurrence order) only for bytes and an extension not added before:
 * a logo repeated on every page is one part that each slide's rels point to.
 */
export interface MediaStore {
    add(bytes: Uint8Array, ext: string): string;
    /** In first-occurrence order: the zip stores them after the fixed parts. */
    readonly parts: readonly MediaPart[];
    /** Drives `contentTypesXml`'s media `Default`s. */
    readonly extensions: ReadonlySet<string>;
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
}

export function createMediaStore(): MediaStore {
    const parts: MediaPart[] = [];
    const extensions = new Set<string>();
    // Candidates by extension and length; bytes are compared only within one.
    const buckets = new Map<string, MediaPart[]>();
    return {
        parts,
        extensions,
        add(bytes, ext) {
            const key = `${ext}:${bytes.length}`;
            const bucket = buckets.get(key) ?? [];
            const found = bucket.find((m) => sameBytes(m.bytes, bytes));
            if (found) return found.path;
            const part = { path: `ppt/media/image${parts.length + 1}.${ext}`, bytes };
            bucket.push(part);
            buckets.set(key, bucket);
            parts.push(part);
            extensions.add(ext);
            return part.path;
        },
    };
}

/**
 * One slide's relationships after its layout (rId1), for `slideRelsXml`. The
 * translator's `linkRel` and `imageRel` callbacks are `link` and `image`: ids
 * run from rId2 on one counter, in first-occurrence order, one per distinct
 * hyperlink URL and one per distinct media part (images go through the deck's
 * shared `MediaStore`).
 */
export interface SlideRels {
    link(url: string): string;
    image(bytes: Uint8Array, ext: string): string;
    readonly items: readonly Relationship[];
}

export function createSlideRels(media: MediaStore): SlideRels {
    const items: Relationship[] = [];
    const links = new Map<string, string>();
    const images = new Map<string, string>();
    const next = (): string => `rId${items.length + 2}`;
    return {
        items,
        link(url) {
            let id = links.get(url);
            if (id === undefined) {
                id = next();
                links.set(url, id);
                items.push({
                    id,
                    type: REL_TYPE.hyperlink,
                    target: uriTarget(url),
                    mode: 'External',
                });
            }
            return id;
        },
        image(bytes, ext) {
            const path = media.add(bytes, ext);
            let id = images.get(path);
            if (id === undefined) {
                id = next();
                images.set(path, id);
                // From ppt/slides/: ppt/media/x is ../media/x.
                items.push({ id, type: REL_TYPE.image, target: `../${path.slice(4)}` });
            }
            return id;
        },
    };
}

/** One slide's content: what `slideXml` and `slideRelsXml` take. */
export interface DeckSlide {
    shapesXml: string;
    background: string | undefined;
    /** Relationships from rId2 on (`SlideRels.items`). */
    rels: readonly Relationship[];
}

export interface Deck {
    core: CoreProps;
    /** One size for every slide (`p:sldSz` is presentation-wide). */
    slideWidthEmu: number;
    slideHeightEmu: number;
    /** At least one, in deck order. */
    slides: readonly DeckSlide[];
    /** The deck's shared media (`createMediaStore`); omitted for none. */
    media?: Pick<MediaStore, 'parts' | 'extensions'>;
}

/**
 * Every part of the deck, keyed by zip path in zip order (`partOrder`, then
 * the media parts): what `zipParts` takes.
 */
export function deckParts(deck: Deck): Record<string, string | Uint8Array> {
    const n = deck.slides.length;
    assertSlideCount(n);
    const media = deck.media ?? { parts: [], extensions: new Set<string>() };
    const slideParts: Record<string, string> = {};
    deck.slides.forEach((slide, i) => {
        slideParts[slidePartPath(i + 1)] = slideXml(slide.shapesXml, slide.background);
        slideParts[slideRelsPartPath(i + 1)] = slideRelsXml(slide.rels);
    });
    const parts: Record<string, string | Uint8Array> = {
        '[Content_Types].xml': contentTypesXml(media.extensions, n),
        '_rels/.rels': rootRelsXml(),
        'docProps/core.xml': coreXml(deck.core),
        'docProps/app.xml': appXml(n),
        'ppt/presentation.xml': presentationXml(deck.slideWidthEmu, deck.slideHeightEmu, n),
        'ppt/_rels/presentation.xml.rels': presentationRelsXml(n),
        'ppt/slideMasters/slideMaster1.xml': slideMasterXml(),
        'ppt/slideMasters/_rels/slideMaster1.xml.rels': slideMasterRelsXml(),
        'ppt/slideLayouts/slideLayout1.xml': slideLayoutXml(),
        'ppt/slideLayouts/_rels/slideLayout1.xml.rels': slideLayoutRelsXml(),
        ...slideParts,
        'ppt/theme/theme1.xml': themeXml(),
        'ppt/presProps.xml': presPropsXml(),
        'ppt/viewProps.xml': viewPropsXml(),
        'ppt/tableStyles.xml': tableStylesXml(),
    };
    for (const m of media.parts) parts[m.path] = m.bytes;
    return parts;
}

function colorEntry(name: string, value: string): string {
    return `<a:${name}><a:srgbClr val="${value}"/></a:${name}>`;
}

export function themeXml(): string {
    const colors = [
        ['dk1', '000000'],
        ['lt1', 'FFFFFF'],
        ['dk2', '0F172A'],
        ['lt2', 'F8FAFC'],
        ['accent1', '3B82F6'],
        ['accent2', 'F59E0B'],
        ['accent3', '10B981'],
        ['accent4', 'EF4444'],
        ['accent5', '8B5CF6'],
        ['accent6', '64748B'],
        ['hlink', '2563EB'],
        ['folHlink', '7C3AED'],
    ]
        .map(([name, value]) => colorEntry(name, value))
        .join('');
    const font = '<a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/>';
    const solid = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
    const line = `<a:ln w="9525">${solid}</a:ln>`;
    const effect = '<a:effectStyle><a:effectLst/></a:effectStyle>';
    return (
        `${DECL}<a:theme xmlns:a="${NS_A}" name="Nowline"><a:themeElements>` +
        `<a:clrScheme name="Nowline">${colors}</a:clrScheme>` +
        `<a:fontScheme name="Nowline"><a:majorFont>${font}</a:majorFont><a:minorFont>${font}</a:minorFont></a:fontScheme>` +
        `<a:fmtScheme name="Nowline"><a:fillStyleLst>${solid.repeat(3)}</a:fillStyleLst>` +
        `<a:lnStyleLst>${line.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${effect.repeat(3)}</a:effectStyleLst>` +
        `<a:bgFillStyleLst>${solid.repeat(3)}</a:bgFillStyleLst></a:fmtScheme>` +
        '</a:themeElements></a:theme>'
    );
}

export function presPropsXml(): string {
    return `${DECL}<p:presentationPr ${NS_ALL}/>`;
}

// `p:normalViewPr` must hold `p:restoredLeft` and `p:restoredTop` (ECMA-376
// pml.xsd); an empty one makes PowerPoint offer to repair the deck.
export function viewPropsXml(): string {
    return (
        `${DECL}<p:viewPr ${NS_ALL}><p:normalViewPr>` +
        '<p:restoredLeft sz="15620"/><p:restoredTop sz="94660"/></p:normalViewPr>' +
        '<p:slideViewPr><p:cSldViewPr><p:cViewPr>' +
        '<p:scale><a:sx n="100" d="100"/><a:sy n="100" d="100"/></p:scale><p:origin x="0" y="0"/>' +
        '</p:cViewPr></p:cSldViewPr></p:slideViewPr><p:gridSpacing cx="76200" cy="76200"/></p:viewPr>'
    );
}

export function tableStylesXml(): string {
    return `${DECL}<a:tblStyleLst xmlns:a="${NS_A}" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>`;
}
