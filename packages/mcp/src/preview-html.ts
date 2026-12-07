// The MCP Apps preview document, decompressed on first use.
//
// scripts/bundle-ui.mjs stores it brotli-compressed because it rides in every
// compiled CLI binary but is read only when a host fetches the ui:// resource
// (lolay/nowline#363). Decoding takes a few milliseconds once per server
// process; the string is cached after that.

import { brotliDecompressSync } from 'node:zlib';
import { PREVIEW_HTML_BROTLI_BASE64 } from './generated/ui-bundle.js';

let cached: string | undefined;

/** The static text/html;profile=mcp-app document served as the ui:// preview resource. */
export function previewHtml(): string {
    cached ??= brotliDecompressSync(Buffer.from(PREVIEW_HTML_BROTLI_BASE64, 'base64')).toString(
        'utf8',
    );
    return cached;
}
