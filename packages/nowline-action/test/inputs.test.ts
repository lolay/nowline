import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { parseInputs } from '../src/inputs.js';

const INPUT_KEYS = [
    'INPUT_MODE',
    'INPUT_INPUT',
    'INPUT_OUTPUT',
    'INPUT_FILES',
    'INPUT_OUTPUT-DIR',
    'INPUT_FORMAT',
    'INPUT_THEME',
    'INPUT_NON-WORKING',
    'INPUT_NOW',
    'INPUT_ARGS',
    'INPUT_CLI-VERSION',
    'INPUT_CONFIG',
    'INPUT_WIDTH',
    'INPUT_SCALE',
    'INPUT_LOCALE',
    'INPUT_TIMEZONE',
    'INPUT_NO-LINKS',
    'INPUT_STRICT',
    'INPUT_NO-INCLUDES',
    'INPUT_USE-SYSTEM-FONTS',
    'INPUT_HEADLESS',
    'INPUT_ASSET-ROOT',
    'INPUT_INCLUDE-ROOT',
    'INPUT_FONT-SANS',
    'INPUT_FONT-MONO',
    'INPUT_PAGE-SIZE',
    'INPUT_ORIENTATION',
    'INPUT_MARGIN',
    'INPUT_PAGES',
    'INPUT_MIN-TEXT-SIZE',
    'INPUT_START',
    'INPUT_BACKGROUND',
];

function setInputs(values: Record<string, string>): void {
    for (const [key, value] of Object.entries(values)) {
        process.env[`INPUT_${key.toUpperCase()}`] = value;
    }
}

describe('parseInputs', () => {
    beforeEach(() => {
        for (const key of INPUT_KEYS) delete process.env[key];
    });

    afterEach(() => {
        for (const key of INPUT_KEYS) delete process.env[key];
    });

    it('throws when file mode is missing input', () => {
        setInputs({ mode: 'file', output: 'roadmap.svg' });
        expect(() => parseInputs()).toThrow(/"input"/);
    });

    it('throws when file mode is missing output', () => {
        setInputs({ mode: 'file', input: 'roadmap.nowline' });
        expect(() => parseInputs()).toThrow(/"output"/);
    });

    it('refuses include-root in markdown mode, naming the input', () => {
        setInputs({ mode: 'markdown', 'include-root': 'docs/parts' });
        expect(() => parseInputs()).toThrow(/^include-root does not apply in markdown mode/);
    });

    it('takes include-root in file mode, and an empty one in markdown mode', () => {
        setInputs({
            mode: 'file',
            input: 'roadmap.nowline',
            output: 'roadmap.svg',
            'include-root': 'docs/parts',
        });
        expect(parseInputs().flags['include-root']).toMatch(/docs[\\/]parts$/);
        for (const key of INPUT_KEYS) delete process.env[key];
        setInputs({ mode: 'markdown', 'include-root': '' });
        expect(() => parseInputs()).not.toThrow();
    });

    it('returns parsed inputs for a valid file-mode invocation', () => {
        setInputs({
            mode: 'file',
            input: 'roadmap.nowline',
            output: 'roadmap.svg',
            format: 'png',
            theme: 'dark',
        });
        const parsed = parseInputs();
        expect(parsed).toMatchObject({
            mode: 'file',
            input: 'roadmap.nowline',
            output: 'roadmap.svg',
            format: 'png',
            theme: 'dark',
        });
    });

    it('defaults markdown-mode glob and output dir when unset', () => {
        setInputs({ mode: 'markdown' });
        const parsed = parseInputs();
        expect(parsed.files).toBe('**/*.md');
        expect(parsed.outputDir).toBe('.nowline/');
        expect(parsed.format).toBe('svg');
        // Unset, not 'light': the Action passes --theme only when it is given, so
        // a config file theme applies and the CLI supplies its own default.
        expect(parsed.theme).toBeUndefined();
    });

    it('rejects an unknown mode', () => {
        setInputs({ mode: 'pdf' });
        expect(() => parseInputs()).toThrow(/mode must be/);
    });

    it('rejects an unknown format', () => {
        setInputs({ mode: 'markdown', format: 'gif' });
        expect(() => parseInputs()).toThrow(/format must be/);
    });

    it('accepts png in markdown mode', () => {
        setInputs({ mode: 'markdown', format: 'png' });
        expect(parseInputs().format).toBe('png');
    });

    it('rejects a document format in markdown mode with a pointer to file mode', () => {
        setInputs({ mode: 'markdown', format: 'pdf' });
        expect(() => parseInputs()).toThrow(
            'markdown mode embeds each block as an image, so format must be "svg" or "png" (got "pdf"). Render pdf from a .nowline file in file mode.',
        );
    });

    it('accepts the grayscale theme', () => {
        setInputs({ mode: 'markdown', theme: 'grayscale' });
        expect(parseInputs().theme).toBe('grayscale');
    });

    it('canonicalizes greyscale and case like the CLI', () => {
        setInputs({ mode: 'markdown', theme: 'Greyscale' });
        expect(parseInputs().theme).toBe('grayscale');
    });

    it('rejects an unknown theme and names every accepted one', () => {
        setInputs({ mode: 'markdown', theme: 'sepia' });
        expect(() => parseInputs()).toThrow(
            'theme must be one of "light", "dark", "grayscale" (got "sepia")',
        );
    });
});

