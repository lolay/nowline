// A small XML parser for the renderer's own SVG output.
//
// The renderer's sanitizer tokenizer (`packages/renderer/src/svg/sanitize.ts`)
// is private to it and exporting it would widen the renderer's public API, so
// this is its own. It understands what a well-formed SVG produces: elements,
// quoted attributes, text, comments, CDATA, a declaration and a doctype. It is
// not a validating XML parser (no DTD, no namespaces: a prefix stays part of
// the name) and it never throws on a stray close tag.

export interface SvgElement {
    name: string;
    attrs: Record<string, string>;
    children: SvgNode[];
}

/** An element, or a text node (entities decoded). */
export type SvgNode = SvgElement | string;

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
};

export function decodeEntities(text: string): string {
    if (!text.includes('&')) return text;
    return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (whole, body: string) => {
        if (body[0] === '#') {
            const code =
                body[1] === 'x' || body[1] === 'X'
                    ? Number.parseInt(body.slice(2), 16)
                    : Number.parseInt(body.slice(1), 10);
            return Number.isInteger(code) && code >= 0 && code <= 0x10ffff
                ? String.fromCodePoint(code)
                : whole;
        }
        return NAMED_ENTITIES[body] ?? whole;
    });
}

const WHITESPACE = /\s/;

/** Index of the `>` that ends the tag opened at `start`, skipping quoted values; -1 if none. */
function findTagEnd(src: string, start: number): number {
    let quote: string | null = null;
    for (let i = start + 1; i < src.length; i++) {
        const ch = src[i];
        if (quote) {
            if (ch === quote) quote = null;
        } else if (ch === '"' || ch === "'") {
            quote = ch;
        } else if (ch === '>') {
            return i;
        }
    }
    return -1;
}

function parseTagBody(body: string): { name: string; attrs: Record<string, string> } {
    let i = 0;
    const n = body.length;
    while (i < n && WHITESPACE.test(body[i])) i++;
    const nameStart = i;
    while (i < n && !WHITESPACE.test(body[i])) i++;
    const name = body.slice(nameStart, i);
    const attrs: Record<string, string> = {};
    while (i < n) {
        while (i < n && WHITESPACE.test(body[i])) i++;
        if (i >= n) break;
        const keyStart = i;
        while (i < n && body[i] !== '=' && !WHITESPACE.test(body[i])) i++;
        const key = body.slice(keyStart, i);
        while (i < n && WHITESPACE.test(body[i])) i++;
        if (body[i] !== '=') {
            if (key) attrs[key] = '';
            continue;
        }
        i++;
        while (i < n && WHITESPACE.test(body[i])) i++;
        const quote = body[i];
        let value: string;
        if (quote === '"' || quote === "'") {
            const end = body.indexOf(quote, i + 1);
            const stop = end < 0 ? n : end;
            value = body.slice(i + 1, stop);
            i = stop + 1;
        } else {
            const start = i;
            while (i < n && !WHITESPACE.test(body[i])) i++;
            value = body.slice(start, i);
        }
        if (key) attrs[key] = decodeEntities(value);
    }
    return { name, attrs };
}

/** Parse `src` and return its `svg` root element. Throws when there is none. */
export function parseSvg(src: string): SvgElement {
    const holder: SvgElement = { name: '#root', attrs: {}, children: [] };
    const stack: SvgElement[] = [holder];
    const top = (): SvgElement => stack[stack.length - 1];
    let i = 0;
    const n = src.length;
    while (i < n) {
        if (src[i] !== '<') {
            const end = src.indexOf('<', i);
            const stop = end < 0 ? n : end;
            top().children.push(decodeEntities(src.slice(i, stop)));
            i = stop;
        } else if (src.startsWith('<!--', i)) {
            const end = src.indexOf('-->', i + 4);
            i = end < 0 ? n : end + 3;
        } else if (src.startsWith('<![CDATA[', i)) {
            const end = src.indexOf(']]>', i + 9);
            top().children.push(src.slice(i + 9, end < 0 ? n : end));
            i = end < 0 ? n : end + 3;
        } else if (src.startsWith('<?', i)) {
            const end = src.indexOf('?>', i + 2);
            i = end < 0 ? n : end + 2;
        } else if (src.startsWith('<!', i)) {
            const end = src.indexOf('>', i + 2);
            i = end < 0 ? n : end + 1;
        } else if (src[i + 1] === '/') {
            const end = src.indexOf('>', i + 2);
            const name = src.slice(i + 2, end < 0 ? n : end).trim();
            // Pop to the matching open tag; a stray close tag is ignored.
            for (let d = stack.length - 1; d > 0; d--) {
                if (stack[d].name === name) {
                    stack.length = d;
                    break;
                }
            }
            i = end < 0 ? n : end + 1;
        } else {
            const end = findTagEnd(src, i);
            if (end < 0) break;
            let body = src.slice(i + 1, end).trim();
            const selfClosing = body.endsWith('/');
            if (selfClosing) body = body.slice(0, -1);
            const { name, attrs } = parseTagBody(body);
            const el: SvgElement = { name, attrs, children: [] };
            top().children.push(el);
            if (!selfClosing) stack.push(el);
            i = end + 1;
        }
    }
    const root = holder.children.find(
        (c): c is SvgElement => typeof c !== 'string' && c.name === 'svg',
    );
    if (!root) throw new Error('@nowline/export-pptx: the input has no <svg> root element.');
    return root;
}

/** The content size in px: `width`/`height` of the root, else its `viewBox`. */
export function svgContentSize(root: SvgElement): { width: number; height: number } {
    const num = (v: string | undefined): number | undefined => {
        const n = v === undefined ? Number.NaN : Number.parseFloat(v);
        return Number.isFinite(n) && n > 0 ? n : undefined;
    };
    let width = num(root.attrs.width);
    let height = num(root.attrs.height);
    if (width === undefined || height === undefined) {
        const box = parseViewBox(root.attrs.viewBox);
        width ??= box?.width;
        height ??= box?.height;
    }
    if (width === undefined || height === undefined) {
        throw new Error('@nowline/export-pptx: the SVG has no width/height or viewBox.');
    }
    return { width, height };
}

export interface ViewBox {
    x: number;
    y: number;
    width: number;
    height: number;
}

export function parseViewBox(value: string | undefined): ViewBox | undefined {
    if (!value) return undefined;
    const parts = value
        .trim()
        .split(/[\s,]+/)
        .map(Number);
    if (parts.length !== 4 || parts.some((p) => !Number.isFinite(p))) return undefined;
    const [x, y, width, height] = parts;
    return width > 0 && height > 0 ? { x, y, width, height } : undefined;
}
