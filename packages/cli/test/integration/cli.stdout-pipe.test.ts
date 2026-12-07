import { spawn } from 'node:child_process';
import { existsSync, promises as fs } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { packageRoot, runCliBuilt, withTempDir } from '../helpers.js';

const distEntry = path.join(packageRoot, 'dist', 'index.js');
const describeBuilt = existsSync(distEntry) ? describe : describe.skip;

const PIPE_BUFFER_BYTES = 64 * 1024;

// Enough items that the JSON output is several pipe buffers long.
function bigSource(count = 300): string {
    const items = Array.from({ length: count }, (_, i) => `  item i${i + 1} "I" duration:1w`);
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

    // TEMPORARY DIAGNOSTIC: repeat the race at several timings to see which
    // errors fire on macOS. Removed before this PR is ready.
    it('early close, repeated (diagnostic)', async () => {
        await withTempDir(async (dir) => {
            const variants = [
                { name: 'first-chunk', items: 300, delayMs: 0 },
                { name: 'first-chunk+5ms', items: 300, delayMs: 5 },
                { name: 'first-chunk+50ms', items: 300, delayMs: 50 },
                { name: 'immediate', items: 300, delayMs: -1 },
                { name: 'big first-chunk', items: 3000, delayMs: 0 },
                { name: 'big first-chunk+20ms', items: 3000, delayMs: 20 },
            ];
            const report: string[] = [];
            let bad = 0;
            for (const v of variants) {
                const input = path.join(dir, `big-${v.items}.nowline`);
                await fs.writeFile(input, bigSource(v.items));
                const counts = new Map<string, number>();
                for (let i = 0; i < 100; i++) {
                    const { exitCode, stderr } = await runEarlyClose(input, v.delayMs);
                    const key = `exit ${exitCode} stderr ${JSON.stringify(stderr.trim())}`;
                    counts.set(key, (counts.get(key) ?? 0) + 1);
                    if (exitCode !== 0 || stderr !== '') bad++;
                }
                report.push(`${v.name}: ${JSON.stringify([...counts])}`);
            }
            console.log(`DIAGNOSTIC early-close (${bad} bad of 600)\n${report.join('\n')}`);
            expect(bad).toBe(0);
        });
    }, 600_000);
});

// Like `| head -c 20`: take the first chunk, then close the pipe. `delayMs`
// waits after the first chunk; -1 closes before any chunk arrives.
async function runEarlyClose(
    input: string,
    delayMs = 0,
): Promise<{ exitCode: number | null; stderr: string }> {
    const child = spawn(process.execPath, [distEntry, input, '-f', 'json', '-o', '-'], {
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', (d: Buffer) => {
        stderr += d.toString('utf-8');
    });
    if (delayMs < 0) setImmediate(() => child.stdout.destroy());
    else child.stdout.once('data', () => setTimeout(() => child.stdout.destroy(), delayMs));
    const exitCode = await new Promise<number | null>((resolve) => {
        child.on('close', resolve);
    });
    return { exitCode, stderr };
}
