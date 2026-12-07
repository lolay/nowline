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
 * A failed write (the reader closed early, as in `| head`) resolves too:
 * there is nothing left to wait for, and the reader chose to stop.
 */
export function writeAndFlush(
    stream: NodeJS.WritableStream,
    chunk: string | Uint8Array,
): Promise<void> {
    return new Promise((resolve) => {
        stream.write(chunk, () => resolve());
    });
}
