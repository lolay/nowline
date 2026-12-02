// Browser-safe font entry (`@nowline/export-core/fonts`): no Node builtins.
// The Node resolver, the bundled-font loaders and the platform probe list are
// `@nowline/export-core/fonts/node`.

export { _clearBrowserFontsCache, loadBundledFontsForBrowser } from './browser.js';
export { BUNDLED_MONO_FAMILY, BUNDLED_SANS_FAMILY } from './families.js';
export { isVariableFontBytes } from './sfns.js';
