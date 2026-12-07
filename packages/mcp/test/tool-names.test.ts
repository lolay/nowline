// The tool-name contract (specs/mcp-tool-names.md): the exact tools/list name
// set, and each deprecated alias behaving as its replacement. The alias half of
// this file goes in the next minor, when the aliases are removed.

import { mkdtempSync, rmSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Connected, connectEra, ERAS } from './support/connect.js';

// Spelled out here, not read from scripts/expected-tools.json, so the two
// lists check each other.
const NEW_NAMES = [
    'convert_roadmap',
    'create_roadmap',
    'delete_roadmap',
    'export_roadmap',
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

const ALIASES: Record<string, string> = {
    convert: 'convert_roadmap',
    create: 'create_roadmap',
    delete: 'delete_roadmap',
    export: 'export_roadmap',
    capabilities: 'get_capabilities',
    examples: 'get_examples',
    reference: 'get_reference',
    schema: 'get_schema',
    'list-formats': 'list_formats',
    'list-icons': 'list_icons',
    'list-locales': 'list_locales',
    list: 'list_roadmaps',
    'list-templates': 'list_templates',
    'list-themes': 'list_themes',
    read: 'read_roadmap',
    render: 'render_roadmap',
    share: 'share_roadmap',
    update: 'update_roadmap',
    validate: 'validate_roadmap',
};

const SOURCE = [
    'nowline v1',
    '',
    'roadmap names "Names" start:2025-01-06 scale:1w',
    '',
    'swimlane lane "Lane"',
    '  item foo "Foo Item" duration:1w',
].join('\n');

// Calls that need no files, each pinned to a date so a result is repeatable.
const SAME_RESULT_CALLS: Array<[alias: string, args: Record<string, unknown>]> = [
    ['validate', { source: SOURCE, now: '2025-01-08' }],
    ['render', { source: SOURCE, now: '2025-01-08', format: 'svg', preview: false }],
    ['export', { source: SOURCE, now: '2025-01-08', format: 'mermaid', delivery: 'inline' }],
    ['convert', { source: SOURCE, to: 'json' }],
    ['share', { source: SOURCE }],
    ['capabilities', {}],
    ['list-themes', {}],
    ['list-icons', {}],
    ['list-locales', {}],
    ['list-formats', {}],
    ['list-templates', {}],
    ['reference', { format: 'condensed' }],
    ['examples', {}],
    ['schema', {}],
];

describe.each(ERAS)('@nowline/mcp tool names (%s)', (era) => {
    let tmpDir: string;
    let connected: Connected;

    beforeAll(async () => {
        tmpDir = mkdtempSync(path.join(os.tmpdir(), 'nowline-mcp-names-'));
        connected = await connectEra(era, { server: { allowedRoot: tmpDir } });
    });

    afterAll(async () => {
        await connected.close();
        rmSync(tmpDir, { recursive: true, force: true });
    });

    it('lists the new names and the deprecated aliases, and nothing else', async () => {
        const { tools } = await connected.client.listTools();
        expect(tools.map((t) => t.name).sort()).toEqual(
            [...NEW_NAMES, ...Object.keys(ALIASES)].sort(),
        );
    });

    it('registers one alias per new name', () => {
        expect(Object.values(ALIASES).sort()).toEqual([...NEW_NAMES].sort());
    });

    it('gives an alias the same schemas and annotations, and a one-line pointer', async () => {
        const { tools } = await connected.client.listTools();
        const byName = new Map(tools.map((t) => [t.name, t]));
        for (const [alias, name] of Object.entries(ALIASES)) {
            const old = byName.get(alias)!;
            const current = byName.get(name)!;
            expect(old.description, alias).toBe(
                `Deprecated: use ${name}. Removed in the next minor release.`,
            );
            expect(old.inputSchema, alias).toEqual(current.inputSchema);
            expect(old.outputSchema, alias).toEqual(current.outputSchema);
            expect(old.annotations, alias).toEqual(current.annotations);
            expect(old._meta, alias).toEqual(current._meta);
            expect(current.description, name).not.toMatch(/^Deprecated/);
        }
    });

    it.each(SAME_RESULT_CALLS)('%s returns what its replacement returns', async (alias, args) => {
        const viaAlias = await connected.client.callTool({ name: alias, arguments: args });
        const viaName = await connected.client.callTool({
            name: ALIASES[alias],
            arguments: args,
        });
        expect(viaAlias.isError).toBeFalsy();
        expect(viaAlias).toEqual(viaName);
    });

    it('creates, reads, lists, updates and deletes a file through the aliases', async () => {
        const file = 'alias.nowline';
        const call = (name: string, args: Record<string, unknown>) =>
            connected.client.callTool({ name, arguments: args });
        expect((await call('create', { path: file, source: SOURCE })).isError).toBeFalsy();
        expect((await call('read', { path: file })).structuredContent).toMatchObject({
            source: SOURCE,
        });
        expect((await call('list', {})).structuredContent).toMatchObject({
            paths: [expect.stringContaining(file)],
        });
        expect((await call('update', { path: file, source: SOURCE })).isError).toBeFalsy();
        expect((await call('delete', { path: file })).isError).toBeFalsy();
        expect((await call('list', {})).structuredContent).toEqual({ paths: [] });
    });
});
