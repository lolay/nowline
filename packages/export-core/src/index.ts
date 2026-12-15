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
    LABEL_PX,
    PAGE_FLOOR_PT,
    type PagedFormat,
    type PagePlanResult,
    type PlanPagesInput,
    planPages,
} from './page-plan.js';
export {
    type ContentScale,
    fitContent,
    isPdfPresetName,
    PageSizeParseError,
    parsePageSize,
    presetDimensions,
    presetNames,
    type ResolvedPage,
    resolvePage,
    validateMargin,
} from './pdf-page.js';
export type {
    ExportInputs,
    FontRole,
    FontSource,
    PdfLength,
    PdfLengthUnit,
    PdfOrientation,
    PdfPageSize,
    PdfPresetName,
    ResolvedFont,
    ResolvedFontPair,
} from './types.js';
export {
    LengthParseError,
    lengthToPoints,
    parseLength,
    pointsToLength,
} from './units.js';
