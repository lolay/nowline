// Family names stamped on the bundled DejaVu faces. Kept apart from
// `bundled.ts` (which reads Node's `path`/`url` at module load) so the
// browser-safe entry can export them: the live-preview `@font-face`, the
// renderer's pinned `font-family` and the resvg family hints all name the same
// strings.

/**
 * Family names stamped on the bundled DejaVu faces. The resolver's
 * `ResolvedFont.name`, the renderer's pinned `font-family`, the resvg family
 * hints, and the live-preview `@font-face` must all use these exact strings
 * so preview and raster export name the same face (the WYSIWYG contract).
 */
export const BUNDLED_SANS_FAMILY = 'DejaVu Sans';
export const BUNDLED_MONO_FAMILY = 'DejaVu Sans Mono';
