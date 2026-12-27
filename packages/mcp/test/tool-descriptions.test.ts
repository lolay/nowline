// A tool description says what the tool does and returns. How a model should use
// the tools and present results is the server `instructions` text's job.
// Spec: specs/mcp.md § Shared tool contract.

import { describe, expect, it } from 'vitest';
import { connectEra } from './support/connect.js';

const INSTRUCTIONS_TO_THE_MODEL = [
    /\b(?:prefer|always|never|must|do not|don't)\b/i,
    /\bcall (?:the )?`/i,
    /\buse (?:the )?`/i,
    /\bomit `/i,
    /\bto the user\b/i,
    /\bthe model\b/i,
];

describe.each([
    { mode: 'local', localFiles: true },
    { mode: 'hosted', localFiles: false },
])('tool descriptions ($mode)', ({ localFiles }) => {
    it('describe the tool and do not instruct the model', async () => {
        const { client, close } = await connectEra('2026', { server: { localFiles } });
        try {
            const { tools } = await client.listTools();
            expect(tools.length).toBeGreaterThan(0);
            const instructing = tools.flatMap(({ name, description = '' }) =>
                INSTRUCTIONS_TO_THE_MODEL.flatMap((pattern) => {
                    const match = description.match(pattern);
                    return match ? [`${name}: "${match[0]}"`] : [];
                }),
            );
            expect(instructing).toEqual([]);
        } finally {
            await close();
        }
    });

    it('leave how to show a share link to the server instructions', async () => {
        const { client, close } = await connectEra('2026', { server: { localFiles } });
        try {
            expect(client.getInstructions()).toContain(
                'Show that link as the markdown link the tool returns, not as the bare URL.',
            );
        } finally {
            await close();
        }
    });
});
