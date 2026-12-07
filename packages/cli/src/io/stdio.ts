/**
 * Error codes for a reader that went away (`| head` closing the pipe early).
 *
 * - `EPIPE`: the usual code, from Linux and macOS alike.
 * - `ENOTCONN`: macOS reports this, not EPIPE, when the reader closes a
 *   socket-backed stdout (a parent spawning the CLI with `stdio: 'pipe'`) in
 *   the middle of a write. Seen in about 1 early close in 20 on macOS CI.
 * - `ECONNRESET`: a socket peer that closed with unread data reports a reset.
 *   Not seen in CI; included because it is the same event on a socket.
 * - `EOF`: Windows reports some broken pipes this way.
 *
 * Codes that mean the destination itself failed (`ENOSPC`, `EIO`) stay out.
 */
const READER_GONE = new Set(['EPIPE', 'ENOTCONN', 'ECONNRESET', 'EOF']);

/** True when a write failed only because the reader closed the pipe. */
export function isReaderGone(err: unknown): boolean {
    return READER_GONE.has((err as NodeJS.ErrnoException | null)?.code ?? '');
}

/**
 * Writes `chunk` to `stream` and resolves once that write has completed.
 *
 * Writes to a pipe complete asynchronously, and the entry point calls
 * `process.exit` as soon as a command returns, which drops anything still
 * queued past the pipe buffer (64 KiB on Linux). Await this for any output
 * that can be large. It waits on the write's own callback because that is the
 * one signal both Node and the Bun-compiled binary honor: Bun completes an
 * empty write at once and reports no pending bytes or `drain`.
 *
 * Resolves when the reader closed early: there is nothing left to wait for,
 * and the reader chose to stop. Rejects on any other write failure (a full
 * disk, an I/O error), so the caller can report it.
 */
export function writeAndFlush(
    stream: NodeJS.WritableStream,
    chunk: string | Uint8Array,
): Promise<void> {
    return new Promise((resolve, reject) => {
        stream.write(chunk, (err) => {
            if (err && !isReaderGone(err)) reject(err);
            else resolve();
        });
    });
}
