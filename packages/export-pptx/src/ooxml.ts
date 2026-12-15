// The fixed OOXML parts of a one-slide deck, as string templates.
//
// Spec: specs/pptx-export.md § Design > Packaging. Everything here is a pure
// function of its arguments: no clock, no locale, no randomness. The slide's
// shape tree comes from `translate.ts`; this file knows nothing about SVG.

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

/** Every part's path (no leading slash) in the order the zip stores them. */
export const PART_ORDER = [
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
    'ppt/slides/slide1.xml',
    'ppt/slides/_rels/slide1.xml.rels',
    'ppt/theme/theme1.xml',
    'ppt/presProps.xml',
    'ppt/viewProps.xml',
    'ppt/tableStyles.xml',
] as const;

/** Parts that carry an `Override` content type, in `PART_ORDER` order. */
const OVERRIDES: ReadonlyArray<readonly [string, string]> = [
    ['/docProps/core.xml', 'application/vnd.openxmlformats-package.core-properties+xml'],
    ['/docProps/app.xml', 'application/vnd.openxmlformats-officedocument.extended-properties+xml'],
    ['/ppt/presentation.xml', `${CT}presentation.main+xml`],
    ['/ppt/slideMasters/slideMaster1.xml', `${CT}slideMaster+xml`],
    ['/ppt/slideLayouts/slideLayout1.xml', `${CT}slideLayout+xml`],
    ['/ppt/slides/slide1.xml', `${CT}slide+xml`],
    ['/ppt/theme/theme1.xml', 'application/vnd.openxmlformats-officedocument.theme+xml'],
    ['/ppt/presProps.xml', `${CT}presProps+xml`],
    ['/ppt/viewProps.xml', `${CT}viewProps+xml`],
    ['/ppt/tableStyles.xml', `${CT}tableStyles+xml`],
];

/** `Default` content types for the media extensions a deck uses, in this fixed order. */
const MEDIA_TYPES: ReadonlyArray<readonly [string, string]> = [
    ['png', 'image/png'],
    ['jpeg', 'image/jpeg'],
];

export function contentTypesXml(mediaExtensions: ReadonlySet<string> = new Set()): string {
    const media = MEDIA_TYPES.filter(([ext]) => mediaExtensions.has(ext))
        .map(([ext, type]) => `<Default Extension="${ext}" ContentType="${type}"/>`)
        .join('');
    const overrides = OVERRIDES.map(
        ([part, type]) => `<Override PartName="${part}" ContentType="${type}"/>`,
    ).join('');
    return (
        `${DECL}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        `<Default Extension="xml" ContentType="application/xml"/>${media}` +
        `${overrides}</Types>`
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

export function appXml(): string {
    return (
        `${DECL}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">` +
        '<Application>nowline</Application><Slides>1</Slides></Properties>'
    );
}

export function presentationXml(slideWidthEmu: number, slideHeightEmu: number): string {
    return (
        `${DECL}<p:presentation ${NS_ALL}>` +
        '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>' +
        '<p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst>' +
        `<p:sldSz cx="${slideWidthEmu}" cy="${slideHeightEmu}"/>` +
        '<p:notesSz cx="6858000" cy="9144000"/>' +
        '<p:defaultTextStyle><a:lvl1pPr><a:defRPr sz="1800"/></a:lvl1pPr></p:defaultTextStyle>' +
        '</p:presentation>'
    );
}

export function presentationRelsXml(): string {
    return relationships([
        { id: 'rId1', type: `${R}slideMaster`, target: 'slideMasters/slideMaster1.xml' },
        { id: 'rId2', type: `${R}slide`, target: 'slides/slide1.xml' },
        { id: 'rId3', type: `${R}presProps`, target: 'presProps.xml' },
        { id: 'rId4', type: `${R}viewProps`, target: 'viewProps.xml' },
        { id: 'rId5', type: `${R}theme`, target: 'theme/theme1.xml' },
        { id: 'rId6', type: `${R}tableStyles`, target: 'tableStyles.xml' },
    ]);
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
