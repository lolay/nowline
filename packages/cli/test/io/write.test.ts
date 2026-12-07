import { describe, expect, it } from 'vitest';
import { writeOutput } from '../../src/io/write.js';

describe('writeOutput to stdout', () => {
    it('writes the payload once with a trailing newline', async () => {
        const chunks: string[] = [];
        await writeOutput('-', 'hello', 'text', {
            stdoutWrite: (chunk) => {
                chunks.push(String(chunk));
                return true;
            },
        });
        expect(chunks).toEqual(['hello\n']);
    });

    it('keeps a trailing newline the payload already has', async () => {
        const chunks: string[] = [];
        await writeOutput(undefined, 'hello\n', 'text', {
            stdoutWrite: (chunk) => {
                chunks.push(String(chunk));
                return true;
            },
        });
        expect(chunks).toEqual(['hello\n']);
    });

    it('waits for drain when the write reports backpressure', async () => {
        const order: string[] = [];
        await writeOutput('-', 'x'.repeat(1024), 'text', {
            stdoutWrite: () => {
                order.push('write');
                return false;
            },
            stdoutDrain: async () => {
                order.push('drain');
            },
        });
        expect(order).toEqual(['write', 'drain']);
    });

    it('does not wait for drain when stdout accepted the whole payload', async () => {
        let drained = false;
        await writeOutput('-', 'short', 'text', {
            stdoutWrite: () => true,
            stdoutDrain: async () => {
                drained = true;
            },
        });
        expect(drained).toBe(false);
    });

    it('writes binary payloads without a trailing newline', async () => {
        const chunks: Array<string | Uint8Array> = [];
        const payload = new Uint8Array([1, 2, 3]);
        await writeOutput('-', payload, 'binary', {
            stdoutWrite: (chunk) => {
                chunks.push(chunk);
                return true;
            },
        });
        expect(chunks).toEqual([payload]);
    });

    it('refuses binary output to a terminal', async () => {
        await expect(
            writeOutput('-', new Uint8Array([1]), 'binary', { stdoutIsTTY: true }),
        ).rejects.toMatchObject({
            exitCode: 2,
            message: 'nowline: binary output to terminal refused; use -o <path> or pipe to a file.',
        });
    });
});

describe('writeOutput to a file', () => {
    it('resolves the path against cwd and hands over the bytes unmodified', async () => {
        const calls: Array<[string, string | Uint8Array]> = [];
        await writeOutput('out.json', 'body', 'text', {
            cwd: '/tmp/nowline-cwd',
            writeFile: async (absPath, data) => {
                calls.push([absPath, data]);
            },
        });
        expect(calls).toEqual([['/tmp/nowline-cwd/out.json', 'body']]);
    });

    it('names a missing output directory in the error', async () => {
        await expect(
            writeOutput('missing/out.json', 'body', 'text', {
                cwd: '/tmp/nowline-cwd',
                writeFile: async () => {
                    throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
                },
            }),
        ).rejects.toMatchObject({
            exitCode: 3,
            message: 'Output directory does not exist: missing/out.json',
        });
    });
});