describe('parseInputs: non-working', () => {
    beforeEach(() => {
        for (const key of INPUT_KEYS) delete process.env[key];
    });

    afterEach(() => {
        for (const key of INPUT_KEYS) delete process.env[key];
    });

    it('leaves nonWorking undefined when the input is unset', () => {
        setInputs({ mode: 'markdown' });
        expect(parseInputs().nonWorking).toBeUndefined();
    });

    it('treats an empty input (the action.yml default) as unset', () => {
        setInputs({ mode: 'markdown', 'non-working': '' });
        expect(parseInputs().nonWorking).toBeUndefined();
    });

    it('accepts show and hide', () => {
        setInputs({ mode: 'markdown', 'non-working': 'show' });
        expect(parseInputs().nonWorking).toBe('show');
        setInputs({ mode: 'markdown', 'non-working': 'hide' });
        expect(parseInputs().nonWorking).toBe('hide');
    });

    it('rejects an unknown value', () => {
        setInputs({ mode: 'markdown', 'non-working': 'maybe' });
        expect(() => parseInputs()).toThrow(/non-working must be "hide" or "show" \(got "maybe"\)/);
    });
});

describe('parseInputs: now', () => {
    beforeEach(() => {
        for (const key of INPUT_KEYS) delete process.env[key];
    });

    afterEach(() => {
        for (const key of INPUT_KEYS) delete process.env[key];
    });

    it('leaves now undefined when the input is empty, so the CLI draws today', () => {
        setInputs({ mode: 'markdown', now: '' });
        expect(parseInputs().now).toBeUndefined();
    });

    it('accepts - to suppress the now-line', () => {
        setInputs({ mode: 'markdown', now: '-' });
        expect(parseInputs().now).toBe('-');
    });

    it('accepts a bare date and an ISO instant verbatim', () => {
        setInputs({ mode: 'markdown', now: '2026-01-15' });
        expect(parseInputs().now).toBe('2026-01-15');
        setInputs({ mode: 'markdown', now: '2026-01-15T09:00:00Z' });
        expect(parseInputs().now).toBe('2026-01-15T09:00:00Z');
    });

    it('rejects a non-date and an impossible day', () => {
        setInputs({ mode: 'markdown', now: 'today' });
        expect(() => parseInputs()).toThrow(/now must be "-" or a date .*\(got "today"\)/);
        setInputs({ mode: 'markdown', now: '2026-02-30' });
        expect(() => parseInputs()).toThrow(/got "2026-02-30"/);
    });
});

