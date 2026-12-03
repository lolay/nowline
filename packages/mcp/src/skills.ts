// The skill catalog `@nowline/mcp` serves through the MCP Skills extension
// (io.modelcontextprotocol/skills, SEP-2640): the plugin's `roadmap` skill,
// bundled from plugins/nowline/skills/ at build (scripts/bundle-resources.mjs).
//
// Spec: specs/agent-skill.md § Skill over MCP.

import { memorySkillFiles, SkillsExtension } from '@modelcontextprotocol/server/ext/skills';
import { SKILL_FILES } from './generated/skills.js';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Built once per process and attached to every server: the factories build a
 * server per connection (stdio) or per request (HTTP), and the catalog only
 * holds metadata. The SDK computes each file's digest and size from the
 * bytes served here. `strict` turns a skill the SDK would warn about into an
 * error, so a broken folder fails the first test run, not a user's session.
 *
 * Content changes only with the package version, so shared caches may keep it
 * for a day.
 */
export const skillCatalog = await SkillsExtension.load(memorySkillFiles(SKILL_FILES), {
    cacheHint: { cacheScope: 'public', ttlMs: ONE_DAY_MS },
    strict: true,
});
