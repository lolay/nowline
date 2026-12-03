// Folder lint for the plugin's Agent Skill (specs/agent-skill.md § Testing).
//
// The skill ships as plain files in plugins/nowline/skills/roadmap/ and is
// loaded by hosts that scan it before they trust it. Claude Code rejects a
// skill that is too big or holds anything but text, and asks the user to
// approve one that grants permissions, so this lint keeps the folder inside
// those limits. It runs against the real folder and, first, against a
// deliberately broken one, so a lint that passes everything can't go green.

import {
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..', '..');
const SKILL_DIR = path.join(REPO_ROOT, 'plugins', 'nowline', 'skills', 'roadmap');

const KB = 1024;
const MAX_FILE_BYTES = 100 * KB;
const MAX_TOTAL_BYTES = 400 * KB;
const MAX_SKILL_MD_BYTES = 5 * KB;
const MAX_DESCRIPTION_CHARS = 1024;

interface SkillFile {
    /** Path relative to the skill folder, always with `/`. */
    rel: string;
    bytes: Buffer;
    isLink: boolean;
}

function collect(dir: string, base = dir): SkillFile[] {
    const files: SkillFile[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        const rel = path.relative(base, full).split(path.sep).join('/');
        if (entry.isSymbolicLink()) {
            // Reported, never followed: a link to a directory would throw on read.
            files.push({ rel, bytes: Buffer.alloc(0), isLink: true });
        } else if (entry.isDirectory()) {
            files.push(...collect(full, base));
        } else {
            files.push({
                rel,
                bytes: readFileSync(full),
                isLink: entry.isSymbolicLink(),
            });
        }
    }
    return files;
}

function isText(bytes: Buffer): boolean {
    if (bytes.includes(0)) return false;
    try {
        new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        return true;
    } catch {
        return false;
    }
}

/** Top-level `key: value` pairs of the leading `---` block; single-line scalars only. */
function parseFrontmatter(text: string): Map<string, string> | undefined {
    const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
    if (!match) return undefined;
    const fields = new Map<string, string>();
    for (const line of match[1].split(/\r?\n/)) {
        const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
        if (kv) fields.set(kv[1], kv[2].replace(/^(["'])(.*)\1$/, '$2'));
    }
    return fields;
}

/** Every way the folder breaks the spec's limits; empty when it passes. */
function lintSkillFolder(dir: string): string[] {
    const problems: string[] = [];
    const files = collect(dir);
    const skillMd = files.find((f) => f.rel === 'SKILL.md');

    if (!skillMd) {
        problems.push('SKILL.md is missing');
    } else {
        if (skillMd.bytes.length > MAX_SKILL_MD_BYTES) {
            problems.push(`SKILL.md is ${skillMd.bytes.length} bytes, over ${MAX_SKILL_MD_BYTES}`);
        }
        const fields = parseFrontmatter(skillMd.bytes.toString('utf8'));
        if (!fields) {
            problems.push('SKILL.md has no frontmatter');
        } else {
            const name = fields.get('name');
            if (name !== path.basename(dir)) {
                problems.push(
                    `name "${name}" must equal the directory name "${path.basename(dir)}"`,
                );
            }
            const description = fields.get('description') ?? '';
            if (description.length === 0 || /^[>|]/.test(description)) {
                problems.push('description must be a non-empty single-line value');
            }
            if (description.length > MAX_DESCRIPTION_CHARS) {
                problems.push(
                    `description is ${description.length} characters, over ${MAX_DESCRIPTION_CHARS}`,
                );
            }
            if (fields.has('allowed-tools')) {
                problems.push('allowed-tools must not be set: it makes hosts ask for approval');
            }
        }
    }

    let total = 0;
    for (const file of files) {
        total += file.bytes.length;
        if (file.isLink) problems.push(`${file.rel} is a symlink`);
        if (!isText(file.bytes)) problems.push(`${file.rel} is not UTF-8 text`);
        if (file.bytes.length > MAX_FILE_BYTES) {
            problems.push(`${file.rel} is ${file.bytes.length} bytes, over ${MAX_FILE_BYTES}`);
        }
    }
    if (total > MAX_TOTAL_BYTES) {
        problems.push(`the folder is ${total} bytes, over ${MAX_TOTAL_BYTES}`);
    }
    return problems;
}

/**
 * Whether this OS lets an unprivileged process create a file symlink. Windows
 * refuses without Developer Mode; directory junctions need no privilege.
 */
function canSymlinkFiles(): boolean {
    const dir = mkdtempSync(path.join(tmpdir(), 'nowline-skill-symprobe-'));
    try {
        writeFileSync(path.join(dir, 'target'), '');
        symlinkSync(path.join(dir, 'target'), path.join(dir, 'link'));
        return true;
    } catch {
        return false;
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}
const FILE_SYMLINKS = canSymlinkFiles();

describe('the lint itself', () => {
    const scratch = mkdtempSync(path.join(tmpdir(), 'nowline-skill-lint-'));
    afterAll(() => rmSync(scratch, { recursive: true, force: true }));

    function skill(name: string, files: Record<string, string | Buffer>): string {
        const dir = path.join(scratch, name);
        for (const [rel, content] of Object.entries(files)) {
            mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
            writeFileSync(path.join(dir, rel), content);
        }
        return dir;
    }
    const front = (fields: string) => `---\n${fields}\n---\n\nBody.\n`;

    it('accepts a minimal valid skill', () => {
        const dir = skill('good', { 'SKILL.md': front('name: good\ndescription: Does a thing.') });
        expect(lintSkillFolder(dir)).toEqual([]);
    });

    it('fails a folder that breaks every rule', () => {
        const dir = skill('broken', {
            'SKILL.md':
                front(`name: other\ndescription: ${'x'.repeat(1025)}\nallowed-tools: Bash`) +
                'y'.repeat(6 * KB),
            'scripts/run.bin': Buffer.from([0, 1, 2, 255, 254]),
            'references/big.md': 'z'.repeat(101 * KB),
        });
        const problems = lintSkillFolder(dir).join('\n');
        expect(problems).toContain('name "other" must equal the directory name "broken"');
        expect(problems).toContain('description is 1025 characters');
        expect(problems).toContain('allowed-tools must not be set');
        expect(problems).toContain('SKILL.md is');
        expect(problems).toContain('scripts/run.bin is not UTF-8 text');
        expect(problems).toContain('references/big.md is');
    });

    it('fails a folder over the total size limit', () => {
        const files: Record<string, string> = {
            'SKILL.md': front('name: heavy\ndescription: Heavy.'),
        };
        for (let i = 0; i < 5; i++) files[`references/part-${i}.md`] = 'a'.repeat(90 * KB);
        expect(lintSkillFolder(skill('heavy', files)).join('\n')).toContain('the folder is');
    });

    it('accepts frontmatter that ends the file', () => {
        const dir = skill('tight', { 'SKILL.md': '---\nname: tight\ndescription: Tight.\n---' });
        expect(lintSkillFolder(dir)).toEqual([]);
    });

    it('fails a link to a directory without reading through it', () => {
        const dir = skill('dirlinked', {
            'SKILL.md': front('name: dirlinked\ndescription: Linked.'),
            'real/notes.md': 'text',
        });
        symlinkSync(path.join(dir, 'real'), path.join(dir, 'alias'), 'junction');
        expect(lintSkillFolder(dir)).toContain('alias is a symlink');
    });

    it.skipIf(!FILE_SYMLINKS)('fails a link to a file', () => {
        const dir = skill('filelinked', {
            'SKILL.md': front('name: filelinked\ndescription: Linked.'),
            'target.md': 'text',
        });
        symlinkSync(path.join(dir, 'target.md'), path.join(dir, 'link.md'));
        expect(lintSkillFolder(dir)).toContain('link.md is a symlink');
    });

    it('fails a folder with no SKILL.md or no frontmatter', () => {
        expect(lintSkillFolder(skill('empty', { 'notes.md': 'hi' }))).toContain(
            'SKILL.md is missing',
        );
        expect(lintSkillFolder(skill('bare', { 'SKILL.md': 'No frontmatter.' }))).toContain(
            'SKILL.md has no frontmatter',
        );
    });
});

describe('plugins/nowline/skills/roadmap', () => {
    it('passes the folder lint', () => {
        expect(lintSkillFolder(SKILL_DIR)).toEqual([]);
    });

    it('ships the conversion guide, and every reference SKILL.md names exists', () => {
        const rels = collect(SKILL_DIR).map((f) => f.rel);
        expect(rels).toContain('references/conversions.md');
        const body = readFileSync(path.join(SKILL_DIR, 'SKILL.md'), 'utf8');
        const named = body.match(/references\/[\w.-]+/g) ?? [];
        expect(named).toContain('references/conversions.md');
        for (const rel of named) expect(rels, rel).toContain(rel);
    });
});
