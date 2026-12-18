// In-process MCP server tests for @nowline/mcp.
//
// Tests use an InMemoryTransport pair so every tool, resource, and prompt
// is exercised via the real JSON-RPC protocol without spawning a subprocess.
// A separate suite uses direct @nowline/export calls to assert byte-identity
// (the export-determinism spec: same source + inputs → same bytes from the
// MCP render tool and the kernel).

import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { inflateRawSync, inflateSync } from 'node:zlib';
import type { Client } from '@modelcontextprotocol/client';
import { SKILLS_EXTENSION_ID, SkillsClient } from '@modelcontextprotocol/client/ext/skills';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import EXPECTED_TOOLS_JSON from '../scripts/expected-tools.json';
import { NOWLINE_MCP_ICONS } from '../src/branding.js';
import { EMBED_ENTRY_SEPARATOR } from '../src/resource-content.js';
import { createMcpServer, PREVIEW_UI_URI } from '../src/server.js';
import {
    parsePreviewFromArguments,
    parsePreviewFromContent,
    parseStripActionsFromMeta,
    toFromDate,
    toNonWorkingOverride,
    toNowOverride,
    toUntilDate,
} from '../src/ui/payload.js';
import { type Connected, connectEra, ERAS } from './support/connect.js';

// ---- Fixtures ---------------------------------------------------------------

// Minimal valid .nowline source (matches DSL grammar from examples/minimal.nowline).
const MINIMAL = [
    'nowline v1',
    '',
    'roadmap smoke-test "Smoke Test" start:2025-01-06 scale:1w',
    '',
    'swimlane test-lane "Test Lane"',
    '  item foo "Foo Item" duration:1w',
].join('\n');

// Source with invalid tokens — guaranteed to produce lexer errors.
const INVALID_SOURCE = 'nowline v1\n\n@@@@';

const NO_SWIMLANE = ['nowline v1', '', 'roadmap r "Title" start:2026-01-05'].join('\n');

const ITEM_NO_DURATION = [
    'nowline v1',
    '',
    'roadmap r "Title" start:2026-01-05',
    '',
    'swimlane eng "Engineering"',
    '  item build "Build"',
].join('\n');

// ---- Shared client/server setup ---------------------------------------------

