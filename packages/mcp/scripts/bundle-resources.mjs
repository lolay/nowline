#!/usr/bin/env node
// Bundle the nowline://reference (man page) and nowline://examples resources
// into src/generated/resources.ts so they are available at runtime without
// any additional file I/O.  Runs as the prebuild step.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const packageRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(packageRoot, '..', '..');
const outDir = path.join(packageRoot, 'src', 'generated');

mkdirSync(outDir, { recursive: true });

// ---- nowline://reference — DSL man page ------------------------------------

const manPage = readFileSync(path.join(repoRoot, 'packages', 'cli', 'man', 'nowline.5'), 'utf-8');

// ---- nowline://examples — canonical example roadmaps -----------------------

const examplesDir = path.join(repoRoot, 'examples');
const exampleFiles = readdirSync(examplesDir)
    .filter((f) => f.endsWith('.nowline'))
    .sort();

/** @type {Array<{name: string, content: string}>} */
const examples = exampleFiles.map((f) => ({
    name: f,
    content: readFileSync(path.join(examplesDir, f), 'utf-8'),
}));

// ---- nowline://conversions — LLM-mediated conversion guide ----------------

// The guide lives in the plugin's skill folder, its single source
// (specs/agent-skill.md § Contents).

const conversionsGuide = readFileSync(
    path.join(repoRoot, 'plugins', 'nowline', 'skills', 'roadmap', 'references', 'conversions.md'),
    'utf-8',
);

// ---- skill:// catalog — the plugin's roadmap skill -------------------------

// Every file under the skill folder, keyed by its path from the skills
// directory (`roadmap/SKILL.md`), so the server serves the same bytes the
// plugin ships (specs/agent-skill.md § Skill over MCP). Text only: the Agent
// Skills limits and the folder lint in packages/integration-tests keep the
// folder that way, and a NUL byte here means someone added a binary.

const skillsDir = path.join(repoRoot, 'plugins', 'nowline', 'skills');

/** @type {Record<string, string>} */
const skillFiles = {};
/** @param {string} dir  @param {string} prefix */
function collectSkillFiles(dir, prefix) {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
        a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
    )) {
        const rel = `${prefix}${entry.name}`;
        if (entry.isDirectory()) {
            collectSkillFiles(path.join(dir, entry.name), `${rel}/`);
        } else if (entry.isFile()) {
            const text = readFileSync(path.join(dir, entry.name), 'utf-8');
            if (text.includes('\0')) {
                throw new Error(
                    `bundle-resources: ${rel} is not a text file (skills are text only)`,
                );
            }
            skillFiles[rel] = text;
        } else {
            throw new Error(`bundle-resources: ${rel} is not a regular file or directory`);
        }
    }
}
collectSkillFiles(skillsDir, '');

// ---- Emit ------------------------------------------------------------------

const lines = [
    '// GENERATED — do not edit. Re-run `pnpm --filter @nowline/mcp build` to regenerate.',
    '//',
    '// Sources:',
    '//   packages/cli/man/nowline.5          → REFERENCE_MAN_PAGE',
    '//   examples/*.nowline                  → EXAMPLES',
    '//   plugins/nowline/skills/roadmap/references/conversions.md → CONVERSIONS_GUIDE',
    '// (the skill folder itself is bundled separately, into skills.ts)',
    '',
    '/** Full text of the nowline.5 DSL man page. Serves as the `nowline://reference` resource. */',
    `export const REFERENCE_MAN_PAGE: string = ${JSON.stringify(manPage)};`,
    '',
    'export interface ExampleFile {',
    '    name: string;',
    '    content: string;',
    '}',
    '',
    '/** Canonical example .nowline files bundled as the `nowline://examples` resource. */',
    `export const EXAMPLES: ExampleFile[] = ${JSON.stringify(examples, null, 4)};`,
    '',
    '/** LLM-mediated conversion guide. Serves as the `nowline://conversions` resource. */',
    `export const CONVERSIONS_GUIDE: string = ${JSON.stringify(conversionsGuide)};`,
];

const outPath = path.join(outDir, 'resources.ts');
writeFileSync(outPath, `${lines.join('\n')}\n`);
console.log(
    `bundled ${examples.length} examples + man page + conversions guide → src/generated/resources.ts`,
);

writeFileSync(
    path.join(outDir, 'skills.ts'),
    [
        '// GENERATED — do not edit. Re-run `pnpm --filter @nowline/mcp build` to regenerate.',
        '// Source: plugins/nowline/skills/** (specs/agent-skill.md § Skill over MCP).',
        '',
        '/** Every file of the bundled skills, keyed by path from the skills directory. */',
        `export const SKILL_FILES: Record<string, string> = ${JSON.stringify(skillFiles, null, 4)};`,
        '',
    ].join('\n'),
);
console.log(`bundled ${Object.keys(skillFiles).length} skill files → src/generated/skills.ts`);

// ---- Package version -------------------------------------------------------
// Baked in rather than read from package.json at runtime: `bun build --compile`
// embeds the CLI (and this package with it) without its package.json.

const pkg = JSON.parse(readFileSync(path.join(packageRoot, 'package.json'), 'utf-8'));
writeFileSync(
    path.join(outDir, 'version.ts'),
    [
        '// GENERATED — do not edit. Re-run `pnpm --filter @nowline/mcp build` to regenerate.',
        '// Source: packages/mcp/package.json "version".',
        '',
        '/** The @nowline/mcp package version, reported as the MCP `serverInfo.version`. */',
        `export const MCP_VERSION: string = ${JSON.stringify(pkg.version)};`,
        '',
    ].join('\n'),
);
