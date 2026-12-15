// A just-enough XML well-formedness check for the parts the exporter writes:
// tags nest and close, attributes are quoted, and no bare `&` or `<` appears
// in text or attribute values. It is not a parser; LibreOffice is the real one.

export function assertWellFormed(xml: string, label = 'xml'): void {
    const stack: string[] = [];
    const tag = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+="[^"<]*")*)\s*(\/?)>/y;
    let i = xml.startsWith('<?xml') ? xml.indexOf('?>') + 2 : 0;
    while (i < xml.length) {
        if (xml[i] === '<') {
            tag.lastIndex = i;
            const m = tag.exec(xml);
            if (!m) throw new Error(`${label}: bad tag at ${i}: ${xml.slice(i, i + 80)}`);
            const [whole, close, name, attrs, self] = m;
            for (const value of attrs.matchAll(/="([^"]*)"/g)) assertEscaped(value[1], label);
            if (close) {
                if (stack.pop() !== name)
                    throw new Error(`${label}: unexpected </${name}> at ${i}`);
            } else if (!self) {
                stack.push(name);
            }
            i += whole.length;
        } else {
            const end = xml.indexOf('<', i);
            assertEscaped(xml.slice(i, end < 0 ? xml.length : end), label);
            i = end < 0 ? xml.length : end;
        }
    }
    if (stack.length > 0) throw new Error(`${label}: unclosed <${stack[stack.length - 1]}>`);
}

function assertEscaped(text: string, label: string): void {
    if (/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/.test(text)) {
        throw new Error(`${label}: bare & in "${text.slice(0, 60)}"`);
    }
    if (text.includes('<')) throw new Error(`${label}: bare < in "${text.slice(0, 60)}"`);
}