for (const era of ERAS) {
    describe(`protocol ${era}`, () => {
        let tmpDir: string;
        let client: Client;
        let connected: Connected | undefined;

        beforeAll(async () => {
            tmpDir = mkdtempSync(path.join(os.tmpdir(), 'nowline-mcp-test-'));
            writeFileSync(path.join(tmpDir, 'smoke.nowline'), MINIMAL, 'utf-8');
            mkdirSync(path.join(tmpDir, 'sub'), { recursive: true });
            writeFileSync(path.join(tmpDir, 'sub', 'nested.nowline'), MINIMAL, 'utf-8');

            connected = await connectEra(era, { server: { allowedRoot: tmpDir } });
            client = connected.client;
        });

        afterAll(async () => {
            // Undefined when connectEra failed in beforeAll; don't mask that failure.
            await connected?.close();
            try {
                rmSync(tmpDir, { recursive: true, force: true });
            } catch {
                /* best-effort */
            }
        });

        // ---- Tool list + annotations ------------------------------------------------

        describe('@nowline/mcp — server branding', () => {
            it('initialize response includes serverInfo.icons', async () => {
                const serverInfo = client.getServerVersion();
                expect(serverInfo?.icons).toBeDefined();
                expect(serverInfo!.icons!.length).toBeGreaterThanOrEqual(1);
                const png = serverInfo!.icons!.find((i) => i.mimeType === 'image/png');
                expect(png?.src).toMatch(/^data:image\/png;base64,/);
                expect(png?.sizes).toContain('128x128');
                expect(NOWLINE_MCP_ICONS[0].src).toBe(png?.src);
            });
        });

        describe.runIf(era === '2026')('@nowline/mcp — server info on 2026-07-28', () => {
            it('server/discover and every response carry serverInfo in _meta, icons included', async () => {
                const key = 'io.modelcontextprotocol/serverInfo';
                const fromDiscover = client.getDiscoverResult()?._meta?.[key] as
                    | { name?: string; icons?: { src: string }[] }
                    | undefined;
                expect(fromDiscover?.name).toBe('nowline');
                expect(fromDiscover?.icons?.[0]?.src).toBe(NOWLINE_MCP_ICONS[0].src);

                const listed = await client.listTools();
                const fromResponse = listed._meta?.[key] as { icons?: unknown[] } | undefined;
                expect(fromResponse?.icons?.length).toBeGreaterThanOrEqual(1);
            });
        });

        describe('@nowline/mcp — tool list and annotations', () => {
            it('lists the expected set of tools', async () => {
                const { tools } = await client.listTools();
                const names = tools.map((t) => t.name).sort();
                expect(names).toEqual([...EXPECTED_TOOLS_JSON.tools].sort());
            });

            it('read-only tools carry readOnlyHint + idempotentHint + title + openWorldHint', async () => {
                const { tools } = await client.listTools();
                const readOnly = [
                    'validate_roadmap',
                    'read_roadmap',
                    'list_roadmaps',
                    'share_roadmap',
                    'convert_roadmap',
                    'get_capabilities',
                ];
                for (const name of readOnly) {
                    const tool = tools.find((t) => t.name === name);
                    expect(tool, `tool ${name} missing`).toBeDefined();
                    expect(tool!.annotations?.readOnlyHint, `${name} readOnlyHint`).toBe(true);
                    expect(tool!.annotations?.idempotentHint, `${name} idempotentHint`).toBe(true);
                    expect(typeof tool!.annotations?.title, `${name} title`).toBe('string');
                    expect(tool!.annotations!.title!.length, `${name} title`).toBeGreaterThan(0);
                    expect(tool!.annotations?.openWorldHint, `${name} openWorldHint`).toBe(false);
                }
            });

            it('list_* tools carry readOnlyHint + idempotentHint + title + openWorldHint', async () => {
                const { tools } = await client.listTools();
                const listTools = [
                    'list_themes',
                    'list_icons',
                    'list_locales',
                    'list_formats',
                    'list_templates',
                ];
                for (const name of listTools) {
                    const tool = tools.find((t) => t.name === name);
                    expect(tool, `tool ${name} missing`).toBeDefined();
                    expect(tool!.annotations?.readOnlyHint, `${name} readOnlyHint`).toBe(true);
                    expect(tool!.annotations?.idempotentHint, `${name} idempotentHint`).toBe(true);
                    expect(typeof tool!.annotations?.title, `${name} title`).toBe('string');
                    expect(tool!.annotations!.title!.length, `${name} title`).toBeGreaterThan(0);
                    expect(tool!.annotations?.openWorldHint, `${name} openWorldHint`).toBe(false);
                }
            });

            it('discovery tools carry title + openWorldHint', async () => {
                const { tools } = await client.listTools();
                for (const name of ['get_reference', 'get_examples', 'get_schema']) {
                    const tool = tools.find((t) => t.name === name);
                    expect(tool, `tool ${name} missing`).toBeDefined();
                    expect(typeof tool!.annotations?.title, `${name} title`).toBe('string');
                    expect(tool!.annotations!.title!.length, `${name} title`).toBeGreaterThan(0);
                    expect(tool!.annotations?.openWorldHint, `${name} openWorldHint`).toBe(false);
                }
            });

            it('create carries destructiveHint + idempotentHint + title + openWorldHint', async () => {
                const { tools } = await client.listTools();
                const create = tools.find((t) => t.name === 'create_roadmap');
                expect(create).toBeDefined();
                expect(create!.annotations?.destructiveHint).toBe(true);
                expect(create!.annotations?.idempotentHint).toBe(true);
                expect(create!.annotations?.title).toBe('Create Roadmap');
                expect(create!.annotations?.openWorldHint).toBe(false);
            });

            it('delete carries destructiveHint + title + openWorldHint', async () => {
                const { tools } = await client.listTools();
                const del = tools.find((t) => t.name === 'delete_roadmap');
                expect(del).toBeDefined();
                expect(del!.annotations?.destructiveHint).toBe(true);
                expect(del!.annotations?.title).toBe('Delete Roadmap');
                expect(del!.annotations?.openWorldHint).toBe(false);
            });

            it('update carries destructiveHint + idempotentHint + title + openWorldHint', async () => {
                const { tools } = await client.listTools();
                const update = tools.find((t) => t.name === 'update_roadmap');
                expect(update).toBeDefined();
                expect(update!.annotations?.destructiveHint).toBe(true);
                expect(update!.annotations?.idempotentHint).toBe(true);
                expect(update!.annotations?.title).toBe('Update Roadmap');
                expect(update!.annotations?.openWorldHint).toBe(false);
            });

            it('tools declare an outputSchema', async () => {
                const { tools } = await client.listTools();
                for (const tool of tools) {
                    expect(tool.outputSchema, `${tool.name} missing outputSchema`).toBeDefined();
                }
            });

            it('render declares MCP Apps _meta.ui.resourceUri and openai/outputTemplate alias', async () => {
                const { tools } = await client.listTools();
                const render = tools.find((t) => t.name === 'render_roadmap');
                expect(render).toBeDefined();
                const meta = render!._meta as Record<string, unknown>;
                const ui = meta.ui as { resourceUri?: string } | undefined;
                expect(ui?.resourceUri).toBe(PREVIEW_UI_URI);
                expect(meta['openai/outputTemplate']).toBe(PREVIEW_UI_URI);
            });

            it('resources declare a human-readable title', async () => {
                const { resources } = await client.listResources();
                for (const resource of resources) {
                    // The Skills extension lists each skill's SKILL.md itself, and
                    // names it by URI only.
                    if (resource.uri.startsWith('skill://')) continue;
                    expect(typeof resource.title, `${resource.uri} title`).toBe('string');
                    expect(resource.title!.length, `${resource.uri} title`).toBeGreaterThan(0);
                }
            });

            it('prompts declare a human-readable title', async () => {
                const { prompts } = await client.listPrompts();
                for (const prompt of prompts) {
                    expect(typeof prompt.title, `${prompt.name} title`).toBe('string');
                    expect(prompt.title!.length, `${prompt.name} title`).toBeGreaterThan(0);
                }
            });
        });

        // ---- structured path / fs errors --------------------------------------------

        describe('@nowline/mcp — structured path and fs errors', () => {
            function errorPayload(result: Awaited<ReturnType<Client['callTool']>>) {
                const textBlock = result.content.find((c) => c.type === 'text') as
                    | { type: 'text'; text: string }
                    | undefined;
                expect(textBlock).toBeDefined();
                return JSON.parse(textBlock!.text) as {
                    ok: boolean;
                    error: { code: string; message: string };
                };
            }

            it('read on a missing path returns isError with NL.MCP.NOT_FOUND', async () => {
                const result = await client.callTool({
                    name: 'read_roadmap',
                    arguments: { path: 'missing.nowline' },
                });
                expect(result.isError).toBe(true);
                const payload = errorPayload(result);
                expect(payload.ok).toBe(false);
                expect(payload.error.code).toBe('NL.MCP.NOT_FOUND');
            });

            it('read on a path outside the allowed root returns isError with NL.MCP.OUT_OF_ROOT', async () => {
                const result = await client.callTool({
                    name: 'read_roadmap',
                    arguments: { path: path.join('..', 'outside-root.nowline') },
                });
                expect(result.isError).toBe(true);
                const payload = errorPayload(result);
                expect(payload.error.code).toBe('NL.MCP.OUT_OF_ROOT');
            });

            it('delete on a missing path returns isError with NL.MCP.NOT_FOUND', async () => {
                const result = await client.callTool({
                    name: 'delete_roadmap',
                    arguments: { path: 'missing.nowline' },
                });
                expect(result.isError).toBe(true);
                const payload = errorPayload(result);
                expect(payload.error.code).toBe('NL.MCP.NOT_FOUND');
            });

            it('delete on a path outside the allowed root returns isError with NL.MCP.OUT_OF_ROOT', async () => {
                const result = await client.callTool({
                    name: 'delete_roadmap',
                    arguments: { path: path.join('..', 'outside-root.nowline') },
                });
                expect(result.isError).toBe(true);
                const payload = errorPayload(result);
                expect(payload.error.code).toBe('NL.MCP.OUT_OF_ROOT');
            });
        });

        // ---- validate ---------------------------------------------------------------

        describe('@nowline/mcp — validate', () => {
            it('returns ok=true + empty diagnostics for valid source', async () => {
                const result = await client.callTool({
                    name: 'validate_roadmap',
                    arguments: { source: MINIMAL },
                });
                expect(result.isError).toBeFalsy();
                const structured = result.structuredContent as {
                    ok: boolean;
                    diagnostics: unknown[];
                };
                expect(structured.ok).toBe(true);
                expect(structured.diagnostics).toEqual([]);
            });

            it('returns ok=false + diagnostics for invalid source', async () => {
                const result = await client.callTool({
                    name: 'validate_roadmap',
                    arguments: { source: INVALID_SOURCE },
                });
                const structured = result.structuredContent as {
                    ok: boolean;
                    diagnostics: unknown[];
                };
                expect(structured.ok).toBe(false);
                expect(structured.diagnostics.length).toBeGreaterThan(0);
            });

            it('returns NL.E0004 for swimlane-less source', async () => {
                const result = await client.callTool({
                    name: 'validate_roadmap',
                    arguments: { source: NO_SWIMLANE },
                });
                const structured = result.structuredContent as {
                    ok: boolean;
                    diagnostics: Array<{ code: string }>;
                };
                expect(structured.diagnostics.some((d) => d.code === 'NL.E0004')).toBe(true);
            });

            it('returns NL.E0600 for item without duration or size', async () => {
                const result = await client.callTool({
                    name: 'validate_roadmap',
                    arguments: { source: ITEM_NO_DURATION },
                });
                const structured = result.structuredContent as {
                    diagnostics: Array<{ code: string }>;
                };
                expect(structured.diagnostics.some((d) => d.code === 'NL.E0600')).toBe(true);
            });

            it('structuredContent matches text content', async () => {
                const result = await client.callTool({
                    name: 'validate_roadmap',
                    arguments: { source: MINIMAL },
                });
                const textBlock = result.content.find((c) => c.type === 'text') as
                    | { type: 'text'; text: string }
                    | undefined;
                expect(textBlock).toBeDefined();
                const fromText = JSON.parse(textBlock!.text) as {
                    ok: boolean;
                    diagnostics: unknown[];
                };
                const structured = result.structuredContent as typeof fromText;
                expect(structured.ok).toBe(fromText.ok);
                expect(structured.diagnostics).toEqual(fromText.diagnostics);
            });
        });

        // ---- render/export validation errors ----------------------------------------

        describe('@nowline/mcp — render/export structured errors', () => {
            it('render returns isError with structured diagnostics on invalid source', async () => {
                const result = await client.callTool({
                    name: 'render_roadmap',
                    arguments: { source: INVALID_SOURCE, format: 'svg', now: '2025-01-15' },
                });
                expect(result.isError).toBe(true);
                const textBlock = result.content.find((c) => c.type === 'text') as
                    | { type: 'text'; text: string }
                    | undefined;
                expect(textBlock).toBeDefined();
                const parsed = JSON.parse(textBlock!.text) as {
                    ok: boolean;
                    diagnostics: Array<{ code: string }>;
                };
                expect(parsed.ok).toBe(false);
                expect(parsed.diagnostics.length).toBeGreaterThan(0);
                expect(parsed.diagnostics[0].code).not.toBe('unknown');
            });

            it('export returns isError with structured diagnostics on invalid source', async () => {
                const result = await client.callTool({
                    name: 'export_roadmap',
                    arguments: { source: INVALID_SOURCE, format: 'html' },
                });
                expect(result.isError).toBe(true);
                const textBlock = result.content.find((c) => c.type === 'text') as
                    | { type: 'text'; text: string }
                    | undefined;
                expect(textBlock).toBeDefined();
                const parsed = JSON.parse(textBlock!.text) as {
                    ok: boolean;
                    diagnostics: unknown[];
                };
                expect(parsed.ok).toBe(false);
                expect(parsed.diagnostics.length).toBeGreaterThan(0);
            });

            function errorPayload(result: Awaited<ReturnType<Client['callTool']>>) {
                const textBlock = result.content.find((c) => c.type === 'text') as
                    | { type: 'text'; text: string }
                    | undefined;
                expect(textBlock).toBeDefined();
                return JSON.parse(textBlock!.text) as {
                    ok: boolean;
                    error: { code: string; message: string };
                };
            }

            it('render with an out-of-root output returns OUT_OF_ROOT naming the output path', async () => {
                const outside = path.join('..', 'escape.svg');
                const result = await client.callTool({
                    name: 'render_roadmap',
                    arguments: {
                        source: MINIMAL,
                        format: 'svg',
                        now: '2025-01-15',
                        output: outside,
                    },
                });
                expect(result.isError).toBe(true);
                const payload = errorPayload(result);
                expect(payload.error.code).toBe('NL.MCP.OUT_OF_ROOT');
                // The guard must reference the offending output path, not the input.
                expect(payload.error.message).toContain('escape.svg');
            });

            it('export with an out-of-root output returns OUT_OF_ROOT naming the output path', async () => {
                const outside = path.join('..', 'escape.pdf');
                const result = await client.callTool({
                    name: 'export_roadmap',
                    arguments: { source: MINIMAL, format: 'pdf', output: outside },
                });
                expect(result.isError).toBe(true);
                const payload = errorPayload(result);
                expect(payload.error.code).toBe('NL.MCP.OUT_OF_ROOT');
                expect(payload.error.message).toContain('escape.pdf');
            });
        });

        // ---- wave-rule include diagnostics (specs/waves.md §6.1) --------------------

        describe('@nowline/mcp — wave-rule include diagnostics', () => {
            // The include is on line 3; the parent declares waves w1 and w2.
            const parent = (child: string) =>
                [
                    'nowline v1',
                    '',
                    `include "./${child}"`,
                    '',
                    'roadmap r "R" start:2026-01-05',
                    'wave w1',
                    'wave w2',
                    'swimlane a "A"',
                    '  item x duration:1w wave:w1',
                ].join('\n');

            beforeAll(() => {
                const dir = path.join(tmpDir, 'waves');
                mkdirSync(dir, { recursive: true });
                writeFileSync(path.join(dir, 'parent.nowline'), parent('child.nowline'), 'utf-8');
                writeFileSync(
                    path.join(dir, 'child.nowline'),
                    'swimlane c "C"\n  item y duration:1w\n',
                    'utf-8',
                );
                writeFileSync(
                    path.join(dir, 'missing-parent.nowline'),
                    parent('missing.nowline'),
                    'utf-8',
                );
                // Mismatched waves vs child.nowline (NL.E0202) plus a missing include.
                writeFileSync(
                    path.join(dir, 'combo-parent.nowline'),
                    parent('child.nowline').replace(
                        'include "./child.nowline"',
                        'include "./child.nowline"\ninclude "./missing.nowline"',
                    ),
                    'utf-8',
                );
                writeFileSync(
                    path.join(dir, 'warn-parent.nowline'),
                    'include "./warn-child.nowline"\nroadmap r "R"\nswimlane a "A"\n  item x duration:1w\n',
                    'utf-8',
                );
                // Include rule 13: the unterminated string is a lexer error on line 4.
                writeFileSync(
                    path.join(dir, 'broken-parent.nowline'),
                    'include "./broken-child.nowline"\nroadmap r "R"\nswimlane a "A"\n  item x duration:1w\n',
                    'utf-8',
                );
                writeFileSync(
                    path.join(dir, 'broken-child.nowline'),
                    'roadmap c "C"\nswimlane c "C"\n  item y duration:1w\nswimlane "unterminated\n',
                    'utf-8',
                );
                writeFileSync(
                    path.join(dir, 'warn-child.nowline'),
                    'swimlane c "C"\n  item y duration:1w wave:w1\n',
                    'utf-8',
                );
            });

            type Diag = { file: string; line: number; severity: string; code: string };
            const parentPath = () => path.join(tmpDir, 'waves', 'parent.nowline');
            function diagnosticsOf(result: Awaited<ReturnType<Client['callTool']>>) {
                const textBlock = result.content.find((c) => c.type === 'text') as
                    | { type: 'text'; text: string }
                    | undefined;
                expect(textBlock).toBeDefined();
                return JSON.parse(textBlock!.text) as { ok: boolean; diagnostics: Diag[] };
            }
            const brief = (d: Diag) => [d.code, d.severity, d.file, d.line];

            it('validate reports NL.E0202 with file and line, and ok=false', async () => {
                const result = await client.callTool({
                    name: 'validate_roadmap',
                    arguments: { path: 'waves/parent.nowline' },
                });
                const structured = result.structuredContent as { ok: boolean; diagnostics: Diag[] };
                expect(structured.ok).toBe(false);
                expect(structured.diagnostics.map(brief)).toEqual([
                    ['NL.E0202', 'error', parentPath(), 3],
                ]);
            });

            it('validate reports wave-rule warnings in a child and stays ok', async () => {
                const result = await client.callTool({
                    name: 'validate_roadmap',
                    arguments: { path: 'waves/warn-parent.nowline' },
                });
                const structured = result.structuredContent as { ok: boolean; diagnostics: Diag[] };
                expect(structured.ok).toBe(true);
                expect(structured.diagnostics.map(brief)).toEqual([
                    ['NL.W0702', 'warning', path.join(tmpDir, 'waves', 'warn-child.nowline'), 2],
                ]);
            });

            it("validate reports an included file's syntax error in that file", async () => {
                const result = await client.callTool({
                    name: 'validate_roadmap',
                    arguments: { path: 'waves/broken-parent.nowline' },
                });
                const structured = result.structuredContent as { ok: boolean; diagnostics: Diag[] };
                expect(structured.ok).toBe(false);
                expect(structured.diagnostics.map(brief)).toEqual([
                    [
                        'lexing-error',
                        'error',
                        path.join(tmpDir, 'waves', 'broken-child.nowline'),
                        4,
                    ],
                ]);
                expect((structured.diagnostics[0] as Diag & { column: number }).column).toBe(10);
            });

            const missingParentPath = () => path.join(tmpDir, 'waves', 'missing-parent.nowline');
            const comboParentPath = () => path.join(tmpDir, 'waves', 'combo-parent.nowline');

            it('validate reports a missing include as NL.E0203 on its include line', async () => {
                const result = await client.callTool({
                    name: 'validate_roadmap',
                    arguments: { path: 'waves/missing-parent.nowline' },
                });
                const structured = result.structuredContent as { ok: boolean; diagnostics: Diag[] };
                expect(structured.ok).toBe(false);
                expect(structured.diagnostics.map(brief)).toEqual([
                    ['NL.E0203', 'error', missingParentPath(), 3],
                ]);
            });

            it('render returns structured diagnostics for NL.E0202', async () => {
                const result = await client.callTool({
                    name: 'render_roadmap',
                    arguments: { path: 'waves/parent.nowline', format: 'svg', now: '2026-01-15' },
                });
                expect(result.isError).toBe(true);
                const parsed = diagnosticsOf(result);
                expect(parsed.ok).toBe(false);
                expect(parsed.diagnostics.map(brief)).toEqual([
                    ['NL.E0202', 'error', parentPath(), 3],
                ]);
            });

            it('render in preview mode (no kernel run) still returns NL.E0202', async () => {
                const result = await client.callTool({
                    name: 'render_roadmap',
                    arguments: { path: 'waves/parent.nowline', now: '2026-01-15', preview: true },
                });
                expect(result.isError).toBe(true);
                expect(diagnosticsOf(result).diagnostics.map(brief)).toEqual([
                    ['NL.E0202', 'error', parentPath(), 3],
                ]);
            });

            it('export returns structured diagnostics for NL.E0202', async () => {
                const result = await client.callTool({
                    name: 'export_roadmap',
                    arguments: { path: 'waves/parent.nowline', format: 'html' },
                });
                expect(result.isError).toBe(true);
                expect(diagnosticsOf(result).diagnostics.map(brief)).toEqual([
                    ['NL.E0202', 'error', parentPath(), 3],
                ]);
            });

            it('render returns structured diagnostics for a missing include', async () => {
                const result = await client.callTool({
                    name: 'render_roadmap',
                    arguments: {
                        path: 'waves/missing-parent.nowline',
                        format: 'svg',
                        now: '2026-01-15',
                    },
                });
                expect(result.isError).toBe(true);
                expect(diagnosticsOf(result).diagnostics.map(brief)).toEqual([
                    ['NL.E0203', 'error', missingParentPath(), 3],
                ]);
            });

            // Every include error is coded, so a missing include no longer hides the
            // wave-rule diagnostics reported alongside it (specs/waves.md §6.1).
            it('render reports a missing include with the wave-rule errors', async () => {
                const result = await client.callTool({
                    name: 'render_roadmap',
                    arguments: {
                        path: 'waves/combo-parent.nowline',
                        format: 'svg',
                        now: '2026-01-15',
                    },
                });
                expect(result.isError).toBe(true);
                expect(diagnosticsOf(result).diagnostics.map(brief)).toEqual([
                    ['NL.E0203', 'error', comboParentPath(), 4],
                    ['NL.E0202', 'error', comboParentPath(), 3],
                ]);
            });

            it('render in preview mode reports a missing include with the wave-rule errors', async () => {
                const preview = await client.callTool({
                    name: 'render_roadmap',
                    arguments: {
                        path: 'waves/combo-parent.nowline',
                        now: '2026-01-15',
                        preview: true,
                    },
                });
                expect(preview.isError).toBe(true);
                expect(diagnosticsOf(preview).diagnostics.map(brief)).toEqual([
                    ['NL.E0203', 'error', comboParentPath(), 4],
                    ['NL.E0202', 'error', comboParentPath(), 3],
                ]);
            });

            it('validate reports a missing include with the wave-rule errors', async () => {
                const result = await client.callTool({
                    name: 'validate_roadmap',
                    arguments: { path: 'waves/combo-parent.nowline' },
                });
                const structured = result.structuredContent as { ok: boolean; diagnostics: Diag[] };
                expect(structured.ok).toBe(false);
                expect(structured.diagnostics.map(brief)).toEqual([
                    ['NL.E0203', 'error', comboParentPath(), 4],
                    ['NL.E0202', 'error', comboParentPath(), 3],
                ]);
            });
        });

        // ---- discovery tools --------------------------------------------------------

        describe('@nowline/mcp — discovery tools', () => {
            it('reference returns non-empty text for condensed and full', async () => {
                for (const format of ['condensed', 'full'] as const) {
                    const result = await client.callTool({
                        name: 'get_reference',
                        arguments: { format },
                    });
                    expect(result.isError).toBeFalsy();
                    const structured = result.structuredContent as { format: string; text: string };
                    expect(structured.format).toBe(format);
                    expect(structured.text.length).toBeGreaterThan(50);
                }
            });

            it('examples returns catalog without name and specific source by name', async () => {
                const catalog = await client.callTool({ name: 'get_examples', arguments: {} });
                expect(catalog.isError).toBeFalsy();
                const cat = catalog.structuredContent as { names: string[]; source: string };
                expect(cat.names.length).toBeGreaterThan(0);
                expect(cat.source).toContain('nowline v1');

                const named = await client.callTool({
                    name: 'get_examples',
                    arguments: { name: 'minimal' },
                });
                expect(named.isError).toBeFalsy();
                const one = named.structuredContent as { name: string; source: string };
                expect(one.name).toBe('minimal');
                expect(one.source).toContain('nowline v1');
            });

            it('schema returns expected key slices', async () => {
                const result = await client.callTool({ name: 'get_schema', arguments: {} });
                expect(result.isError).toBeFalsy();
                const structured = result.structuredContent as {
                    directiveKeys: string[];
                    entityTypes: string[];
                    itemPropertyKeys: string[];
                    breakPropertyKeys: string[];
                    configKeywords: string[];
                    calendarDeclarationKeys: string[];
                };
                expect(structured.directiveKeys).toContain('start');
                expect(structured.entityTypes).toContain('swimlane');
                expect(structured.itemPropertyKeys).toContain('duration');
                expect(structured.entityTypes).toContain('wave');
                expect(structured.itemPropertyKeys).toContain('wave');
                // Breaks (specs/break.md): the entity type and its three keys.
                expect(structured.entityTypes).toContain('break');
                expect(structured.breakPropertyKeys).toEqual(['after', 'before', 'duration']);
                // `description` is a directive, not a property key (NL.W0700 warns on the property form).
                expect(structured.itemPropertyKeys).not.toContain('description');
                // Working calendar (m2p phase 5b): the declaration keywords and their keys.
                expect(structured.configKeywords).toContain('non-working');
                expect(structured.configKeywords).toContain('working');
                expect(structured.calendarDeclarationKeys).toEqual([
                    'date',
                    'start',
                    'end',
                    'every',
                ]);
            });

            it('reference with no format teaches the working calendar declarations', async () => {
                const result = await client.callTool({ name: 'get_reference', arguments: {} });
                expect(result.isError).toBeFalsy();
                const structured = result.structuredContent as { format: string; text: string };
                expect(structured.text).toContain('non-working');
                expect(structured.text).toContain('## Working calendar');
            });

            it('reference with no format teaches the break line', async () => {
                const result = await client.callTool({ name: 'get_reference', arguments: {} });
                expect(result.isError).toBeFalsy();
                const structured = result.structuredContent as { text: string };
                expect(structured.text).toContain('## Breaks');
                expect(structured.text).toContain('  break after:2w before:launch');
            });
        });

        // ---- render review + insights -----------------------------------------------

        describe('@nowline/mcp — render review and insights', () => {
            it('render with review:true adds a review nudge on valid source', async () => {
                const result = await client.callTool({
                    name: 'render_roadmap',
                    arguments: { source: MINIMAL, format: 'svg', now: '2025-01-15', review: true },
                });
                expect(result.isError).toBeFalsy();
                const textBlock = result.content.find(
                    (c) =>
                        c.type === 'text' && 'text' in c && c.text.includes('Review this raster'),
                );
                expect(textBlock).toBeDefined();
            });

            it('render with review:true caps the review raster at 1024 px wide', async () => {
                // ~38 weeks at 40 px/week is ~1520 px of timeline: wider than the cap.
                const wide = [
                    'nowline v1',
                    '',
                    'roadmap r "R" start:2026-01-05 scale:1w',
                    '',
                    'swimlane eng "Engineering"',
                    '  item a "A" duration:12w',
                    '  item b "B" duration:12w',
                    '  item c "C" duration:14w',
                ].join('\n');
                const result = await client.callTool({
                    name: 'render_roadmap',
                    arguments: { source: wide, format: 'svg', now: '2026-01-15', review: true },
                });
                expect(result.isError).toBeFalsy();
                const image = result.content.find((c) => c.type === 'image') as
                    | { type: 'image'; data: string }
                    | undefined;
                expect(image).toBeDefined();
                // PNG IHDR: the pixel width is the big-endian uint32 at byte 16.
                const png = Buffer.from(image?.data ?? '', 'base64');
                expect(png.readUInt32BE(16)).toBeLessThanOrEqual(1024);
            });

            it('render format:png defaults to 2x and honours an explicit scale (kernel default is 1)', async () => {
                const widthFor = async (scale?: number): Promise<number> => {
                    const result = await client.callTool({
                        name: 'render_roadmap',
                        arguments: {
                            source: MINIMAL,
                            format: 'png',
                            now: '2026-01-15',
                            ...(scale === undefined ? {} : { scale }),
                        },
                    });
                    expect(result.isError).toBeFalsy();
                    const image = result.content.find((c) => c.type === 'image') as
                        | { type: 'image'; data: string }
                        | undefined;
                    expect(image).toBeDefined();
                    return Buffer.from(image?.data ?? '', 'base64').readUInt32BE(16);
                };
                const unset = await widthFor();
                const one = await widthFor(1);
                expect(unset).toBe(one * 2);
                expect(await widthFor(2)).toBe(unset);
            });

            it('validate on valid source can return insights and hint for spill-prone source', async () => {
                const longTitle = [
                    'nowline v1',
                    '',
                    'roadmap r "R" start:2026-01-05 scale:1w',
                    '',
                    'swimlane eng "Engineering"',
                    '  item x "This title is far too long to fit inside a one-week bar" duration:1w',
                ].join('\n');
                const result = await client.callTool({
                    name: 'validate_roadmap',
                    arguments: { source: longTitle },
                });
                expect(result.isError).toBeFalsy();
                const structured = result.structuredContent as {
                    ok: boolean;
                    insights?: Array<{ code: string }>;
                };
                expect(structured.ok).toBe(true);
                expect(structured.insights?.some((i) => i.code === 'NL.I1000')).toBe(true);
                const hintBlock = result.content.find(
                    (c) => c.type === 'text' && 'text' in c && c.text.includes('review:true'),
                );
                expect(hintBlock).toBeDefined();
            });
        });

        // ---- create / update validation gating -------------------------------------

        describe('@nowline/mcp — create/update validation gating', () => {
            it('create rejects invalid source with isError=true', async () => {
                const result = await client.callTool({
                    name: 'create_roadmap',
                    arguments: { path: 'bad.nowline', source: INVALID_SOURCE },
                });
                expect(result.isError).toBe(true);
            });

            it('create writes a valid file', async () => {
                const result = await client.callTool({
                    name: 'create_roadmap',
                    arguments: { path: 'created.nowline', source: MINIMAL },
                });
                expect(result.isError).toBeFalsy();
                const structured = result.structuredContent as { ok: boolean; path: string };
                expect(structured.ok).toBe(true);
                expect(structured.path).toContain('created.nowline');
            });

            it('update rejects invalid source with isError=true', async () => {
                const result = await client.callTool({
                    name: 'update_roadmap',
                    arguments: { path: 'smoke.nowline', source: INVALID_SOURCE },
                });
                expect(result.isError).toBe(true);
            });

            it('update accepts valid source', async () => {
                const result = await client.callTool({
                    name: 'update_roadmap',
                    arguments: { path: 'smoke.nowline', source: MINIMAL },
                });
                expect(result.isError).toBeFalsy();
                const structured = result.structuredContent as { ok: boolean; path: string };
                expect(structured.ok).toBe(true);
            });
        });

        // ---- convert round-trip -----------------------------------------------------

        describe('@nowline/mcp — convert round-trip', () => {
            it('convert to:json returns a JSON string with AST structure', async () => {
                const result = await client.callTool({
                    name: 'convert_roadmap',
                    arguments: { source: MINIMAL, to: 'json' },
                });
                expect(result.isError).toBeFalsy();
                const structured = result.structuredContent as { to: string; result: string };
                expect(structured.to).toBe('json');
                const parsed = JSON.parse(structured.result) as Record<string, unknown>;
                expect(typeof parsed).toBe('object');
            });

            it('convert to:json then to:nowline round-trips without error', async () => {
                const toJson = await client.callTool({
                    name: 'convert_roadmap',
                    arguments: { source: MINIMAL, to: 'json' },
                });
                const jsonResult = (toJson.structuredContent as { to: string; result: string })
                    .result;

                const toNowline = await client.callTool({
                    name: 'convert_roadmap',
                    arguments: { source: jsonResult, to: 'nowline' },
                });
                expect(toNowline.isError).toBeFalsy();
                const structured = toNowline.structuredContent as { to: string; result: string };
                expect(structured.to).toBe('nowline');
                expect(structured.result).toContain('nowline v1');
                expect(structured.result).toContain('roadmap');
            });
        });

        // ---- get_capabilities + list_* --------------------------------------------------

        describe('@nowline/mcp — capabilities', () => {
            it('returns all five capability slices', async () => {
                const result = await client.callTool({ name: 'get_capabilities', arguments: {} });
                expect(result.isError).toBeFalsy();
                const structured = result.structuredContent as {
                    themes: string[];
                    icons: string[];
                    locales: string[];
                    formats: string[];
                    templates: string[];
                };
                expect(Array.isArray(structured.themes)).toBe(true);
                expect(Array.isArray(structured.icons)).toBe(true);
                expect(Array.isArray(structured.locales)).toBe(true);
                expect(Array.isArray(structured.formats)).toBe(true);
                expect(Array.isArray(structured.templates)).toBe(true);
            });

            it('themes includes light, dark, grayscale', async () => {
                const result = await client.callTool({ name: 'get_capabilities', arguments: {} });
                const structured = result.structuredContent as { themes: string[] };
                expect(structured.themes).toContain('light');
                expect(structured.themes).toContain('dark');
                expect(structured.themes).toContain('grayscale');
            });

            it('lists the page sizes of pdf and pptx and the pptx named margins', async () => {
                const result = await client.callTool({ name: 'get_capabilities', arguments: {} });
                const structured = result.structuredContent as {
                    pageSizes: { pdf: string[]; pptx: string[] };
                    margins: { pdf: string[]; pptx: string[] };
                };
                expect(structured.pageSizes.pdf).toContain('letter');
                expect(structured.pageSizes.pdf).toContain('content');
                for (const size of ['widescreen', '16:9', 'standard', '4:3', '16:10', 'google']) {
                    expect(structured.pageSizes.pptx).toContain(size);
                }
                expect(structured.pageSizes.pptx).not.toContain('letter');
                for (const name of ['blank', 'title-and-content', 'title-only']) {
                    expect(structured.margins.pptx).toContain(name);
                    expect(structured.margins.pdf).not.toContain(name);
                }
            });

            it('lists the text-size floor defaults and range', async () => {
                const result = await client.callTool({ name: 'get_capabilities', arguments: {} });
                const structured = result.structuredContent as { minTextSize: unknown };
                expect(structured.minTextSize).toEqual({
                    pdf: { default: 6 },
                    pptx: { default: 8 },
                    range: [1, 24],
                });
            });

            it('lists the pdf page counts', async () => {
                const result = await client.callTool({ name: 'get_capabilities', arguments: {} });
                const structured = result.structuredContent as { pages: { pdf: unknown[] } };
                expect(structured.pages).toEqual({ pdf: [1, 'auto'] });
            });

            it('formats includes all nine export formats', async () => {
                const result = await client.callTool({ name: 'get_capabilities', arguments: {} });
                const structured = result.structuredContent as { formats: string[] };
                for (const fmt of [
                    'svg',
                    'png',
                    'pdf',
                    'html',
                    'mermaid',
                    'xlsx',
                    'pptx',
                    'msproj',
                    'json',
                ]) {
                    expect(structured.formats, `format ${fmt}`).toContain(fmt);
                }
            });

            it('list_themes matches get_capabilities themes', async () => {
                const [capResult, listResult] = await Promise.all([
                    client.callTool({ name: 'get_capabilities', arguments: {} }),
                    client.callTool({ name: 'list_themes', arguments: {} }),
                ]);
                const caps = capResult.structuredContent as { themes: string[] };
                const list = listResult.structuredContent as { items: string[] };
                expect(list.items).toEqual(caps.themes);
            });

            it('list-icons matches capabilities.icons', async () => {
                const [capResult, listResult] = await Promise.all([
                    client.callTool({ name: 'get_capabilities', arguments: {} }),
                    client.callTool({ name: 'list_icons', arguments: {} }),
                ]);
                const caps = capResult.structuredContent as { icons: string[] };
                const list = listResult.structuredContent as { items: string[] };
                expect(list.items).toEqual(caps.icons);
            });

            it('list-locales matches capabilities.locales', async () => {
                const [capResult, listResult] = await Promise.all([
                    client.callTool({ name: 'get_capabilities', arguments: {} }),
                    client.callTool({ name: 'list_locales', arguments: {} }),
                ]);
                const caps = capResult.structuredContent as { locales: string[] };
                const list = listResult.structuredContent as { items: string[] };
                expect(list.items).toEqual(caps.locales);
            });

            it('list-formats matches capabilities.formats', async () => {
                const [capResult, listResult] = await Promise.all([
                    client.callTool({ name: 'get_capabilities', arguments: {} }),
                    client.callTool({ name: 'list_formats', arguments: {} }),
                ]);
                const caps = capResult.structuredContent as { formats: string[] };
                const list = listResult.structuredContent as { items: string[] };
                expect(list.items).toEqual(caps.formats);
            });

            it('list-templates matches capabilities.templates', async () => {
                const [capResult, listResult] = await Promise.all([
                    client.callTool({ name: 'get_capabilities', arguments: {} }),
                    client.callTool({ name: 'list_templates', arguments: {} }),
                ]);
                const caps = capResult.structuredContent as { templates: string[] };
                const list = listResult.structuredContent as { items: string[] };
                expect(list.items).toEqual(caps.templates);
            });
        });

        // ---- prompts list/get -------------------------------------------------------

        describe('@nowline/mcp — prompts', () => {
            it('lists three prompts', async () => {
                const { prompts } = await client.listPrompts();
                const names = prompts.map((p) => p.name).sort();
                expect(names).toEqual(['convert-to-nowline', 'create-roadmap', 'fix-diagnostics']);
            });

            it('create-roadmap prompt returns messages with resource + text', async () => {
                const result = await client.getPrompt({
                    name: 'create-roadmap',
                    arguments: { description: 'Q3 platform migration roadmap' },
                });
                expect(result.messages.length).toBeGreaterThanOrEqual(2);
                const resourceMsg = result.messages.find((m) => m.content.type === 'resource');
                expect(resourceMsg).toBeDefined();
            });

            // Regression: the prompts embedded `nowline://` resources with `text: ''`, so
            // a client got "Using the Nowline DSL reference and examples above..." with
            // nothing above it. Clients do not resolve the URI; the text must be in the message.
            describe('embedded resources carry their text', () => {
                const cases: Array<{
                    name: string;
                    arguments: Record<string, string>;
                    uris: string[];
                }> = [
                    {
                        name: 'create-roadmap',
                        arguments: { description: 'Q3 platform migration roadmap' },
                        uris: ['nowline://reference', 'nowline://examples'],
                    },
                    {
                        name: 'fix-diagnostics',
                        arguments: { source: MINIMAL },
                        uris: ['nowline://reference'],
                    },
                    {
                        name: 'convert-to-nowline',
                        arguments: { source: 'gantt\nsection A\n  Task1: 2024-01-01, 7d' },
                        uris: ['nowline://conversions', 'nowline://reference'],
                    },
                ];

                for (const c of cases) {
                    it(`${c.name} embeds ${c.uris.join(' + ')} with the text resources/read returns`, async () => {
                        const result = await client.getPrompt({
                            name: c.name,
                            arguments: c.arguments,
                        });
                        const embedded = result.messages.flatMap((m) =>
                            m.content.type === 'resource' ? [m.content.resource] : [],
                        );
                        expect(embedded.map((r) => r.uri)).toEqual(c.uris);
                        for (const resource of embedded) {
                            const text = 'text' in resource ? resource.text : '';
                            expect(text.length).toBeGreaterThan(100);
                            const read = await client.readResource({ uri: resource.uri });
                            const expected = read.contents
                                .map((entry) => ('text' in entry ? entry.text : ''))
                                .join(EMBED_ENTRY_SEPARATOR);
                            expect(text).toBe(expected);
                        }
                    });
                }
            });

            it('fix-diagnostics prompt includes source in user message text', async () => {
                const result = await client.getPrompt({
                    name: 'fix-diagnostics',
                    arguments: { source: MINIMAL },
                });
                const textMsgs = result.messages.filter((m) => m.content.type === 'text');
                const combined = textMsgs
                    .map((m) => (m.content as { type: 'text'; text: string }).text)
                    .join('');
                expect(combined).toContain(MINIMAL);
            });

            it('convert-to-nowline prompt with from arg includes format hint', async () => {
                const result = await client.getPrompt({
                    name: 'convert-to-nowline',
                    arguments: {
                        source: 'gantt\nsection A\n  Task1: 2024-01-01, 7d',
                        from: 'mermaid-gantt',
                    },
                });
                const textMsgs = result.messages.filter((m) => m.content.type === 'text');
                const combined = textMsgs
                    .map((m) => (m.content as { type: 'text'; text: string }).text)
                    .join('');
                expect(combined).toContain('mermaid-gantt');
            });
        });

        // ---- resources --------------------------------------------------------------

        describe('@nowline/mcp — resources', () => {
            it('lists reference, examples, conversions, and preview UI resources', async () => {
                const { resources } = await client.listResources();
                const uris = resources.map((r) => r.uri);
                expect(uris).toContain('nowline://reference');
                expect(uris).toContain('nowline://examples');
                expect(uris).toContain('nowline://conversions');
                expect(uris).toContain(PREVIEW_UI_URI);
                const preview = resources.find((r) => r.uri === PREVIEW_UI_URI);
                expect(preview?.mimeType).toBe('text/html;profile=mcp-app');
            });

            it('nowline://reference returns non-empty text content', async () => {
                const result = await client.readResource({ uri: 'nowline://reference' });
                expect(result.contents.length).toBeGreaterThan(0);
                const text = result.contents.find((c) => 'text' in c);
                expect(text).toBeDefined();
                expect((text as { text: string }).text.length).toBeGreaterThan(100);
            });

            it('nowline://conversions returns non-empty text content', async () => {
                const result = await client.readResource({ uri: 'nowline://conversions' });
                expect(result.contents.length).toBeGreaterThan(0);
                const text = result.contents.find((c) => 'text' in c);
                expect(text).toBeDefined();
                expect((text as { text: string }).text.length).toBeGreaterThan(50);
            });

            it('nowline://examples returns at least one entry', async () => {
                const result = await client.readResource({ uri: 'nowline://examples' });
                expect(result.contents.length).toBeGreaterThan(0);
            });

            it('preview UI resource returns static HTML with the bundled script', async () => {
                const result = await client.readResource({ uri: PREVIEW_UI_URI });
                expect(result.contents.length).toBeGreaterThan(0);
                const html = result.contents.find((c) => 'text' in c) as
                    | { text: string }
                    | undefined;
                expect(html?.text).toContain('<!doctype html>');
                expect(html?.text).toContain('id="nl-preview-root"');
                expect(html?.text).toContain('<script>');
            });
        });

        // ---- skills over MCP --------------------------------------------------------

        describe('@nowline/mcp — skills extension', () => {
            const skills = () => new SkillsClient(client);

            it('declares io.modelcontextprotocol/skills where the era puts capabilities', () => {
                // 2026-07-28 declares it in server/discover; 2025 in the initialize result.
                const capabilities =
                    era === '2026'
                        ? client.getDiscoverResult()?.capabilities
                        : client.getServerCapabilities();
                expect(capabilities?.extensions?.[SKILLS_EXTENSION_ID]).toBeDefined();
                expect(skills().supported).toBe(true);
            });

            it('skills/list serves the roadmap skill with a public, one-day cache hint', async () => {
                const listing = await skills().list();
                expect(listing.invalid).toEqual([]);
                expect(listing.skills.map((s) => s.uri)).toEqual(['skill://roadmap/SKILL.md']);
                expect(listing.skills[0].frontmatter.name).toBe('roadmap');
                if (era === '2026') {
                    expect(listing.cacheScope).toBe('public');
                    expect(listing.ttlMs).toBe(86_400_000);
                }
            });

            it('skills/get returns the same entry as skills/list', async () => {
                const [listed] = (await skills().list()).skills;
                const { skill, ttlMs, cacheScope } = await skills().get(listed.uri);
                expect(skill).toEqual(listed);
                if (era === '2026') {
                    expect(cacheScope).toBe('public');
                    expect(ttlMs).toBe(86_400_000);
                }
            });

            it('reads every file of the skill, size and digest verified, byte for byte', async () => {
                const [skill] = (await skills().list()).skills;
                const expected = pluginSkillFiles();
                expect(Object.keys(expected).length).toBeGreaterThanOrEqual(2);
                for (const [rel, bytes] of Object.entries(expected)) {
                    const file = await skills().read(skill, rel);
                    expect(file.verified, rel).toBe(true);
                    expect(Buffer.from(file.bytes).equals(bytes), rel).toBe(true);
                }
            });

            it('resources/read serves each skill file by its skill:// URI', async () => {
                for (const [rel, bytes] of Object.entries(pluginSkillFiles())) {
                    const result = await client.readResource({ uri: `skill://roadmap/${rel}` });
                    const content = result.contents[0] as { text?: string } | undefined;
                    expect(content?.text, rel).toBe(bytes.toString('utf-8'));
                }
            });
        });

        // ---- structuredContent shapes -----------------------------------------------

        describe('@nowline/mcp — structuredContent shapes', () => {
            it('validate structuredContent has ok (boolean) + diagnostics (array)', async () => {
                const result = await client.callTool({
                    name: 'validate_roadmap',
                    arguments: { source: MINIMAL },
                });
                const sc = result.structuredContent as Record<string, unknown>;
                expect(typeof sc.ok).toBe('boolean');
                expect(Array.isArray(sc.diagnostics)).toBe(true);
            });

            it('read structuredContent has path (string) + source (string)', async () => {
                const result = await client.callTool({
                    name: 'read_roadmap',
                    arguments: { path: 'smoke.nowline' },
                });
                const sc = result.structuredContent as Record<string, unknown>;
                expect(typeof sc.path).toBe('string');
                expect(typeof sc.source).toBe('string');
            });

            it('list structuredContent has paths (array)', async () => {
                const result = await client.callTool({ name: 'list_roadmaps', arguments: {} });
                const sc = result.structuredContent as Record<string, unknown>;
                expect(Array.isArray(sc.paths)).toBe(true);
            });

            it('render (svg) structuredContent has format field', async () => {
                const result = await client.callTool({
                    name: 'render_roadmap',
                    arguments: { source: MINIMAL, format: 'svg', now: '2025-01-15' },
                });
                expect(result.isError).toBeFalsy();
                const sc = result.structuredContent as Record<string, unknown>;
                expect(sc.format).toBe('svg');
            });

            it('share returns shareUrl pointing to free.nowline.io/open', async () => {
                const result = await client.callTool({
                    name: 'share_roadmap',
                    arguments: { source: MINIMAL },
                });
                expect(result.isError).toBeFalsy();
                const sc = result.structuredContent as { shareUrl?: string };
                expect(typeof sc.shareUrl).toBe('string');
                expect(sc.shareUrl).toContain('free.nowline.io/open');
            });

            it('share returns a markdown link to the titled roadmap as its text', async () => {
                const result = await client.callTool({
                    name: 'share_roadmap',
                    arguments: { source: MINIMAL },
                });
                expect(result.isError).toBeFalsy();
                const sc = result.structuredContent as { shareUrl: string; markdown: string };
                const expected = `[Open "Smoke Test" in Nowline](${sc.shareUrl})`;
                expect(result.content).toEqual([{ type: 'text', text: expected }]);
                expect(sc.markdown).toBe(expected);
            });

            it('share names an untitled roadmap "roadmap" in its markdown link', async () => {
                const untitled = [
                    'nowline v1',
                    '',
                    'roadmap smoke-test start:2025-01-06 scale:1w',
                    '',
                    'swimlane test-lane "Test Lane"',
                    '  item foo "Foo Item" duration:1w',
                ].join('\n');
                const result = await client.callTool({
                    name: 'share_roadmap',
                    arguments: { source: untitled },
                });
                expect(result.isError).toBeFalsy();
                const sc = result.structuredContent as { shareUrl: string; markdown: string };
                expect(sc.markdown).toBe(`[Open "roadmap" in Nowline](${sc.shareUrl})`);
                expect(result.content).toEqual([{ type: 'text', text: sc.markdown }]);
            });

            it('share escapes ] " and \\ in the roadmap title so the link stays one link', async () => {
                // In the DSL, the title string escapes \" and \\; its value is: Q [1] "x" \ y
                const escapedTitle = [
                    'nowline v1',
                    '',
                    'roadmap smoke-test "Q [1] \\"x\\" \\\\ y" start:2025-01-06 scale:1w',
                    '',
                    'swimlane test-lane "Test Lane"',
                    '  item foo "Foo Item" duration:1w',
                ].join('\n');
                const result = await client.callTool({
                    name: 'share_roadmap',
                    arguments: { source: escapedTitle },
                });
                expect(result.isError).toBeFalsy();
                const sc = result.structuredContent as { shareUrl: string; markdown: string };
                expect(sc.markdown).toBe(
                    `[Open "Q \\[1\\] \\"x\\" \\\\ y" in Nowline](${sc.shareUrl})`,
                );
            });

            it('export pdf returns a resource block; export png returns an image block', async () => {
                const pdfResult = await client.callTool({
                    name: 'export_roadmap',
                    arguments: { source: MINIMAL, format: 'pdf', now: '2025-01-15' },
                });
                expect(pdfResult.isError).toBeFalsy();
                const pdfResource = pdfResult.content.find((c) => c.type === 'resource');
                expect(pdfResource).toBeDefined();
                expect(pdfResource).toMatchObject({
                    type: 'resource',
                    resource: expect.objectContaining({ mimeType: 'application/pdf' }),
                });

                const pngResult = await client.callTool({
                    name: 'export_roadmap',
                    arguments: { source: MINIMAL, format: 'png', now: '2025-01-15' },
                });
                expect(pngResult.isError).toBeFalsy();
                const pngImage = pngResult.content.find((c) => c.type === 'image');
                expect(pngImage).toBeDefined();
                expect(pngImage).toMatchObject({
                    type: 'image',
                    mimeType: 'image/png',
                });
            });

            it('export pptx returns a resource block holding a zip package', async () => {
                const result = await client.callTool({
                    name: 'export_roadmap',
                    arguments: { source: MINIMAL, format: 'pptx', now: '2025-01-15' },
                });
                expect(result.isError).toBeFalsy();
                const block = result.content.find((c) => c.type === 'resource');
                expect(block).toMatchObject({
                    type: 'resource',
                    resource: expect.objectContaining({
                        mimeType:
                            'application/vnd.openxmlformats-officedocument.presentationml.presentation',
                    }),
                });
                const blob = (block as { resource: { blob: string } }).resource.blob;
                // A .pptx is a zip: it opens with the local-file-header magic "PK\x03\x04".
                expect([...Buffer.from(blob, 'base64').subarray(0, 4)]).toEqual([
                    0x50, 0x4b, 0x03, 0x04,
                ]);
            });

            it('capabilities structuredContent has 5 array fields', async () => {
                const result = await client.callTool({ name: 'get_capabilities', arguments: {} });
                const sc = result.structuredContent as Record<string, unknown>;
                for (const field of ['themes', 'icons', 'locales', 'formats', 'templates']) {
                    expect(Array.isArray(sc[field]), `${field} should be array`).toBe(true);
                }
            });
        });

        // ---- export delivery parameter ----------------------------------------------

        describe('@nowline/mcp — export delivery parameter', () => {
            let delivery: Connected | undefined;
            let deliveryClient: Client;
            let deliveryTmpDir: string;

            beforeAll(async () => {
                deliveryTmpDir = mkdtempSync(path.join(os.tmpdir(), 'nowline-mcp-delivery-'));
                delivery = await connectEra(era, {
                    server: { allowedRoot: deliveryTmpDir, rootConfigured: true },
                });
                deliveryClient = delivery.client;
            });

            afterAll(async () => {
                // Undefined when connectEra failed in beforeAll; don't mask that failure.
                await delivery?.close();
                try {
                    rmSync(deliveryTmpDir, { recursive: true, force: true });
                } catch {
                    /* best-effort */
                }
            });

            it('delivery:"inline" returns a resource block + hint for pdf; no file written', async () => {
                const result = await deliveryClient.callTool({
                    name: 'export_roadmap',
                    arguments: {
                        source: MINIMAL,
                        format: 'pdf',
                        now: '2025-01-15',
                        delivery: 'inline',
                    },
                });
                expect(result.isError).toBeFalsy();
                const resource = result.content.find((c) => c.type === 'resource');
                expect(resource).toBeDefined();
                expect(resource).toMatchObject({
                    type: 'resource',
                    resource: expect.objectContaining({ mimeType: 'application/pdf' }),
                });
                const hint = result.content.find(
                    (c) => c.type === 'text' && 'text' in c && c.text.includes('delivery'),
                );
                expect(hint).toBeDefined();
            });

            it('delivery:"file" writes pdf to disk; structuredContent has path+bytes; no resource block', async () => {
                const result = await deliveryClient.callTool({
                    name: 'export_roadmap',
                    arguments: {
                        source: MINIMAL,
                        format: 'pdf',
                        now: '2025-01-15',
                        delivery: 'file',
                    },
                });
                expect(result.isError).toBeFalsy();
                const resource = result.content.find((c) => c.type === 'resource');
                expect(resource).toBeUndefined();
                const sc = result.structuredContent as Record<string, unknown>;
                expect(typeof sc.path).toBe('string');
                expect(typeof sc.bytes).toBe('number');
                expect(sc.bytes as number).toBeGreaterThan(100);
                const saved = result.content.find(
                    (c) => c.type === 'text' && 'text' in c && c.text.includes('Saved to'),
                );
                expect(saved).toBeDefined();
            });

            it('smart default with rootConfigured:true writes pptx under the root', async () => {
                const result = await deliveryClient.callTool({
                    name: 'export_roadmap',
                    arguments: { source: MINIMAL, format: 'pptx', now: '2025-01-15' },
                });
                expect(result.isError).toBeFalsy();
                expect(result.content.find((c) => c.type === 'resource')).toBeUndefined();
                const sc = result.structuredContent as { path: string; bytes: number };
                expect(sc.path.endsWith('.pptx')).toBe(true);
                expect(path.relative(deliveryTmpDir, sc.path).startsWith('..')).toBe(false);
                const written = readFileSync(sc.path);
                expect(written.length).toBe(sc.bytes);
                expect([...written.subarray(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
            });

            it('rejects a pptx output named for another format', async () => {
                const result = await deliveryClient.callTool({
                    name: 'export_roadmap',
                    arguments: {
                        source: MINIMAL,
                        format: 'pptx',
                        output: path.join(deliveryTmpDir, 'deck.pdf'),
                    },
                });
                expect(result.isError).toBe(true);
            });

            it('delivery:"both" writes pdf to disk and attaches inline resource block', async () => {
                const result = await deliveryClient.callTool({
                    name: 'export_roadmap',
                    arguments: {
                        source: MINIMAL,
                        format: 'pdf',
                        now: '2025-01-15',
                        delivery: 'both',
                    },
                });
                expect(result.isError).toBeFalsy();
                const resource = result.content.find((c) => c.type === 'resource');
                expect(resource).toBeDefined();
                const saved = result.content.find(
                    (c) => c.type === 'text' && 'text' in c && c.text.includes('Saved to'),
                );
                expect(saved).toBeDefined();
                const sc = result.structuredContent as Record<string, unknown>;
                expect(typeof sc.path).toBe('string');
            });

            it('smart default with rootConfigured:true writes pdf to disk; no resource block', async () => {
                const result = await deliveryClient.callTool({
                    name: 'export_roadmap',
                    arguments: { source: MINIMAL, format: 'pdf', now: '2025-01-15' },
                });
                expect(result.isError).toBeFalsy();
                const resource = result.content.find((c) => c.type === 'resource');
                expect(resource).toBeUndefined();
                const sc = result.structuredContent as Record<string, unknown>;
                expect(typeof sc.path).toBe('string');
                expect(typeof sc.bytes).toBe('number');
            });

            it('smart default with rootConfigured:false returns resource + hint for pdf (no file)', async () => {
                // main client's server was created without rootConfigured (defaults false)
                const result = await client.callTool({
                    name: 'export_roadmap',
                    arguments: { source: MINIMAL, format: 'pdf', now: '2025-01-15' },
                });
                expect(result.isError).toBeFalsy();
                const resource = result.content.find((c) => c.type === 'resource');
                expect(resource).toBeDefined();
                const hint = result.content.find(
                    (c) => c.type === 'text' && 'text' in c && c.text.includes('delivery'),
                );
                expect(hint).toBeDefined();
            });

            it('accepts svg as an export format and returns inline SVG text by default', async () => {
                const result = await deliveryClient.callTool({
                    name: 'export_roadmap',
                    arguments: { source: MINIMAL, format: 'svg', now: '2025-01-15' },
                });
                expect(result.isError).toBeFalsy();
                const textBlock = result.content.find(
                    (c) => c.type === 'text' && 'text' in c && c.text.includes('<svg'),
                );
                expect(textBlock).toBeDefined();
                const sc = result.structuredContent as Record<string, unknown>;
                expect(sc.format).toBe('svg');
            });

            it('delivery:"file" writes an svg file with a .svg extension', async () => {
                const result = await deliveryClient.callTool({
                    name: 'export_roadmap',
                    arguments: {
                        source: MINIMAL,
                        format: 'svg',
                        now: '2025-01-15',
                        delivery: 'file',
                    },
                });
                expect(result.isError).toBeFalsy();
                const sc = result.structuredContent as Record<string, unknown>;
                expect(typeof sc.path).toBe('string');
                expect(sc.path as string).toMatch(/\.svg$/);
                expect(typeof sc.bytes).toBe('number');
            });

            it('smart default with rootConfigured:true writes png to disk; no inline image', async () => {
                const result = await deliveryClient.callTool({
                    name: 'export_roadmap',
                    arguments: { source: MINIMAL, format: 'png', now: '2025-01-15' },
                });
                expect(result.isError).toBeFalsy();
                const image = result.content.find((c) => c.type === 'image');
                expect(image).toBeUndefined();
                const sc = result.structuredContent as Record<string, unknown>;
                expect(typeof sc.path).toBe('string');
                expect(sc.path as string).toMatch(/\.png$/);
                expect(typeof sc.bytes).toBe('number');
                expect(sc.bytes as number).toBeGreaterThan(100);
            });

            it('svg export returns inline text (mimeType set server-side; stripped by SDK transport)', async () => {
                // The server sets mimeType:'image/svg+xml' on the TextContent block.
                // The MCP SDK strips unknown TextContent fields during transport, so the
                // client sees only { type:'text', text:'...' } — we assert content only.
                const result = await deliveryClient.callTool({
                    name: 'export_roadmap',
                    arguments: { source: MINIMAL, format: 'svg', now: '2025-01-15' },
                });
                expect(result.isError).toBeFalsy();
                const textBlock = result.content.find(
                    (c) =>
                        c.type === 'text' &&
                        'text' in c &&
                        (c as { text: string }).text.includes('<svg'),
                );
                expect(textBlock).toBeDefined();
                expect(textBlock).toMatchObject({ type: 'text' });
            });

            it('html export returns inline text (mimeType set server-side; stripped by SDK transport)', async () => {
                const result = await deliveryClient.callTool({
                    name: 'export_roadmap',
                    arguments: { source: MINIMAL, format: 'html', now: '2025-01-15' },
                });
                expect(result.isError).toBeFalsy();
                const textBlock = result.content.find(
                    (c) =>
                        c.type === 'text' &&
                        'text' in c &&
                        (c as { text: string }).text.toLowerCase().includes('<!doctype'),
                );
                expect(textBlock).toBeDefined();
                expect(textBlock).toMatchObject({ type: 'text' });
            });

            it('delivery:"inline" pdf hint mentions omitting delivery when root is configured', async () => {
                // root IS configured on this server — hint should steer away from inline,
                // not tell the model to "configure an output folder"
                const result = await deliveryClient.callTool({
                    name: 'export_roadmap',
                    arguments: {
                        source: MINIMAL,
                        format: 'pdf',
                        now: '2025-01-15',
                        delivery: 'inline',
                    },
                });
                expect(result.isError).toBeFalsy();
                const hint = result.content.find(
                    (c) =>
                        c.type === 'text' &&
                        'text' in c &&
                        (c as { text: string }).text.includes('configured output folder'),
                );
                expect(hint).toBeDefined();
                // Should NOT tell them to configure a folder — one is already configured
                const badHint = result.content.find(
                    (c) =>
                        c.type === 'text' &&
                        'text' in c &&
                        (c as { text: string }).text.includes(
                            'configure an output folder in the server settings',
                        ),
                );
                expect(badHint).toBeUndefined();
            });

            it('delivery:"inline" pdf hint mentions configuring a folder when no root configured', async () => {
                // main client — rootConfigured:false
                const result = await client.callTool({
                    name: 'export_roadmap',
                    arguments: {
                        source: MINIMAL,
                        format: 'pdf',
                        now: '2025-01-15',
                        delivery: 'inline',
                    },
                });
                expect(result.isError).toBeFalsy();
                const hint = result.content.find(
                    (c) =>
                        c.type === 'text' &&
                        'text' in c &&
                        (c as { text: string }).text.includes('configure an output folder'),
                );
                expect(hint).toBeDefined();
            });
        });

        // ---- Determinism parity (export-determinism spec) ---------------------------

        describe('@nowline/mcp — determinism parity', () => {
            it('render SVG via MCP equals exportDocument directly for the same inputs', async () => {
                const { exportDocument } = await import('@nowline/export');
                const fixedDate = '2025-01-15';
                const today = new Date(`${fixedDate}T00:00:00Z`);
                const dummyPath = path.join(tmpDir, 'unnamed.nowline');

                // Direct kernel call
                const host = {
                    async readSource(p: string): Promise<string> {
                        const { readFile } = await import('node:fs/promises');
                        return readFile(p, 'utf-8');
                    },
                    async readAsset(ref: string): Promise<Uint8Array> {
                        const { readFile } = await import('node:fs/promises');
                        const bytes = await readFile(path.resolve(path.dirname(dummyPath), ref));
                        return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
                    },
                    async loadWasm(): Promise<ArrayBuffer> {
                        throw new Error('loadWasm not needed for SVG');
                    },
                };

                const directBytes = await exportDocument(
                    MINIMAL,
                    'svg',
                    {
                        sourcePath: dummyPath,
                        today,
                        locale: 'en-US',
                        theme: 'light',
                    },
                    host,
                );
                const directSvg = new TextDecoder('utf-8').decode(directBytes);

                // MCP tool call
                const mcpResult = await client.callTool({
                    name: 'render_roadmap',
                    arguments: { source: MINIMAL, format: 'svg', now: fixedDate },
                });
                expect(mcpResult.isError).toBeFalsy();
                const svgBlock = mcpResult.content.find((c) => c.type === 'text') as
                    | { type: 'text'; text: string }
                    | undefined;
                expect(svgBlock).toBeDefined();
                expect(svgBlock!.text).toBe(directSvg);
            });
        });

        // ---- Page options (specs/paged-export.md D8) ---------------------------------

        // `export_roadmap`'s page options nest under the format they size:
        // `pdf: { pageSize, orientation, margin, pages }` and `pptx: { pageSize, margin }`.
        describe('@nowline/mcp — page options', () => {
            type ToolResult = Awaited<ReturnType<Client['callTool']>>;

            function textOf(result: ToolResult): string {
                return result.content
                    .filter((c) => c.type === 'text')
                    .map((c) => (c as { text: string }).text)
                    .join('\n');
            }

            /** A schema rejection's text. */
            function errorMessage(result: ToolResult): string {
                expect(result.isError).toBe(true);
                return textOf(result);
            }

            /** A tool input error's structured payload. */
            function inputError(result: ToolResult): { code: string; message: string } {
                return (
                    JSON.parse(errorMessage(result)) as { error: { code: string; message: string } }
                ).error;
            }

            async function exportBytes(args: Record<string, unknown>): Promise<Buffer> {
                const result = await client.callTool({
                    name: 'export_roadmap',
                    arguments: { source: MINIMAL, now: '2025-01-15', ...args },
                });
                expect(result.isError, textOf(result)).toBeFalsy();
                const block = result.content.find((c) => c.type === 'resource') as
                    | { resource: { blob: string } }
                    | undefined;
                expect(block).toBeDefined();
                return Buffer.from(block!.resource.blob, 'base64');
            }

            it('exports pdf with pdf.margin as a length string', async () => {
                const inch = await exportBytes({ format: 'pdf', pdf: { margin: '1in' } });
                expect(inch.subarray(0, 5).toString('latin1')).toBe('%PDF-');
                // 1in is 72 pt: the same page as the number form.
                const points = await exportBytes({ format: 'pdf', pdf: { margin: 72 } });
                expect(inch.equals(points)).toBe(true);
                // The small roadmap fits inside 1in margins unscaled, so a margin
                // wide enough to shrink it shows the argument took effect. (3in no
                // longer shrinks it: the mark left its 23 px band, so it is shorter.)
                const wide = await exportBytes({ format: 'pdf', pdf: { margin: '3.5in' } });
                expect(wide.equals(await exportBytes({ format: 'pdf' }))).toBe(false);
            });

            it('exports pptx with pptx.pageSize sizing the slide', async () => {
                const standard = await exportBytes({
                    format: 'pptx',
                    pptx: { pageSize: '10x7.5in' },
                });
                expect([...standard.subarray(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
                expect(standard.equals(await exportBytes({ format: 'pptx' }))).toBe(false);
                // `standard` is the name for 10x7.5in; `widescreen` and `blank` are the defaults.
                const named = await exportBytes({ format: 'pptx', pptx: { pageSize: 'standard' } });
                expect(named.equals(standard)).toBe(true);
                const defaults = await exportBytes({
                    format: 'pptx',
                    pptx: { pageSize: '16:9', margin: 'blank' },
                });
                expect(defaults.equals(await exportBytes({ format: 'pptx' }))).toBe(true);
                const body = await exportBytes({
                    format: 'pptx',
                    pptx: { margin: 'title-and-content' },
                });
                expect(body.equals(defaults)).toBe(false);
            });

            it('splits a tall roadmap onto several pages for pdf.pages "auto"', async () => {
                // Tall enough to split as a letter PDF at the 6 pt floor.
                const tall = readFileSync(
                    new URL('../../../tests/size-and-capacity.nowline', import.meta.url),
                    'utf-8',
                );
                const pages = (pdf: Buffer) =>
                    pdf.toString('latin1').match(/\/Type\s*\/Page(?![A-Za-z])/g)?.length;
                const args = { source: tall, now: '2026-02-09', format: 'pdf' };
                const paged = await exportBytes({ ...args, pdf: { pages: 'auto' } });
                expect(pages(paged)).toBe(2);
                const one = await exportBytes({ ...args, pdf: { pages: 1 } });
                expect(pages(one)).toBe(1);
                expect(one.equals(await exportBytes(args))).toBe(true);
            });

            describe('minTextSize', () => {
                const tall = readFileSync(
                    new URL('../../../tests/paged-tall.nowline', import.meta.url),
                    'utf-8',
                );
                const args = { source: tall, now: '2026-01-05' };
                const slides = (pptx: Buffer) =>
                    new Set(
                        [...pptx.toString('latin1').matchAll(/ppt\/slides\/slide(\d+)\.xml/g)].map(
                            (m) => m[1],
                        ),
                    ).size;
                const pages = (pdf: Buffer) =>
                    pdf.toString('latin1').match(/\/Type\s*\/Page(?![A-Za-z])/g)?.length;

                it('raises the pptx slide count with pptx.minTextSize', async () => {
                    const base = await exportBytes({ ...args, format: 'pptx' });
                    const raised = await exportBytes({
                        ...args,
                        format: 'pptx',
                        pptx: { minTextSize: 10 },
                    });
                    expect(slides(raised)).toBeGreaterThan(slides(base));
                    // The default floor is the same as passing it.
                    const explicit = await exportBytes({
                        ...args,
                        format: 'pptx',
                        pptx: { minTextSize: 8 },
                    });
                    expect(slides(explicit)).toBe(slides(base));
                });

                it('moves the pdf page count with pdf.minTextSize and pages "auto"', async () => {
                    const base = await exportBytes({
                        ...args,
                        format: 'pdf',
                        pdf: { pages: 'auto' },
                    });
                    const raised = await exportBytes({
                        ...args,
                        format: 'pdf',
                        pdf: { pages: 'auto', minTextSize: 12 },
                    });
                    expect(pages(raised)).toBeGreaterThan(pages(base) ?? 0);
                });

                it('rejects a pdf.minTextSize with one page', async () => {
                    for (const pdf of [{ minTextSize: 8 }, { pages: 1, minTextSize: 8 }]) {
                        const result = await client.callTool({
                            name: 'export_roadmap',
                            arguments: { ...args, format: 'pdf', pdf },
                        });
                        const error = inputError(result);
                        expect(error.code).toBe('NL.MCP.INPUT');
                        expect(error.message).toBe(
                            'pdf.minTextSize applies to pdf with pdf.pages "auto", and to pptx.',
                        );
                    }
                });

                it('rejects a minTextSize outside 1 to 24', async () => {
                    for (const [format, block] of [
                        ['pptx', 'pptx'],
                        ['pdf', 'pdf'],
                    ] as const) {
                        for (const minTextSize of [0, 30]) {
                            const result = await client.callTool({
                                name: 'export_roadmap',
                                arguments: {
                                    ...args,
                                    format,
                                    [block]: { minTextSize, pages: 'auto' },
                                },
                            });
                            expect(errorMessage(result)).toContain('minTextSize');
                        }
                    }
                });

                it('lists minTextSize in the pdf and pptx blocks of the input schema', async () => {
                    const { tools } = await client.listTools();
                    const props = tools.find((t) => t.name === 'export_roadmap')?.inputSchema
                        .properties as Record<
                        string,
                        { properties: Record<string, { minimum?: number; maximum?: number }> }
                    >;
                    for (const block of ['pdf', 'pptx']) {
                        expect(props[block].properties.minTextSize).toMatchObject({
                            minimum: 1,
                            maximum: 24,
                        });
                    }
                });
            });

            describe('background', () => {
                const pptxSlide = (bytes: Buffer): string => {
                    // The zip's local headers carry the sizes; the part may be deflated.
                    const name = 'ppt/slides/slide1.xml';
                    const at = bytes.indexOf(name);
                    expect(at).toBeGreaterThan(-1);
                    const method = bytes.readUInt16LE(at - 30 + 8);
                    const size = bytes.readUInt32LE(at - 30 + 18);
                    const start = at + name.length + bytes.readUInt16LE(at - 30 + 28);
                    const data = bytes.subarray(start, start + size);
                    return (method === 8 ? inflateRawSync(data) : data).toString('utf8');
                };

                async function exportSvg(args: Record<string, unknown>): Promise<string> {
                    const result = await client.callTool({
                        name: 'export_roadmap',
                        arguments: { source: MINIMAL, now: '2025-01-15', format: 'svg', ...args },
                    });
                    expect(result.isError, textOf(result)).toBeFalsy();
                    return result.content
                        .map((c) =>
                            c.type === 'resource' && 'text' in c.resource
                                ? String(c.resource.text)
                                : c.type === 'text'
                                  ? c.text
                                  : '',
                        )
                        .join('\n');
                }

                it('leaves the canvas rect out of an svg under none, and keeps theme as it was', async () => {
                    const plain = await exportSvg({});
                    expect(await exportSvg({ background: 'theme' })).toBe(plain);
                    expect(plain).toMatch(/<\/defs><rect [^>]*x="0" y="0"/);
                    expect(await exportSvg({ background: 'none' })).not.toMatch(/<\/defs><rect /);
                });

                it('makes a png transparent under none', async () => {
                    // The top-left pixel is canvas, never drawing: alpha of an RGBA png.
                    const cornerAlpha = (png: Buffer): number => {
                        const idat: Buffer[] = [];
                        for (let at = 8; at < png.length; ) {
                            const length = png.readUInt32BE(at);
                            if (png.toString('latin1', at + 4, at + 8) === 'IDAT') {
                                idat.push(png.subarray(at + 8, at + 8 + length));
                            }
                            at += 12 + length;
                        }
                        return inflateSync(Buffer.concat(idat))[4];
                    };
                    // A png comes back as an inline image block.
                    const exportPng = async (args: Record<string, unknown>): Promise<Buffer> => {
                        const result = await client.callTool({
                            name: 'export_roadmap',
                            arguments: {
                                source: MINIMAL,
                                now: '2025-01-15',
                                format: 'png',
                                ...args,
                            },
                        });
                        expect(result.isError, textOf(result)).toBeFalsy();
                        const image = result.content.find((c) => c.type === 'image') as
                            | { data: string }
                            | undefined;
                        expect(image).toBeDefined();
                        return Buffer.from(image!.data, 'base64');
                    };
                    expect(cornerAlpha(await exportPng({}))).toBe(255);
                    expect(cornerAlpha(await exportPng({ background: 'none' }))).toBe(0);
                });

                it('writes a pptx with no slide background under none', async () => {
                    const plain = pptxSlide(await exportBytes({ format: 'pptx' }));
                    const bare = pptxSlide(
                        await exportBytes({ format: 'pptx', background: 'none' }),
                    );
                    expect(plain).toContain('<p:bg>');
                    expect(bare).not.toContain('<p:bg>');
                    expect(bare).not.toContain('name="background"');
                });

                it('refuses none for pdf and html as an input error naming the formats', async () => {
                    for (const format of ['pdf', 'html']) {
                        const result = await client.callTool({
                            name: 'export_roadmap',
                            arguments: { source: MINIMAL, format, background: 'none' },
                        });
                        const error = inputError(result);
                        expect(error.code).toBe('NL.MCP.INPUT');
                        expect(error.message).toBe(
                            `background none applies to svg, png and pptx, not ${format}.`,
                        );
                    }
                    const theme = await exportBytes({ format: 'pdf', background: 'theme' });
                    expect(theme.equals(await exportBytes({ format: 'pdf' }))).toBe(true);
                });

                it('rejects a value other than theme or none in the input schema', async () => {
                    const result = await client.callTool({
                        name: 'export_roadmap',
                        arguments: { source: MINIMAL, format: 'svg', background: 'white' },
                    });
                    expect(errorMessage(result)).toContain('background');
                });

                it('lists the values and formats in get_capabilities', async () => {
                    const result = await client.callTool({
                        name: 'get_capabilities',
                        arguments: {},
                    });
                    const caps = result.structuredContent as {
                        backgrounds: string[];
                        backgroundFormats: string[];
                    };
                    expect(caps.backgrounds).toEqual(['theme', 'none']);
                    expect(caps.backgroundFormats).toEqual(['svg', 'png', 'pptx']);
                });
            });

            it('rejects a pdf.pages other than 1 or "auto"', async () => {
                const result = await client.callTool({
                    name: 'export_roadmap',
                    arguments: { source: MINIMAL, format: 'pdf', pdf: { pages: 2 } },
                });
                expect(errorMessage(result)).toContain('pages');
            });

            it('reads only the block matching the format', async () => {
                // A pdf block, even a bad one, is not read for pptx (nor pptx's for pdf).
                const pptx = await exportBytes({ format: 'pptx', pdf: { pageSize: 'bogus' } });
                expect(pptx.equals(await exportBytes({ format: 'pptx' }))).toBe(true);
                const pdf = await exportBytes({ format: 'pdf', pptx: { margin: '2in' } });
                expect(pdf.equals(await exportBytes({ format: 'pdf' }))).toBe(true);
            });

            it('rejects the flat pageSize, orientation and marginPt arguments', async () => {
                for (const [name, value] of [
                    ['pageSize', 'a4'],
                    ['orientation', 'landscape'],
                    ['marginPt', 36],
                ] as const) {
                    const result = await client.callTool({
                        name: 'export_roadmap',
                        arguments: { source: MINIMAL, format: 'pdf', [name]: value },
                    });
                    expect(errorMessage(result)).toContain(`\`${name}\` is no longer an argument`);
                }
            });

            it('rejects a key a block does not take', async () => {
                const result = await client.callTool({
                    name: 'export_roadmap',
                    arguments: {
                        source: MINIMAL,
                        format: 'pptx',
                        pptx: { orientation: 'portrait' },
                    },
                });
                expect(errorMessage(result)).toContain('orientation');
            });

            it('names pdf.pageSize in the input error for a bad page size', async () => {
                const result = await client.callTool({
                    name: 'export_roadmap',
                    arguments: { source: MINIMAL, format: 'pdf', pdf: { pageSize: 'bogus' } },
                });
                const error = inputError(result);
                expect(error.code).toBe('NL.MCP.INPUT');
                expect(error.message).toMatch(/^Invalid pdf\.pageSize "bogus"\. Expected one of: /);
            });

            it('names pptx.margin in the input error for a bad margin', async () => {
                const result = await client.callTool({
                    name: 'export_roadmap',
                    arguments: { source: MINIMAL, format: 'pptx', pptx: { margin: 'wide' } },
                });
                const error = inputError(result);
                expect(error.code).toBe('NL.MCP.INPUT');
                expect(error.message).toMatch(/^Invalid pptx\.margin "wide": /);
            });
        });

        // ---- Non-working display (m2p phase 4) --------------------------------------

        // `nonWorking` on `render_roadmap` and `export_roadmap` is the render-time option of the
        // non-working display. Precedence: the argument, then the file's
        // `default roadmap non-working:` key, then hide. Unset stays undefined.
        const NW_BODY = [
            'roadmap biz "Business" start:2026-01-05 scale:1w calendar:business',
            '',
            'swimlane eng "Engineering"',
            '  item w1 "W1" duration:1w',
            '  item w2 "W2" duration:1w',
        ].join('\n');
        const NW_PLAIN = `nowline v1\n\n${NW_BODY}`;
        const NW_FILE_SHOW = `nowline v1\n\nconfig\n\ndefault roadmap non-working:show\n\n${NW_BODY}`;
        const NW_LAYER = 'data-layer="non-working"';

        function textBlocks(result: { content: Array<{ type: string }> }): string[] {
            return result.content
                .filter(
                    (c): c is { type: 'text'; text: string } => c.type === 'text' && 'text' in c,
                )
                .map((c) => c.text);
        }

        function svgOf(result: { content: Array<{ type: string }> }): string {
            const svg = textBlocks(result).find((t) => t.trimStart().startsWith('<svg'));
            expect(svg, 'an inline svg block').toBeDefined();
            return svg as string;
        }

        describe('@nowline/mcp — non-working display', () => {
            it('render with nonWorking show adds the non-working layer', async () => {
                const result = await client.callTool({
                    name: 'render_roadmap',
                    arguments: {
                        source: NW_PLAIN,
                        format: 'svg',
                        now: '2026-01-07',
                        nonWorking: 'show',
                    },
                });
                expect(result.isError).toBeFalsy();
                expect(svgOf(result)).toContain(NW_LAYER);
            });

            it('render of a file-show source with no argument has the layer', async () => {
                const result = await client.callTool({
                    name: 'render_roadmap',
                    arguments: { source: NW_FILE_SHOW, format: 'svg', now: '2026-01-07' },
                });
                expect(result.isError).toBeFalsy();
                expect(svgOf(result)).toContain(NW_LAYER);
            });

            it('render of a file-show source with nonWorking hide has no layer', async () => {
                const result = await client.callTool({
                    name: 'render_roadmap',
                    arguments: {
                        source: NW_FILE_SHOW,
                        format: 'svg',
                        now: '2026-01-07',
                        nonWorking: 'hide',
                    },
                });
                expect(result.isError).toBeFalsy();
                expect(svgOf(result)).not.toContain(NW_LAYER);
            });

            it('render rejects a value other than hide or show', async () => {
                const result = await client.callTool({
                    name: 'render_roadmap',
                    arguments: { source: NW_PLAIN, format: 'svg', nonWorking: 'maybe' },
                });
                expect(result.isError).toBe(true);
            });

            it('render parity: the MCP svg equals exportDocument with the same nonWorking', async () => {
                const { exportDocument } = await import('@nowline/export');
                const { readFile } = await import('node:fs/promises');
                const dummyPath = path.join(tmpDir, 'unnamed.nowline');
                const host = {
                    readSource: (p: string): Promise<string> => readFile(p, 'utf-8'),
                    async readAsset(): Promise<Uint8Array> {
                        throw new Error('no assets');
                    },
                    async loadWasm(): Promise<ArrayBuffer> {
                        throw new Error('loadWasm not needed for SVG');
                    },
                };
                for (const nonWorking of ['show', 'hide', undefined] as const) {
                    const direct = await exportDocument(
                        NW_FILE_SHOW,
                        'svg',
                        {
                            sourcePath: dummyPath,
                            today: new Date('2026-01-07T00:00:00Z'),
                            locale: 'en-US',
                            theme: 'light',
                            nonWorking,
                        },
                        host,
                    );
                    const viaMcp = await client.callTool({
                        name: 'render_roadmap',
                        arguments: {
                            source: NW_FILE_SHOW,
                            format: 'svg',
                            now: '2026-01-07',
                            ...(nonWorking ? { nonWorking } : {}),
                        },
                    });
                    expect(svgOf(viaMcp), `nonWorking ${nonWorking}`).toBe(
                        new TextDecoder('utf-8').decode(direct),
                    );
                }
            });

            it('export svg with nonWorking show adds the layer', async () => {
                const result = await client.callTool({
                    name: 'export_roadmap',
                    arguments: {
                        source: NW_PLAIN,
                        format: 'svg',
                        now: '2026-01-07',
                        nonWorking: 'show',
                    },
                });
                expect(result.isError).toBeFalsy();
                expect(svgOf(result)).toContain(NW_LAYER);
            });

            it('export svg of a file-show source with no argument has the layer', async () => {
                const result = await client.callTool({
                    name: 'export_roadmap',
                    arguments: { source: NW_FILE_SHOW, format: 'svg', now: '2026-01-07' },
                });
                expect(result.isError).toBeFalsy();
                expect(svgOf(result)).toContain(NW_LAYER);
            });

            it('export svg of a file-show source with nonWorking hide has no layer', async () => {
                const result = await client.callTool({
                    name: 'export_roadmap',
                    arguments: {
                        source: NW_FILE_SHOW,
                        format: 'svg',
                        now: '2026-01-07',
                        nonWorking: 'hide',
                    },
                });
                expect(result.isError).toBeFalsy();
                expect(svgOf(result)).not.toContain(NW_LAYER);
            });

            it('the lean preview payload carries nonWorking when set, and omits it when unset', async () => {
                const { client: uiClient, cleanup } = await connectUiClient({
                    [MCP_UI_EXTENSION]: { mimeTypes: ['text/html;profile=mcp-app'] },
                });
                try {
                    const payloadOf = async (args: Record<string, unknown>) => {
                        const result = await uiClient.callTool({
                            name: 'render_roadmap',
                            arguments: args,
                        });
                        expect(result.isError).toBeFalsy();
                        const block = textBlocks(result).find((t) =>
                            t.includes('"kind":"nowline.preview"'),
                        );
                        expect(block, 'a lean preview block').toBeDefined();
                        return JSON.parse(block as string) as Record<string, unknown>;
                    };
                    const withShow = await payloadOf({ source: NW_PLAIN, nonWorking: 'show' });
                    expect(withShow.nonWorking).toBe('show');
                    const withHide = await payloadOf({ source: NW_FILE_SHOW, nonWorking: 'hide' });
                    expect(withHide.nonWorking).toBe('hide');
                    const unset = await payloadOf({ source: NW_FILE_SHOW });
                    expect('nonWorking' in unset).toBe(false);
                } finally {
                    await cleanup();
                }
            });

            it('lists the strip actions in the result _meta, not in the content the model reads', async () => {
                const { client: uiClient, cleanup } = await connectUiClient({
                    [MCP_UI_EXTENSION]: { mimeTypes: ['text/html;profile=mcp-app'] },
                });
                try {
                    const result = await uiClient.callTool({
                        name: 'render_roadmap',
                        arguments: { source: NW_PLAIN },
                    });
                    expect(result.isError).toBeFalsy();
                    const actions = parseStripActionsFromMeta(
                        result._meta as Record<string, unknown> | undefined,
                    );
                    expect(actions.map((a) => a.id)).toEqual(['download', 'expand', 'nowline']);
                    // The source saves under the roadmap's id, as the export tool names its files.
                    const download = actions.find((a) => a.kind === 'download');
                    const source = download?.kind === 'download' && download.formats.at(-1);
                    expect(source).toMatchObject({
                        id: 'nowline',
                        fileName: expect.stringMatching(/\.nowline$/),
                    });
                    // The share link holds the whole source: it must not cost model context.
                    expect(textBlocks(result).join('\n')).not.toContain('free.nowline.io');
                } finally {
                    await cleanup();
                }
            });

            it('parsePreviewFromArguments carries a date until and drops "-" or anything else', () => {
                expect(
                    parsePreviewFromArguments({ source: NW_PLAIN, until: '2026-02-20' })?.until,
                ).toBe('2026-02-20');
                expect(
                    parsePreviewFromArguments({ source: NW_PLAIN, until: '-' })?.until,
                ).toBeUndefined();
                expect(
                    parsePreviewFromArguments({ source: NW_PLAIN, until: 7 })?.until,
                ).toBeUndefined();
            });

            it('parsePreviewFromArguments waits for the result when from is a date, and drops "-" or anything else', () => {
                expect(
                    parsePreviewFromArguments({ source: NW_PLAIN, from: '2026-02-20' }),
                ).toBeUndefined();
                expect(
                    parsePreviewFromArguments({ source: NW_PLAIN, from: '-' })?.from,
                ).toBeUndefined();
                expect(
                    parsePreviewFromArguments({ source: NW_PLAIN, from: 7 })?.from,
                ).toBeUndefined();
            });

            it('toFromDate reads a payload from as UTC midnight', () => {
                expect(toFromDate('2026-02-20')?.toISOString()).toBe('2026-02-20T00:00:00.000Z');
                expect(toFromDate(undefined)).toBeUndefined();
                expect(toFromDate('soon')).toBeUndefined();
            });

            it('toUntilDate reads a payload until as UTC midnight', () => {
                expect(toUntilDate('2026-02-20')?.toISOString()).toBe('2026-02-20T00:00:00.000Z');
                expect(toUntilDate(undefined)).toBeUndefined();
                expect(toUntilDate('soon')).toBeUndefined();
            });

            it('parsePreviewFromArguments maps nonWorking and drops anything but hide or show', () => {
                expect(
                    parsePreviewFromArguments({ source: NW_PLAIN, nonWorking: 'show' })?.nonWorking,
                ).toBe('show');
                expect(
                    parsePreviewFromArguments({ source: NW_PLAIN, nonWorking: 'hide' })?.nonWorking,
                ).toBe('hide');
                expect(parsePreviewFromArguments({ source: NW_PLAIN })?.nonWorking).toBeUndefined();
                expect(
                    parsePreviewFromArguments({ source: NW_PLAIN, nonWorking: 'maybe' })
                        ?.nonWorking,
                ).toBeUndefined();
                expect(
                    parsePreviewFromArguments({ source: NW_PLAIN, nonWorking: 1 })?.nonWorking,
                ).toBe(undefined);
            });

            it('render layout insights follow the display: a 2w "Search" bar spills under hide, not show', async () => {
                // Drawn at full width under show, the two-week bar is wider, so the
                // title that spills under hide (NL.I1000) fits. The insights must see
                // the same display the render uses.
                const source = [
                    'nowline v1',
                    '',
                    'roadmap r "R" start:2026-01-05 scale:1w calendar:business',
                    '',
                    'swimlane eng "Engineering"',
                    '  item x "Search" duration:2w',
                ].join('\n');
                const insightsFor = async (nonWorking: 'hide' | 'show') => {
                    const result = await client.callTool({
                        name: 'render_roadmap',
                        arguments: { source, format: 'svg', now: '2026-01-07', nonWorking },
                    });
                    expect(result.isError).toBeFalsy();
                    return (
                        (result.structuredContent as { insights?: Array<{ code: string }> })
                            .insights ?? []
                    ).map((i) => i.code);
                };
                expect(await insightsFor('hide')).toEqual(['NL.I1000']);
                expect(await insightsFor('show')).toEqual([]);
            });

            it('toNonWorkingOverride maps a payload value to the shell dropdown value', () => {
                expect(toNonWorkingOverride('show')).toBe('show');
                expect(toNonWorkingOverride('hide')).toBe('hide');
                expect(toNonWorkingOverride(undefined)).toBe('file');
                expect(toNonWorkingOverride('maybe')).toBe('file');
            });

            it('parsePreviewFromContent keeps nonWorking from the lean block', () => {
                const lean = JSON.stringify({
                    kind: 'nowline.preview',
                    source: NW_PLAIN,
                    nonWorking: 'show',
                });
                expect(parsePreviewFromContent([{ type: 'text', text: lean }])?.nonWorking).toBe(
                    'show',
                );
            });
        });

        // ---- Now-line (`now` on render and export) ----------------------------------

        // `now` follows the CLI's `--now`: a YYYY-MM-DD date, omitted for today's local
        // civil date, or `-` to suppress the now-line.
        const NOW_LAYER = 'data-layer="nowline"';

        function isoDaysFromToday(days: number): string {
            const now = new Date();
            return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + days))
                .toISOString()
                .slice(0, 10);
        }

        // A roadmap that starts two weeks ago and runs eight weeks, so today (and the
        // explicit date below) fall inside it and the now-line is drawn.
        function sourceSpanningToday(): string {
            return [
                'nowline v1',
                '',
                `roadmap r "R" start:${isoDaysFromToday(-14)} scale:1w`,
                '',
                'swimlane eng "Engineering"',
                '  item x "X" duration:8w',
            ].join('\n');
        }

        describe('@nowline/mcp — now-line', () => {
            it('render and export describe omitted as today and "-" as suppress', async () => {
                const { tools } = await client.listTools();
                for (const name of ['render_roadmap', 'export_roadmap']) {
                    const tool = tools.find((t) => t.name === name);
                    const now = (
                        tool?.inputSchema.properties as Record<string, { description?: string }>
                    )?.now;
                    expect(now?.description, `${name} now description`).toBe(
                        "Now-line date as YYYY-MM-DD. Omit to draw it at today's date in `timezone` " +
                            "(the server's local zone when `timezone` is omitted too); " +
                            'pass "-" to suppress the now-line (same as the CLI\'s `--now -`).',
                    );
                }
            });

            it('render with now omitted draws the now-line at today', async () => {
                const source = sourceSpanningToday();
                const omitted = await client.callTool({
                    name: 'render_roadmap',
                    arguments: { source, format: 'svg' },
                });
                expect(omitted.isError).toBeFalsy();
                expect(svgOf(omitted)).toContain(NOW_LAYER);
                const explicitToday = await client.callTool({
                    name: 'render_roadmap',
                    arguments: { source, format: 'svg', now: isoDaysFromToday(0) },
                });
                expect(svgOf(omitted)).toBe(svgOf(explicitToday));
            });

            it('render with now "-" suppresses the now-line', async () => {
                const source = sourceSpanningToday();
                const result = await client.callTool({
                    name: 'render_roadmap',
                    arguments: { source, format: 'svg', now: '-' },
                });
                expect(result.isError).toBeFalsy();
                expect(svgOf(result)).not.toContain(NOW_LAYER);
            });

            it('render with an explicit date draws the now-line', async () => {
                const result = await client.callTool({
                    name: 'render_roadmap',
                    arguments: {
                        source: sourceSpanningToday(),
                        format: 'svg',
                        now: isoDaysFromToday(7),
                    },
                });
                expect(result.isError).toBeFalsy();
                expect(svgOf(result)).toContain(NOW_LAYER);
            });

            it('export with now "-" suppresses the now-line; omitted draws it', async () => {
                const source = sourceSpanningToday();
                const exportSvg = async (args: Record<string, unknown>) => {
                    const result = await client.callTool({
                        name: 'export_roadmap',
                        arguments: { source, format: 'svg', ...args },
                    });
                    expect(result.isError).toBeFalsy();
                    return svgOf(result);
                };
                expect(await exportSvg({ now: '-' })).not.toContain(NOW_LAYER);
                expect(await exportSvg({})).toContain(NOW_LAYER);
            });

            it('render and export reject a now that is neither YYYY-MM-DD nor "-"', async () => {
                for (const name of ['render_roadmap', 'export_roadmap']) {
                    for (const now of ['none', 'today', '2026-1-5']) {
                        const result = await client.callTool({
                            name,
                            arguments: { source: MINIMAL, format: 'svg', now },
                        });
                        expect(result.isError, `${name} now=${now}`).toBe(true);
                    }
                }
            });

            it('the lean preview payload passes "-" through and the shell maps it to hide', async () => {
                const { client: uiClient, cleanup } = await connectUiClient({
                    [MCP_UI_EXTENSION]: { mimeTypes: ['text/html;profile=mcp-app'] },
                });
                try {
                    const result = await uiClient.callTool({
                        name: 'render_roadmap',
                        arguments: { source: MINIMAL, now: '-' },
                    });
                    expect(result.isError).toBeFalsy();
                    const block = textBlocks(result).find((t) =>
                        t.includes('"kind":"nowline.preview"'),
                    );
                    expect(block, 'a lean preview block').toBeDefined();
                    expect((JSON.parse(block as string) as { now?: string }).now).toBe('-');
                } finally {
                    await cleanup();
                }
            });

            it('toNowOverride maps a payload now to the shell now-line value', () => {
                expect(toNowOverride('-')).toBe('hide');
                expect(toNowOverride(undefined)).toBe('today');
                expect(toNowOverride('')).toBe('today');
                expect(toNowOverride('2026-01-07')).toBe('2026-01-07');
            });
        });

        // ---- MCP Apps preview (lean vs full result) ---------------------------------

        const MCP_UI_EXTENSION = 'io.modelcontextprotocol/ui';

        async function connectUiClient(
            uiCaps: Record<string, unknown>,
        ): Promise<{ client: Client; cleanup: () => Promise<void> }> {
            const ui = await connectEra(era, {
                server: { allowedRoot: tmpDir },
                capabilities: { extensions: uiCaps },
            });
            return { client: ui.client, cleanup: ui.close };
        }

        describe('@nowline/mcp — MCP Apps preview', () => {
            it('default client (no UI capability) returns full SVG inline', async () => {
                const result = await client.callTool({
                    name: 'render_roadmap',
                    arguments: { source: MINIMAL, format: 'svg', now: '2025-01-15' },
                });
                expect(result.isError).toBeFalsy();
                const svgBlock = result.content.find(
                    (c) =>
                        c.type === 'text' && 'text' in c && c.text.trimStart().startsWith('<svg'),
                );
                expect(svgBlock).toBeDefined();
                const previewBlock = result.content.find(
                    (c) =>
                        c.type === 'text' &&
                        'text' in c &&
                        c.text.includes('"kind":"nowline.preview"'),
                );
                expect(previewBlock).toBeUndefined();
            });

            it('client with extensions[io.modelcontextprotocol/ui] returns lean nowline.preview JSON', async () => {
                const { client: uiClient, cleanup } = await connectUiClient({
                    [MCP_UI_EXTENSION]: { mimeTypes: ['text/html;profile=mcp-app'] },
                });
                try {
                    const result = await uiClient.callTool({
                        name: 'render_roadmap',
                        arguments: { source: MINIMAL, format: 'svg', now: '2025-01-15' },
                    });
                    expect(result.isError).toBeFalsy();
                    const previewBlock = result.content.find(
                        (c) =>
                            c.type === 'text' &&
                            'text' in c &&
                            c.text.includes('"kind":"nowline.preview"'),
                    ) as { type: 'text'; text: string } | undefined;
                    expect(previewBlock).toBeDefined();
                    const parsed = JSON.parse(previewBlock!.text) as {
                        kind: string;
                        source: string;
                    };
                    expect(parsed.kind).toBe('nowline.preview');
                    expect(parsed.source).toBe(MINIMAL);
                    const svgBlock = result.content.find(
                        (c) =>
                            c.type === 'text' &&
                            'text' in c &&
                            c.text.trimStart().startsWith('<svg'),
                    );
                    expect(svgBlock).toBeUndefined();
                } finally {
                    await cleanup();
                }
            });

            it('preview: false forces full SVG inline even with the UI capability', async () => {
                const { client: uiClient, cleanup } = await connectUiClient({
                    [MCP_UI_EXTENSION]: { mimeTypes: ['text/html;profile=mcp-app'] },
                });
                try {
                    const result = await uiClient.callTool({
                        name: 'render_roadmap',
                        arguments: {
                            source: MINIMAL,
                            format: 'svg',
                            now: '2025-01-15',
                            preview: false,
                        },
                    });
                    expect(result.isError).toBeFalsy();
                    const svgBlock = result.content.find(
                        (c) =>
                            c.type === 'text' &&
                            'text' in c &&
                            c.text.trimStart().startsWith('<svg'),
                    );
                    expect(svgBlock).toBeDefined();
                    const previewBlock = result.content.find(
                        (c) =>
                            c.type === 'text' &&
                            'text' in c &&
                            c.text.includes('"kind":"nowline.preview"'),
                    );
                    expect(previewBlock).toBeUndefined();
                } finally {
                    await cleanup();
                }
            });

            it('client with experimental extension entry returns lean nowline.preview JSON', async () => {
                const ui = await connectEra(era, {
                    server: { allowedRoot: tmpDir },
                    capabilities: {
                        experimental: {
                            [MCP_UI_EXTENSION]: { mimeTypes: ['text/html;profile=mcp-app'] },
                        },
                    },
                });
                const uiClient = ui.client;
                try {
                    const result = await uiClient.callTool({
                        name: 'render_roadmap',
                        arguments: { source: MINIMAL, format: 'svg', now: '2025-01-15' },
                    });
                    expect(result.isError).toBeFalsy();
                    const previewBlock = result.content.find(
                        (c) =>
                            c.type === 'text' &&
                            'text' in c &&
                            c.text.includes('"kind":"nowline.preview"'),
                    );
                    expect(previewBlock).toBeDefined();
                    const svgBlock = result.content.find(
                        (c) =>
                            c.type === 'text' &&
                            'text' in c &&
                            c.text.trimStart().startsWith('<svg'),
                    );
                    expect(svgBlock).toBeUndefined();
                } finally {
                    await ui.close();
                }
            });

            it('carries the date a timezone resolved to, since the preview cannot read the zone', async () => {
                const { client: uiClient, cleanup } = await connectUiClient({
                    [MCP_UI_EXTENSION]: { mimeTypes: ['text/html;profile=mcp-app'] },
                });
                // Today in +14:00, read before and after the call so a midnight in
                // that zone between the two can't fail the test.
                const dateIn14 = () =>
                    new Date(Date.now() + 14 * 3_600_000).toISOString().slice(0, 10);
                try {
                    const before = dateIn14();
                    const zoned = await uiClient.callTool({
                        name: 'render_roadmap',
                        arguments: { source: MINIMAL, format: 'svg', timezone: '+14:00' },
                    });
                    const after = dateIn14();
                    const plain = await uiClient.callTool({
                        name: 'render_roadmap',
                        arguments: { source: MINIMAL, format: 'svg' },
                    });
                    const previewNow = (result: typeof zoned) => {
                        const block = result.content.find(
                            (c) =>
                                c.type === 'text' &&
                                'text' in c &&
                                c.text.includes('"kind":"nowline.preview"'),
                        ) as { type: 'text'; text: string };
                        return (JSON.parse(block.text) as { now?: string }).now;
                    };
                    expect([before, after]).toContain(previewNow(zoned));
                    // No timezone: the preview keeps drawing today in the viewer's zone.
                    expect(previewNow(plain)).toBeUndefined();
                } finally {
                    await cleanup();
                }
            });

            it('parsePreviewFromArguments waits for the result when only a timezone is given', () => {
                expect(
                    parsePreviewFromArguments({ source: MINIMAL, timezone: '+14:00' }),
                ).toBeUndefined();
                expect(
                    parsePreviewFromArguments({
                        source: MINIMAL,
                        timezone: '+14:00',
                        now: '2025-01-15',
                    })?.now,
                ).toBe('2025-01-15');
            });
        });
    });
}

// ---- preview widget payload extraction (ontoolinput + ontoolresult) ---------

// The in-chat widget paints from two ext-apps signals: the LLM's tool arguments
// (ontoolinput, the fast primary path mirroring the official examples) and the
// server's tool result (ontoolresult, authoritative). These pure helpers back
// both paths; the bug was the widget listening to ontoolresult only.
describe('@nowline/mcp — preview payload extraction', () => {
    it('parsePreviewFromArguments maps inline source + view options', () => {
        const payload = parsePreviewFromArguments({
            source: MINIMAL,
            theme: 'dark',
            now: '2025-01-15',
            width: 1200,
            // extra render-only args the widget ignores
            format: 'svg',
            review: true,
        });
        expect(payload).toEqual({
            source: MINIMAL,
            theme: 'dark',
            now: '2025-01-15',
            width: 1200,
            locale: 'en-US',
        });
    });

    it('parsePreviewFromArguments returns undefined for a path-only call', () => {
        // No inline `source` — the file can't be read in the iframe, so the
        // widget must wait for ontoolresult instead of rendering from input.
        expect(
            parsePreviewFromArguments({ path: 'smoke.nowline', theme: 'light' }),
        ).toBeUndefined();
        expect(parsePreviewFromArguments(undefined)).toBeUndefined();
    });

    it('parsePreviewFromArguments drops mistyped optional fields', () => {
        const payload = parsePreviewFromArguments({
            source: MINIMAL,
            theme: 42,
            width: '1200',
        });
        expect(payload).toEqual({
            source: MINIMAL,
            theme: undefined,
            now: undefined,
            width: undefined,
            locale: 'en-US',
        });
    });

    it('parsePreviewFromContent finds the lean nowline.preview block', () => {
        const lean = JSON.stringify({
            kind: 'nowline.preview',
            source: MINIMAL,
            theme: 'light',
        });
        const payload = parsePreviewFromContent([
            { type: 'text', text: 'These are layout consequences, not errors.' },
            { type: 'text', text: lean },
        ]);
        expect(payload?.kind).toBe('nowline.preview');
        expect(payload?.source).toBe(MINIMAL);
    });

    it('parsePreviewFromContent ignores non-preview and non-JSON blocks', () => {
        expect(parsePreviewFromContent(undefined)).toBeUndefined();
        expect(
            parsePreviewFromContent([
                { type: 'text', text: 'not json' },
                { type: 'text', text: JSON.stringify({ kind: 'something-else', source: 'x' }) },
            ]),
        ).toBeUndefined();
    });
});

// ---- Legacy smoke tests (kept for regression coverage) ----------------------

describe('@nowline/mcp — server creation', () => {
    it('createMcpServer() returns an McpServer instance', () => {
        const server = createMcpServer({ allowedRoot: process.cwd() });
        expect(server).toBeDefined();
        expect(typeof server.connect).toBe('function');
    });
});

describe('@nowline/mcp — resource content (generated)', () => {
    it('REFERENCE_MAN_PAGE is non-empty text', async () => {
        const { REFERENCE_MAN_PAGE } = await import('../src/generated/resources.js');
        expect(typeof REFERENCE_MAN_PAGE).toBe('string');
        expect(REFERENCE_MAN_PAGE.length).toBeGreaterThan(100);
    });

    it('EXAMPLES contains at least one entry with name and content', async () => {
        const { EXAMPLES } = await import('../src/generated/resources.js');
        expect(Array.isArray(EXAMPLES)).toBe(true);
        expect(EXAMPLES.length).toBeGreaterThan(0);
        expect(typeof EXAMPLES[0].name).toBe('string');
        expect(typeof EXAMPLES[0].content).toBe('string');
    });

    it('CONVERSIONS_GUIDE is non-empty text', async () => {
        const { CONVERSIONS_GUIDE } = await import('../src/generated/resources.js');
        expect(typeof CONVERSIONS_GUIDE).toBe('string');
        expect(CONVERSIONS_GUIDE.length).toBeGreaterThan(50);
    });

    // The preview document is stored brotli-compressed (lolay/nowline#363); the
    // served text must be the exact bytes bundle-ui.mjs built, not just valid HTML.
    it('previewHtml() decompresses to the bytes bundle-ui.mjs hashed, once', async () => {
        const { PREVIEW_HTML_BROTLI_BASE64, PREVIEW_HTML_SHA256 } = await import(
            '../src/generated/ui-bundle.js'
        );
        const { previewHtml } = await import('../src/preview-html.js');
        const html = previewHtml();
        expect(createHash('sha256').update(html, 'utf8').digest('hex')).toBe(PREVIEW_HTML_SHA256);
        expect(html.startsWith('<!doctype html>')).toBe(true);
        expect(PREVIEW_HTML_BROTLI_BASE64.length).toBeLessThan(html.length / 2);
        expect(previewHtml()).toBe(html);
    });
});

// ---- skills over MCP: opt-out, one source -----------------------------------

// The skill folder the plugin ships, as { path from the skill's root: bytes }.
function pluginSkillFiles(): Record<string, Buffer> {
    const root = new URL('../../../plugins/nowline/skills/roadmap/', import.meta.url);
    const files: Record<string, Buffer> = {};
    const walk = (dir: URL, prefix: string): void => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            if (entry.isDirectory())
                walk(new URL(`${entry.name}/`, dir), `${prefix}${entry.name}/`);
            else files[`${prefix}${entry.name}`] = readFileSync(new URL(entry.name, dir));
        }
    };
    walk(root, '');
    return files;
}

for (const era of ERAS) {
    describe(`@nowline/mcp — skills: false (protocol ${era})`, () => {
        it('leaves the extension off: no capability, no skills, no skill:// files', async () => {
            const { client, close } = await connectEra(era, { server: { skills: false } });
            try {
                const capabilities =
                    era === '2026'
                        ? client.getDiscoverResult()?.capabilities
                        : client.getServerCapabilities();
                expect(capabilities?.extensions?.[SKILLS_EXTENSION_ID]).toBeUndefined();

                const skills = new SkillsClient(client);
                expect(skills.supported).toBe(false);
                expect((await skills.list()).skills).toEqual([]);
                await expect(
                    client.readResource({ uri: 'skill://roadmap/SKILL.md' }),
                ).rejects.toThrow();
            } finally {
                await close();
            }
        });
    });
}

describe('@nowline/mcp — the served skill has one source', () => {
    it('the generated bundle holds the plugin folder, file for file and byte for byte', async () => {
        const { SKILL_FILES } = await import('../src/generated/skills.js');
        const expected = Object.fromEntries(
            Object.entries(pluginSkillFiles()).map(([rel, bytes]) => [
                `roadmap/${rel}`,
                bytes.toString('utf-8'),
            ]),
        );
        expect(SKILL_FILES).toEqual(expected);
    });

    it('the catalog serves exactly that bundle', async () => {
        const { skillCatalog } = await import('../src/skills.js');
        const { SKILL_FILES } = await import('../src/generated/skills.js');
        const [entry] = skillCatalog.entries;
        expect(skillCatalog.entries).toHaveLength(1);
        expect(entry.uri).toBe('skill://roadmap/SKILL.md');
        expect(entry.resources.map((r) => r.uri).sort()).toEqual(
            Object.keys(SKILL_FILES)
                .map((p) => `skill://${p}`)
                .sort(),
        );
    });
});

// ---- --root expansion (mcpb ${HOME} / ~ / env tokens) -----------------------

// biome-ignore-start lint/suspicious/noTemplateCurlyInString: the inputs are literal, unexpanded .mcpb ${...} tokens
describe('@nowline/mcp — expandRootPath', () => {
    it('expands a literal ${HOME} token (the unexpanded .mcpb default)', async () => {
        const { expandRootPath } = await import('../src/root-path.js');
        const expected = path.join(os.homedir(), 'Downloads');
        expect(expandRootPath('${HOME}/Downloads')).toBe(expected);
    });

    it('expands the mcpb ${DOWNLOADS} special token', async () => {
        const { expandRootPath } = await import('../src/root-path.js');
        expect(expandRootPath('${DOWNLOADS}')).toBe(path.join(os.homedir(), 'Downloads'));
    });

    it('expands a leading ~', async () => {
        const { expandRootPath } = await import('../src/root-path.js');
        expect(expandRootPath('~/roadmaps')).toBe(path.join(os.homedir(), 'roadmaps'));
    });

    it('expands generic environment variables', async () => {
        const { expandRootPath } = await import('../src/root-path.js');
        process.env.NOWLINE_TEST_ROOT = path.join(os.tmpdir(), 'nl-root');
        try {
            expect(expandRootPath('${NOWLINE_TEST_ROOT}/out')).toBe(
                path.resolve(path.join(os.tmpdir(), 'nl-root', 'out')),
            );
        } finally {
            delete process.env.NOWLINE_TEST_ROOT;
        }
    });

    it('returns undefined for undefined or blank input (unset optional field)', async () => {
        const { expandRootPath } = await import('../src/root-path.js');
        expect(expandRootPath(undefined)).toBeUndefined();
        expect(expandRootPath('')).toBeUndefined();
        expect(expandRootPath('   ')).toBeUndefined();
    });

    it('returns an absolute path unchanged (resolved)', async () => {
        const { expandRootPath } = await import('../src/root-path.js');
        const abs = path.join(os.tmpdir(), 'nowline-abs-root');
        expect(expandRootPath(abs)).toBe(path.resolve(abs));
    });

    it('leaves unknown tokens intact rather than dropping them', async () => {
        const { expandRootPath } = await import('../src/root-path.js');
        delete process.env.NOWLINE_DEFINITELY_UNSET;
        const result = expandRootPath('${NOWLINE_DEFINITELY_UNSET}/x');
        expect(result).toContain('${NOWLINE_DEFINITELY_UNSET}');
    });
});
// biome-ignore-end lint/suspicious/noTemplateCurlyInString: end of literal-token tests
