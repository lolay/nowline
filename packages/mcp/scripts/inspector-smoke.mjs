#!/usr/bin/env node
// Deterministic cross-process MCP smoke via MCP Inspector CLI.
// Exercises real stdio framing against packages/mcp/dist/index.js.
//
// The render calls pass --advertise-apps so Inspector claims the MCP Apps UI
// capability, and a plain `render_roadmap` takes the apps-host path and returns the
// lean nowline.preview payload instead of inline SVG. Both branches are
// covered below: the default call must hand back the preview payload, and
// `preview: false` must force SVG.
//
// The whole run repeats once per protocol era: `legacy` (the 2025 `initialize`
// handshake) and `modern` (pins 2026-07-28, which fails rather than falling
// back). On `modern` the Apps check also proves the server reads the client's
// capabilities from each request.

import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import expectedToolsJson from './expected-tools.json' with { type: 'json' };
import { runInspectorCli, toolCallContent } from './inspector-cli.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverEntry = path.resolve(__dirname, '../dist/index.js');

const MINIMAL = [
    'nowline v1',
    '',
    'roadmap smoke-test "Smoke Test" start:2025-01-06 scale:1w',
    '',
    'swimlane test-lane "Test Lane"',
    '  item foo "Foo Item" duration:1w',
].join('\n');

const EXPECTED_TOOLS = [...expectedToolsJson.tools, ...expectedToolsJson.deprecatedAliases].sort();

const ERAS = ['legacy', 'modern'];

function main() {
    for (const protocolEra of ERAS) {
        runEra(protocolEra);
    }
}

function runEra(protocolEra) {
    const listOut = runInspectorCli({ serverEntry, protocolEra, method: 'tools/list' });
    const tools = (listOut?.result?.tools ?? listOut?.tools ?? []).map((t) => t.name).sort();
    if (JSON.stringify(tools) !== JSON.stringify(EXPECTED_TOOLS)) {
        throw new Error(
            `tools/list mismatch.\nexpected: ${EXPECTED_TOOLS.join(', ')}\ngot: ${tools.join(', ')}`,
        );
    }

    const validateOut = runInspectorCli({
        serverEntry,
        protocolEra,
        method: 'tools/call',
        toolName: 'validate_roadmap',
        toolArgs: { source: MINIMAL },
    });
    const validateResult = toolCallContent(validateOut);
    const validateText = validateResult.content?.find((c) => c.type === 'text')?.text;
    const validateJson = validateText ? JSON.parse(validateText) : validateResult.structuredContent;
    if (!validateJson?.ok) {
        throw new Error(`validate expected ok=true: ${JSON.stringify(validateJson)}`);
    }

    // Apps-host path: the host-negotiated default returns the preview payload.
    const previewOut = runInspectorCli({
        serverEntry,
        protocolEra,
        method: 'tools/call',
        toolName: 'render_roadmap',
        advertiseApps: true,
        toolArgs: {
            source: MINIMAL,
            format: 'svg',
            now: '2025-01-15',
        },
    });
    const previewResult = toolCallContent(previewOut);
    const previewBlock = previewResult.content?.find(
        (c) => c.type === 'text' && c.text?.trimStart().startsWith('{'),
    );
    const preview = previewBlock ? JSON.parse(previewBlock.text) : undefined;
    if (preview?.kind !== 'nowline.preview' || preview.source !== MINIMAL) {
        throw new Error(
            `render on an apps host did not return the nowline.preview payload: ${JSON.stringify(previewResult.content).slice(0, 500)}`,
        );
    }

    // Explicit opt-out: inline SVG even though the client advertises apps UI.
    const renderOut = runInspectorCli({
        serverEntry,
        protocolEra,
        method: 'tools/call',
        toolName: 'render_roadmap',
        advertiseApps: true,
        toolArgs: {
            source: MINIMAL,
            format: 'svg',
            now: '2025-01-15',
            preview: false,
        },
    });
    const renderResult = toolCallContent(renderOut);
    const svgBlock = renderResult.content?.find(
        (c) => c.type === 'text' && c.text?.trimStart().startsWith('<svg'),
    );
    if (!svgBlock) {
        throw new Error('render with preview=false did not return inline SVG text block');
    }

    // The served skill passes the Inspector's SEP-2640 conformance and digest
    // checks (--verify exits non-zero on a failure; the report is checked too).
    const skillOut = runInspectorCli({
        serverEntry,
        protocolEra,
        method: 'skills/list',
        verify: true,
    });
    const reports = Array.isArray(skillOut) ? skillOut : [skillOut];
    const [report] = reports;
    if (reports.length !== 1 || report?.name !== 'roadmap' || report.outcome !== 'verified') {
        throw new Error(
            `skills/list --verify expected one verified roadmap skill: ${JSON.stringify(skillOut).slice(0, 500)}`,
        );
    }

    console.log(
        `mcp inspector smoke ok (${protocolEra}) — tools/list, validate, render(preview payload), render(svg), skills/list --verify`,
    );
}

main();
