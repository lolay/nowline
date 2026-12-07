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

    it.each([
        ['EPIPE', 'the usual broken pipe'],
        ['ENOTCONN', 'macOS, reader closed a socket-backed stdout mid-write'],
        ['ECONNRESET', 'a socket peer closed with unread data'],
        ['EOF', 'Windows'],
    ])('resolves when the reader closed the pipe (%s: %s)', async (code) => {
        await expect(writeAndFlush(failingStream(errno(code)), 'x')).resolves.toBeUndefined();
    });

    it.each(['ENOSPC', 'EIO', 'EBADF', 'ERR_STREAM_DESTROYED'])(
        'rejects on a genuine write failure (%s)',
        async (code) => {
            await expect(writeAndFlush(failingStream(errno(code)), 'x')).rejects.toMatchObject({
                code,
            });
        },
    );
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
