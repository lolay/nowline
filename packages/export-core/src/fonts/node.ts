// Node-only font entry: the bundled-font loaders, the platform probe list and
// `resolveFonts()`. Everything here reads `node:fs`, `node:path` or
// `node:url` (or decodes with `Buffer`), so it lives behind its own subpath,
// `@nowline/export-core/fonts/node`, and the main entry never imports it: a
// browser bundle of an exporter stays free of Node builtins
// (specs/export-determinism.md § Surfaces). Browser callers load the same
// bytes with `loadBundledFontsForBrowser()` from the main entry.

export {
    BUNDLED_MONO_FAMILY,
    BUNDLED_MONO_PATH,
    BUNDLED_SANS_FAMILY,
    BUNDLED_SANS_PATH,
    clearBundledCache,
    loadBundledMono,
    loadBundledSans,
} from './bundled.js';
export {
    ALIASES,
    aliasCandidate,
    type FontCandidate,
    isAlias,
    type PlatformProbe,
    probeListFor,
} from './probe-list.js';
export {
    FontResolveError,
    type FontResolveOrigin,
    type ResolveOptions,
    type ResolveResult,
    resolveFonts,
} from './resolve.js';
