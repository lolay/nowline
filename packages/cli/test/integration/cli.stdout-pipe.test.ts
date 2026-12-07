import { spawn } from 'node:child_process';
import { existsSync, promises as fs } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { packageRoot, runCliBuilt, withTempDir } from '../helpers.js';

const distEntry = path.join(packageRoot, 'dist', 'index.js');
const describeBuilt = existsSync(distEntry) ? describe : describe.skip;

const PIPE_BUFFER_BYTES = 64 * 1024;

// Enough items that the JSON output is several pipe buffers long.
function bigSource(): string {
    const items = Array.from({ length: 300 }, (_, i) => `  item i${i + 1} "I" duration:1w`);
    return `nowline v1\n\nroadmap r "Repro" start:2026-01-05\n\nswimlane s\n${items.join('\n')}\n`;
}

describeBuilt('-o - into a pipe (requires `pnpm build`)', () => {
    it('writes the whole output before exiting, even to a late reader', async () => {
        await withTempDir(async (dir) => {
            const input = path.join(dir, 'big.nowline');
            await fs.writeFile(input, bigSource());

            const toFile = path.join(dir, 'big.json');
            const fileRun = await runCliBuilt([input, '-f', 'json', '-o', toFile]);
            expect(fileRun.exitCode).toBe(0);
            const expected = await fs.readFile(toFile);
            expect(expected.length).toBeGreaterThan(PIPE_BUFFER_BYTES * 2);

            const piped = await runCliBuilt([input, '-f', 'json', '-o', '-'], {
                stdoutReadDelayMs: 1000,
            });
            expect(piped.exitCode).toBe(0);
            // stdout gains the trailing newline writeOutput adds to text output.
            expect(piped.stdout.trimEnd()).toBe(expected.toString('utf-8').trimEnd());
        });
    }, 30_000);

    it('exits quietly when the reader closes the pipe early', async () => {
        await withTempDir(async (dir) => {
            const input = path.join(dir, 'big.nowline');
            await fs.writeFile(input, bigSource());

            const { exitCode, stderr } = await runEarlyClose(input);

            // The stderr goes in the message so a failure names the error code.
            expect(stderr, `child stderr (exit ${exitCode})`).not.toMatch(/EPIPE/);
            expect(exitCode, `child stderr: ${stderr}`).toBe(0);
        });
    }, 30_000);

    // TEMPORARY DIAGNOSTIC: repeat the race to see which errors fire on macOS.
    it('early close, repeated (diagnostic)', async () => {
        await withTempDir(async (dir) => {
            const input = path.join(dir, 'big.nowline');
            await fs.writeFile(input, bigSource());
            const failures: string[] = [];
            for (let i = 0; i < 50; i++) {
                const { exitCode, stderr } = await runEarlyClose(input);
                if (exitCode !== 0 || stderr !== '')
                    failures.push(`#${i} exit ${exitCode}: ${stderr}`);
            }
            console.log(
                `DIAGNOSTIC early-close failures: ${failures.length}/50\n${failures.join('\n')}`,
            );
            expect(failures).toEqual([]);
        });
    }, 120_000);
});

// Like `| head -c 20`: take the first chunk, then close the pipe.
async function runEarlyClose(input: string): Promise<{ exitCode: number | null; stderr: string }> {
    const child = spawn(process.execPath, [distEntry, input, '-f', 'json', '-o', '-'], {
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', (d: Buffer) => {
        stderr += d.toString('utf-8');
    });
    child.stdout.once('data', () => child.stdout.destroy());
    const exitCode = await new Promise<number | null>((resolve) => {
        child.on('close', resolve);
    });
    return { exitCode, stderr };
}
