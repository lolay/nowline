import { existsSync, promises as fs } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { packageRoot, runCliBuilt, withTempDir } from '../helpers.js';

const distEntry = path.join(packageRoot, 'dist', 'index.js');
const hasBuild = existsSync(distEntry);
const describeBuilt = hasBuild ? describe : describe.skip;

function bigRoadmap(items: number): string {
    const lines = ['nowline v1', '', 'roadmap r "Repro" start:2026-01-05', '', 'swimlane s'];
    for (let i = 1; i <= items; i += 1) {
        lines.push(`  item i${i} "Item ${i}" duration:1w`);
    }
    return `${lines.join('\n')}\n`;
}

describeBuilt('CLI stdout through a pipe (#376)', () => {
    it('writes past a pipe buffer and matches the file output', async () => {
        await withTempDir(async (dir) => {
            const inputPath = path.join(dir, 'big.nowline');
            await fs.writeFile(inputPath, bigRoadmap(300));

            const piped = await runCliBuilt([inputPath, '-f', 'json', '-o', '-'], { cwd: dir });
            expect(piped.exitCode).toBe(0);
            expect(piped.stdoutBytes.length).toBeGreaterThan(64 * 1024);
            expect(() => JSON.parse(piped.stdout)).not.toThrow();

            const toFile = path.join(dir, 'file.json');
            const written = await runCliBuilt([inputPath, '-f', 'json', '-o', toFile], {
                cwd: dir,
            });
            expect(written.exitCode).toBe(0);

            const onDisk = await fs.readFile(toFile);
            const trimmed =
                piped.stdoutBytes.at(-1) === 0x0a
                    ? piped.stdoutBytes.subarray(0, -1)
                    : piped.stdoutBytes;
            expect(trimmed.equals(onDisk)).toBe(true);
        });
    });
});
