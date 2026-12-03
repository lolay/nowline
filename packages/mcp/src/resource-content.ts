// The text behind the `nowline://` documentation resources.
//
// One definition feeds both `resources/read` (server.ts) and the MCP prompts
// (prompts.ts), which embed these resources in full. Keeping them in one place
// means a prompt can never ship a resource whose text differs from, or is
// missing relative to, what a client gets by reading the same URI.

import { CONVERSIONS_GUIDE, EXAMPLES, REFERENCE_MAN_PAGE } from './generated/resources.js';

export const REFERENCE_URI = 'nowline://reference';
export const EXAMPLES_URI = 'nowline://examples';
export const CONVERSIONS_URI = 'nowline://conversions';

export const TEXT_MIME_TYPE = 'text/plain';

export interface TextResourceContent {
    uri: string;
    text: string;
    mimeType: string;
}

/** What `resources/read` returns for `nowline://reference`: the full nowline.5 man page. */
export function referenceContents(): TextResourceContent[] {
    return [{ uri: REFERENCE_URI, text: REFERENCE_MAN_PAGE, mimeType: TEXT_MIME_TYPE }];
}

/** What `resources/read` returns for `nowline://examples`: one entry per bundled example. */
export function examplesContents(): TextResourceContent[] {
    return EXAMPLES.map((ex) => ({
        uri: `${EXAMPLES_URI}/${ex.name}`,
        text: `# ${ex.name}\n\n${ex.content}`,
        mimeType: TEXT_MIME_TYPE,
    }));
}

/** What `resources/read` returns for `nowline://conversions`. */
export function conversionsContents(): TextResourceContent[] {
    return [{ uri: CONVERSIONS_URI, text: CONVERSIONS_GUIDE, mimeType: TEXT_MIME_TYPE }];
}

/**
 * Separator between entries when a multi-entry resource (`nowline://examples`)
 * is embedded as the single text of one prompt message.
 */
export const EMBED_ENTRY_SEPARATOR = '\n\n';
