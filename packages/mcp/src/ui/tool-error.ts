// The words for a failed tool call, for the line the strip shows beside Download. The server's
// errors are pretty-printed JSON envelopes (`{ ok: false, error: { code, message } }` for a tool
// error, `{ ok: false, path, diagnostics }` for a roadmap that doesn't validate), so the text a
// person reads is inside the envelope, not the text itself.

/** The message an error result's text carries: `error.message`, else the first error diagnostic's. */
export function toolErrorMessage(text: string): string {
    const raw = text.replace(/\s+/g, ' ').trim();
    let parsed: unknown;
    try {
        parsed = JSON.parse(text);
    } catch {
        return raw;
    }
    if (typeof parsed !== 'object' || parsed === null) return raw;
    const { error, diagnostics } = parsed as { error?: unknown; diagnostics?: unknown };
    const direct = (error as { message?: unknown } | null | undefined)?.message;
    if (typeof direct === 'string' && direct.trim() !== '')
        return direct.replace(/\s+/g, ' ').trim();
    if (Array.isArray(diagnostics)) {
        const first = diagnostics.find(
            (d) => (d as { severity?: unknown } | null)?.severity === 'error',
        ) as { message?: unknown } | undefined;
        if (typeof first?.message === 'string' && first.message.trim() !== '') {
            return first.message.replace(/\s+/g, ' ').trim();
        }
    }
    return raw;
}
