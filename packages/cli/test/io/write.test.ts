import { PassThrough, Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { CliError, ExitCode } from '../../src/io/exit-codes.js';
import { writeAndFlush } from '../../src/io/stdio.js';
import { writeOutput } from '../../src/io/write.js';

function errno(code: string): NodeJS.ErrnoException {
    return Object.assign(new Error(`${code}: write failed`), { code });
}

/** A stream whose every write fails with `err`. */
function failingStream(err: Error): Writable {
    const stream = new Writable({
        write(_chunk, _encoding, callback) {
            callback(err);
        },
    });
    stream.on('error', () => {});
    return stream;
}

describe('writeAndFlush', () => {
    it('resolves once the write completes', async () => {
        const stream = new PassThrough();
        await writeAndFlush(stream, 'hello');
        expect(stream.read()?.toString()).toBe('hello');
    });

    it('resolves when the reader closed the pipe (EPIPE, or EOF on Windows)', async () => {
        await expect(writeAndFlush(failingStream(errno('EPIPE')), 'x')).resolves.toBeUndefined();
        await expect(writeAndFlush(failingStream(errno('EOF')), 'x')).resolves.toBeUndefined();
    });

    it('rejects on any other write failure', async () => {
        await expect(writeAndFlush(failingStream(errno('ENOSPC')), 'x')).rejects.toMatchObject({
            code: 'ENOSPC',
        });
    });
});

describe('writeOutput to stdout', () => {
    it('reports a failed stdout write as OutputError', async () => {
        const failure = writeOutput('-', 'data', 'text', {
            stdoutWrite: () => Promise.reject(errno('ENOSPC')),
        });
        await expect(failure).rejects.toBeInstanceOf(CliError);
        await expect(failure).rejects.toMatchObject({
            exitCode: ExitCode.OutputError,
            message: expect.stringMatching(/stdout.*ENOSPC/),
        });
    });
});
