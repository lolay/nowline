// MIME inference for roadmap assets (logos and icons). Pure string work, so
// the browser-safe kernel entry and the Node-only `./node` subpath share it.

/** The MIME type a data URI should carry for the asset named `ref`, by extension. */
export function guessMime(ref: string): string {
    const dot = ref.lastIndexOf('.');
    const ext = dot === -1 ? '' : ref.slice(dot).toLowerCase();
    if (ext === '.svg') return 'image/svg+xml';
    if (ext === '.png') return 'image/png';
    if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
    if (ext === '.webp') return 'image/webp';
    return 'application/octet-stream';
}
