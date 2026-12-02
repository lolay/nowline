import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import * as core from '@actions/core';
import fastGlob from 'fast-glob';

import { ensureCli, type RenderOptions } from './cli.js';
import { type ActionInputs, type RunResult, renderOptions } from './inputs.js';
import { applyEdits, type BlockEdit } from './markdown-edit.js';
import { type ScannedBlock, scanMarkdown } from './markdown-scan.js';
import { renderIfChanged } from './render-if-changed.js';

const DEFAULT_GLOB_IGNORE = ['**/node_modules/**', '**/.git/**'];

export async function runMarkdownMode(inputs: ActionInputs): Promise<RunResult> {
    await ensureCli(inputs.cliVersion);

    const repoRoot = process.cwd();
    const outputDir = path.resolve(repoRoot, inputs.outputDir);
    await fs.mkdir(outputDir, { recursive: true });

    const markdownFiles = await fastGlob(inputs.files, {
        cwd: repoRoot,
        ignore: DEFAULT_GLOB_IGNORE,
        onlyFiles: true,
        absolute: true,
    });

    if (markdownFiles.length === 0) {
        core.warning(`no markdown files matched "${inputs.files}"`);
        return { rendered: 0, failed: 0, changedFiles: [] };
    }

    let rendered = 0;
    let failed = 0;
    const changedFiles: string[] = [];

    for (const mdPath of markdownFiles) {
        const fileResult = await processMarkdownFile({
            mdPath,
            outputDir,
            options: renderOptions(inputs),
        });
        rendered += fileResult.rendered;
        failed += fileResult.failed;
        for (const changedPath of fileResult.changedPaths) {
            changedFiles.push(toPosixRelative(repoRoot, changedPath));
        }
        if (fileResult.markdownChanged) {
            changedFiles.push(toPosixRelative(repoRoot, mdPath));
        }
    }

    return { rendered, failed, changedFiles };
}

/**
 * Compute a repo-relative path with forward slashes regardless of host OS.
 *
 * The `changed-files` action output feeds downstream commit actions
 * (`stefanzweifel/git-auto-commit-action`, `peter-evans/create-pull-request`)
 * and `git diff --exit-code` checks. Git tracks paths with forward slashes
 * everywhere, so emitting OS-native separators on Windows runners breaks
 * the chain silently — the downstream action's glob match against
 * `.nowline\foo.svg` won't see git's `.nowline/foo.svg` entry.
 */
function toPosixRelative(from: string, to: string): string {
    return path.relative(from, to).split(path.sep).join('/');
}

interface FileResult {
    rendered: number;
    failed: number;
    markdownChanged: boolean;
    /** Rendered images whose bytes differ from what was on disk. */
    changedPaths: string[];
}

interface ProcessMarkdownFileArgs {
    mdPath: string;
    outputDir: string;
    options: RenderOptions;
}

async function processMarkdownFile(args: ProcessMarkdownFileArgs): Promise<FileResult> {
    const { mdPath, outputDir, options } = args;
    const source = await fs.readFile(mdPath, 'utf-8');
    const { blocks } = scanMarkdown(source);

    if (blocks.length === 0) {
        return { rendered: 0, failed: 0, markdownChanged: false, changedPaths: [] };
    }

    core.info(
        `scanning ${path.relative(process.cwd(), mdPath)} (${blocks.length} block${blocks.length === 1 ? '' : 's'})`,
    );

    const successful: BlockEdit[] = [];
    const changedPaths: string[] = [];
    let rendered = 0;
    let failed = 0;

    for (const block of blocks) {
        const outPath = path.join(outputDir, `nowline-${block.slug}.${options.format}`);
        const outcome = await renderBlock({
            block,
            outPath,
            baseDir: path.dirname(mdPath),
            options,
        });
        if (outcome !== 'failed') {
            rendered += 1;
            if (outcome === 'changed') {
                changedPaths.push(outPath);
            }
            successful.push({
                block,
                imagePath: relativeImagePath(mdPath, outPath),
            });
        } else {
            failed += 1;
        }
    }

    if (successful.length === 0) {
        return { rendered, failed, markdownChanged: false, changedPaths };
    }

    const updated = applyEdits(source, successful);
    if (updated === source) {
        return { rendered, failed, markdownChanged: false, changedPaths };
    }

    await fs.writeFile(mdPath, updated, 'utf-8');
    return { rendered, failed, markdownChanged: true, changedPaths };
}

type RenderOutcome = 'changed' | 'unchanged' | 'failed';

interface RenderBlockArgs {
    block: ScannedBlock;
    outPath: string;
    /** The markdown file's directory: the block renders as if it sat there. */
    baseDir: string;
    options: RenderOptions;
}

/**
 * Pipe the block to the CLI on stdin, run from the markdown file's directory.
 * For a stdin input the CLI takes that working directory as the base for
 * `.nowlinerc`, relative `include`s and `logo:` paths, so a block resolves
 * them exactly as a `.nowline` file beside the markdown would. Nothing is
 * written next to the markdown file.
 */
async function renderBlock(args: RenderBlockArgs): Promise<RenderOutcome> {
    try {
        const changed = await renderIfChanged({
            ...args.options,
            input: '-',
            stdin: args.block.source,
            cwd: args.baseDir,
            output: args.outPath,
        });
        return changed ? 'changed' : 'unchanged';
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        core.error(`failed to render block ${args.block.slug}: ${message}`);
        return 'failed';
    }
}

/**
 * Markdown-image-link-relative path from the .md file to the rendered
 * image. Image-link paths use forward slashes regardless of host OS.
 */
function relativeImagePath(mdPath: string, outPath: string): string {
    return toPosixRelative(path.dirname(mdPath), outPath);
}
