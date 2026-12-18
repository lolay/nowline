// Every tool the prompt texts and the condensed reference tell the model to
// call must be a name `tools/list` returns. The strings once said `validate`,
// `reference` and `examples` after those tools became `validate_roadmap`,
// `get_reference` and `get_examples`, and nothing read the prose against the
// registry. The registry is read live, so this does not pin a tool count.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Connected, connectEra, ERAS } from './support/connect.js';

const MINIMAL = 'nowline v1\n\nroadmap r "R" start:2026-01-05 scale:1w\n';

// A tool is named in prose as "call the `x` tool", "call `x` or `y`",
// "call the `x`/`y` tools" or "the `x` tool". Names here are snake_case, so a
// backticked flag, keyword or file extension never matches.
const CALL_PHRASE =
    /\b(?:call|use)\s+(?:the\s+)?((?:`[a-z][a-z0-9_]*`(?:\s*\/\s*|\s+(?:or|and)\s+)?)+)/gi;
const TOOL_PHRASE = /`([a-z][a-z0-9_]*)`\s+tools?\b/gi;

function toolNamesIn(text: string): string[] {
    const names = new Set<string>();
    for (const m of text.matchAll(CALL_PHRASE)) {
        for (const n of m[1].matchAll(/`([a-z][a-z0-9_]*)`/g)) names.add(n[1]);
    }
    for (const m of text.matchAll(TOOL_PHRASE)) names.add(m[1]);
    return [...names].sort();
}

describe('toolNamesIn', () => {
    it('reads the phrasings the prose uses', () => {
        expect(toolNamesIn('call the `validate` tool to confirm')).toEqual(['validate']);
        expect(
            toolNamesIn(
                'Call `get_reference` with `format: "full"`, or call `get_examples` for files',
            ),
        ).toEqual(['get_examples', 'get_reference']);
        expect(toolNamesIn('call the `get_reference`/`get_examples` tools')).toEqual([
            'get_examples',
            'get_reference',
        ]);
        expect(toolNamesIn('`--serve` and `include "x"` and `non-working`')).toEqual([]);
    });
});

describe.each(ERAS)('@nowline/mcp tool names in model-facing text (%s)', (era) => {
    let connected: Connected;
    let registry: Set<string>;

    beforeAll(async () => {
        connected = await connectEra(era);
        registry = new Set((await connected.client.listTools()).tools.map((t) => t.name));
    });

    afterAll(async () => {
        await connected.close();
    });

    const promptCases = [
        { name: 'create-roadmap', arguments: { description: 'Q3 platform migration' } },
        { name: 'fix-diagnostics', arguments: { source: MINIMAL } },
        {
            name: 'fix-diagnostics',
            arguments: { source: MINIMAL, diagnostics: '[{"code":"NL.E0001"}]' },
        },
        {
            name: 'convert-to-nowline',
            arguments: { source: 'gantt\nsection A\n  T: 2024-01-01, 7d' },
        },
    ];

    async function promptText(name: string, args: Record<string, string>): Promise<string> {
        const result = await connected.client.getPrompt({ name, arguments: args });
        // Only the prompt's own wording: the embedded reference and examples
        // are resources, read by `resources/read`.
        return result.messages
            .flatMap((m) => (m.content.type === 'text' ? [m.content.text] : []))
            .join('\n');
    }

    for (const c of promptCases) {
        const label = `${c.name}${'diagnostics' in c.arguments ? ' (with diagnostics)' : ''}`;
        it(`the ${label} prompt names only tools that exist`, async () => {
            const names = toolNamesIn(await promptText(c.name, c.arguments));
            expect(names.filter((n) => !registry.has(n))).toEqual([]);
        });
    }

    it('the prompts together name at least one tool (the scan is not empty)', async () => {
        const all = await Promise.all(promptCases.map((c) => promptText(c.name, c.arguments)));
        expect(toolNamesIn(all.join('\n')).length).toBeGreaterThan(0);
    });

    it('the condensed reference names only tools that exist', async () => {
        const result = await connected.client.callTool({
            name: 'get_reference',
            arguments: { format: 'condensed' },
        });
        const text = (result.content as Array<{ type: string; text?: string }>)
            .map((c) => c.text ?? '')
            .join('\n');
        const names = toolNamesIn(text);
        expect(names.length).toBeGreaterThan(0);
        expect(names.filter((n) => !registry.has(n))).toEqual([]);
    });

    it('the server instructions name only tools that exist', () => {
        const names = toolNamesIn(connected.client.getInstructions() ?? '');
        expect(names.length).toBeGreaterThan(0);
        expect(names.filter((n) => !registry.has(n))).toEqual([]);
    });
});