describe('parseInputs: args', () => {
    beforeEach(() => {
        for (const key of INPUT_KEYS) delete process.env[key];
    });

    afterEach(() => {
        for (const key of INPUT_KEYS) delete process.env[key];
    });

    it('is empty when the input is empty', () => {
        setInputs({ mode: 'markdown' });
        expect(parseInputs().extraArgs).toEqual([]);
    });

    it('splits on whitespace, newlines included', () => {
        setInputs({ mode: 'markdown', args: '--now -\n  --width 1200' });
        expect(parseInputs().extraArgs).toEqual(['--now', '-', '--width', '1200']);
    });

    it('keeps a quoted value with spaces as one argument', () => {
        setInputs({ mode: 'markdown', args: `--locale "en US" --x 'a b' ""` });
        expect(parseInputs().extraArgs).toEqual(['--locale', 'en US', '--x', 'a b', '']);
    });

    it('rejects an unclosed quote', () => {
        setInputs({ mode: 'markdown', args: '--x "oops' });
        expect(() => parseInputs()).toThrow(/unclosed " quote/);
    });
});

describe('parseInputs: format', () => {
    beforeEach(() => {
        for (const key of INPUT_KEYS) delete process.env[key];
    });

    afterEach(() => {
        for (const key of INPUT_KEYS) delete process.env[key];
    });

    // Each case starts from a clean environment, since a table row sets inputs the next one must not see.
    const file = (values: Record<string, string>) => {
        for (const key of INPUT_KEYS) delete process.env[key];
        setInputs({ mode: 'file', input: 'roadmap.nowline', ...values });
    };

    it.each(['svg', 'png', 'pdf', 'html', 'mermaid', 'xlsx', 'pptx', 'msproj', 'json', 'nowline'])(
        'accepts %s in file mode',
        (format) => {
            file({ output: 'out', format });
            expect(parseInputs().format).toBe(format);
        },
    );

    it('rejects an unknown name and lists the accepted ones', () => {
        file({ output: 'roadmap.svg', format: 'gif' });
        expect(() => parseInputs()).toThrow(
            'format must be one of "svg", "png", "pdf", "html", "mermaid", "xlsx", "pptx", "msproj", "json", "nowline" (got "gif")',
        );
    });

    it('takes canonical names only, not the CLI aliases', () => {
        file({ output: 'roadmap.xml', format: 'ms-project' });
        expect(() => parseInputs()).toThrow(/format must be one of .* \(got "ms-project"\)/);
    });

    it.each([
        ['roadmap.svg', 'svg'],
        ['roadmap.png', 'png'],
        ['docs/roadmap.pdf', 'pdf'],
        ['roadmap.html', 'html'],
        ['roadmap.htm', 'html'],
        ['roadmap.md', 'mermaid'],
        ['roadmap.markdown', 'mermaid'],
        ['roadmap.xlsx', 'xlsx'],
        ['roadmap.pptx', 'pptx'],
        ['roadmap.json', 'json'],
        ['roadmap.nowline.out.nowline', 'nowline'],
        ['ROADMAP.PDF', 'pdf'],
    ])('infers the format of %s from its extension', (output, expected) => {
        file({ output });
        expect(parseInputs().format).toBe(expected);
    });

    it('refuses to guess a format for .xml, as the CLI does', () => {
        file({ output: 'roadmap.xml' });
        expect(() => parseInputs()).toThrow(/set format: msproj/);
        file({ output: 'roadmap.xml', format: 'msproj' });
        expect(parseInputs().format).toBe('msproj');
    });

    it('falls back to svg for an unknown or missing extension', () => {
        file({ output: 'roadmap.out' });
        expect(parseInputs().format).toBe('svg');
        file({ output: 'roadmap' });
        expect(parseInputs().format).toBe('svg');
    });

    it('lets an explicit format beat the extension', () => {
        file({ output: 'roadmap.pdf', format: 'png' });
        expect(parseInputs().format).toBe('png');
    });

    it('does not infer a format from output in markdown mode', () => {
        setInputs({ mode: 'markdown', output: 'roadmap.pdf' });
        expect(parseInputs().format).toBe('svg');
    });
});

describe('parseInputs: page inputs', () => {
    beforeEach(() => {
        for (const key of INPUT_KEYS) delete process.env[key];
    });

    afterEach(() => {
        for (const key of INPUT_KEYS) delete process.env[key];
    });

    const file = (format: string, values: Record<string, string>) => {
        for (const key of INPUT_KEYS) delete process.env[key];
        setInputs({
            mode: 'file',
            input: 'roadmap.nowline',
            output: `roadmap.${format}`,
            format,
            ...values,
        });
    };

    it('passes each page input through as a flag value when it is good', () => {
        file('pdf', { 'page-size': 'a4', orientation: 'landscape', margin: '36', pages: 'auto' });
        expect(parseInputs().flags).toEqual({
            'page-size': 'a4',
            orientation: 'landscape',
            margin: '36',
            pages: 'auto',
        });
        file('pptx', { 'page-size': '16:9', margin: 'blank' });
        expect(parseInputs().flags).toMatchObject({ 'page-size': '16:9', margin: 'blank' });
    });

    it.each([
        ['page-size', 'letter', 'pdf and pptx'],
        ['orientation', 'landscape', 'pdf'],
        ['margin', '36', 'pdf and pptx'],
        ['pages', 'auto', 'pdf'],
        ['min-text-size', '8', 'pdf and pptx'],
    ])('rejects %s with svg', (input, value, formats) => {
        file('svg', { [input]: value });
        expect(() => parseInputs()).toThrow(`${input} applies to ${formats} output, not svg.`);
    });

    it('rejects a page input with a format that does not page, in either mode', () => {
        file('xlsx', { margin: '36' });
        expect(() => parseInputs()).toThrow('margin applies to pdf and pptx output, not xlsx.');
        for (const key of INPUT_KEYS) delete process.env[key];
        setInputs({ mode: 'markdown', 'page-size': 'letter' });
        expect(() => parseInputs()).toThrow('page-size applies to pdf and pptx output, not svg.');
    });

    it('rejects orientation and pages with pptx', () => {
        file('pptx', { orientation: 'landscape' });
        expect(() => parseInputs()).toThrow(
            "orientation applies to pdf only; a PowerPoint slide's shape comes from page-size.",
        );
        file('pptx', { pages: 'auto' });
        expect(() => parseInputs()).toThrow(/^pages applies to pdf only; PowerPoint export/);
    });

    it('treats an empty page input as not given', () => {
        file('svg', { 'page-size': '', margin: '' });
        expect(parseInputs().flags).toEqual({});
    });

    it('rejects a bad value for each pdf page input, naming the input', () => {
        file('pdf', { 'page-size': 'huge' });
        expect(() => parseInputs()).toThrow(/^invalid page-size "huge" for pdf\. Expected letter/);
        file('pdf', { orientation: 'sideways' });
        expect(() => parseInputs()).toThrow(
            'invalid orientation "sideways". Expected portrait, landscape, or auto.',
        );
        file('pdf', { margin: 'wide' });
        expect(() => parseInputs()).toThrow(/^invalid margin "wide": /);
        file('pdf', { pages: '2' });
        expect(() => parseInputs()).toThrow('invalid pages "2". Expected 1 or auto.');
        file('pdf', { pages: 'auto', 'min-text-size': '30' });
        expect(() => parseInputs()).toThrow(/^invalid min-text-size "30"/);
    });

    it('rejects a bad value for each pptx page input', () => {
        file('pptx', { 'page-size': 'letter' });
        expect(() => parseInputs()).toThrow(
            /^invalid page-size "letter" for pptx\. Expected widescreen/,
        );
        file('pptx', { margin: 'wide' });
        expect(() => parseInputs()).toThrow(/^invalid margin "wide": /);
    });

    it('takes a text-size floor with pdf pages: auto, and with pptx', () => {
        file('pdf', { pages: 'auto', 'min-text-size': '7' });
        expect(parseInputs().flags).toEqual({ pages: 'auto', 'min-text-size': '7' });
        file('pptx', { 'min-text-size': '10' });
        expect(parseInputs().flags).toEqual({ 'min-text-size': '10' });
    });

    it('rejects a text-size floor beside pdf pages: 1, as the CLI does', () => {
        file('pdf', { pages: '1', 'min-text-size': '7' });
        expect(() => parseInputs()).toThrow(
            'min-text-size applies to pdf with pages: auto, and to pptx.',
        );
    });

    it('leaves a pdf floor with no pages input to the CLI, since the config may set pages', () => {
        file('pdf', { 'min-text-size': '7' });
        expect(parseInputs().flags).toEqual({ 'min-text-size': '7' });
    });

    it('leaves start to the CLI, for every format', () => {
        file('msproj', { start: 'soon' });
        expect(parseInputs().flags).toEqual({ start: 'soon' });
        file('svg', { start: '2026-01-05' });
        expect(parseInputs().flags).toEqual({ start: '2026-01-05' });
    });
});

describe('parseInputs: background', () => {
    beforeEach(() => {
        for (const key of INPUT_KEYS) delete process.env[key];
    });

    afterEach(() => {
        for (const key of INPUT_KEYS) delete process.env[key];
    });

    const file = (format: string, values: Record<string, string>) => {
        for (const key of INPUT_KEYS) delete process.env[key];
        setInputs({
            mode: 'file',
            input: 'roadmap.nowline',
            output: `roadmap.${format}`,
            format,
            ...values,
        });
    };

    it('passes none and theme through as the --background flag value', () => {
        for (const format of ['svg', 'png', 'pptx']) {
            file(format, { background: 'none' });
            expect(parseInputs().flags).toEqual({ background: 'none' });
        }
        file('pdf', { background: 'theme' });
        expect(parseInputs().flags).toEqual({ background: 'theme' });
    });

    it('passes nothing when the input is empty, so the config file applies', () => {
        file('pdf', {});
        expect(parseInputs().flags).toEqual({});
        file('pdf', { background: '' });
        expect(parseInputs().flags).toEqual({});
    });

    it.each(['pdf', 'html', 'xlsx', 'json'])(
        'rejects none with %s, naming the formats',
        (format) => {
            file(format, { background: 'none' });
            expect(() => parseInputs()).toThrow(
                `background none applies to svg, png and pptx, not ${format}.`,
            );
        },
    );

    it('leaves a bad value to the CLI', () => {
        file('pdf', { background: 'white' });
        expect(parseInputs().flags).toEqual({ background: 'white' });
    });
});
