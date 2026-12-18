// The tool-name contract (specs/mcp-tool-names.md): the exact tools/list name
// set. Each tool is registered once, under its snake_case name only.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Connected, connectEra, ERAS } from './support/connect.js';

// Spelled out here, not read from scripts/expected-tools.json, so the two
// lists check each other.
const NEW_NAMES = [
    'convert_roadmap',
    'create_roadmap',
    'delete_roadmap',
    'export_roadmap',
    'export_roadmap_file',
    'get_capabilities',
    'get_examples',
    'get_reference',
    'get_schema',
    'list_formats',
    'list_icons',
    'list_locales',
    'list_roadmaps',
    'list_templates',
    'list_themes',
    'read_roadmap',
    'render_roadmap',
    'share_roadmap',
    'update_roadmap',
    'validate_roadmap',
];

describe.each(ERAS)('@nowline/mcp tool names (%s)', (era) => {
    let connected: Connected;

    beforeAll(async () => {
        connected = await connectEra(era);
    });

    afterAll(async () => {
        await connected.close();
    });

    it('lists exactly the 20 snake_case names, and no old name', async () => {
        const { tools } = await connected.client.listTools();
        expect(tools.map((t) => t.name).sort()).toEqual([...NEW_NAMES].sort());
        expect(tools.some((t) => /^Deprecated/.test(t.description ?? ''))).toBe(false);
    });
});
