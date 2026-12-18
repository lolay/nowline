// Browser-safe entry: nothing reachable from here imports a Node builtin or
// reads `Buffer`/`process`, so every exporter that imports this package bundles
// with esbuild `--platform=browser`. The Node font resolver (`resolveFonts`,
// the bundled-font loaders and paths, the platform probe list) is the
// Node-only subpath `@nowline/export-core/fonts/node`; browser callers use
// `loadBundledFontsForBrowser()` below.

export {
    type DefaultLines,
    descriptionText,
    displayLabel,
    getProp,
    getProps,
    hasProp,
    type PropertyHost,
    roadmapTitle,
    withDefaults,
} from './ast-helpers.js';
export { _clearBrowserFontsCache, loadBundledFontsForBrowser } from './fonts/browser.js';
export { BUNDLED_MONO_FAMILY, BUNDLED_SANS_FAMILY } from './fonts/families.js';
export { isVariableFontBytes } from './fonts/sfns.js';
export {
    BLANK_MARGIN_PT,
    isPptxMarginName,
    MarginParseError,
    PPTX_MARGIN_NAMES,
    parseMargin,
    resolveMargin,
    uniformMargin,
} from './margins.js';
export {
    isMinTextSize,
    LABEL_PX,
    MIN_SPLIT_GAIN,
    MIN_TEXT_SIZE_RANGE_PT,
    MinTextSizeParseError,
    PAGE_FLOOR_PT,
    type PagedFormat,
    type PagePlanResult,
    type PlanPagesInput,
    parseMinTextSize,
    planPages,
    type SplitNoticeParts,
    splitNotice,
} from './page-plan.js';
export {
    type ContentScale,
    fitContent,
    isPdfPresetName,
    listForms,
    marginSides,
    PageSizeParseError,
    PDF_PAGE_SIZE_FORMS,
    parsePageSize,
    presetDimensions,
    presetNames,
    type ResolvedPage,
    resolvePage,
    validateMargin,
} from './pdf-page.js';
export {
    isPptxPresetName,
    MAX_SLIDE_PT,
    MIN_SLIDE_PT,
    namedMarginFractions,
    PPTX_PAGE_SIZE_FORMS,
    parsePageSizeFor,
    parsePptxPageSize,
    pptxPresetNames,
    pptxSlideSize,
    SLIDE_HEIGHT_PT,
    slideLayoutsFor,
    slideLimitError,
    toPdfPageSize,
    toPptxPageSize,
    withinSlideLimits,
} from './pptx-page.js';
export type {
    ExportInputs,
    FontRole,
    FontSource,
    MarginSides,
    PageFormat,
    PageMargin,
    PageSize,
    PdfLength,
    PdfLengthUnit,
    PdfOrientation,
    PdfPageSize,
    PdfPresetName,
    PptxMarginName,
    PptxPageSize,
    PptxPresetName,
    ResolvedFont,
    ResolvedFontPair,
    SlideLayouts,
} from './types.js';
export {
    LENGTH_UNITS,
    LengthParseError,
    lengthToPoints,
    type ParseLengthOptions,
    parseLength,
    pointsToLength,
} from './units.js';
