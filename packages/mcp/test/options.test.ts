// Tool arguments resolve through the shared options schema, over one
// `argument` layer, and a bad value keeps MCP's own wording.

import { describe, expect, it } from 'vitest';
import type { McpConfigFile } from '../src/config-file.js';
import { InputRequiredError } from '../src/diagnostics.js';
import { resolveMcpBackground, resolveMcpOptions, resolveMcpPageOptions } from '../src/options.js';

describe('resolveMcpOptions', () => {
    it('defaults to light and keeps an omitted theme out of the preview payload', () => {
        const resolved = resolveMcpOptions({});
        expect(resolved.options.theme).toBe('light');
        expect(resolved.theme).toBeUndefined();
    });

    it('normalizes the theme spelling the way the CLI does', () => {
        const resolved = resolveMcpOptions({ theme: 'Greyscale' });
        expect(resolved.options.theme).toBe('grayscale');
        expect(resolved.theme).toBe('grayscale');
    });

    it('reads now as a floating date, and "-" suppresses the now-line', () => {
        expect(resolveMcpOptions({ now: '2026-02-09' }).options.today).toEqual(
            new Date(Date.UTC(2026, 1, 9)),
        );
        expect(resolveMcpOptions({ now: '-' }).options.today).toBeUndefined();
    });

    it('draws an omitted now at the local civil date', () => {
        const instant = new Date('2026-02-09T23:30:00-08:00');
        const local = new Date(
            Date.UTC(instant.getFullYear(), instant.getMonth(), instant.getDate()),
        );
        expect(resolveMcpOptions({}, () => instant).options.today).toEqual(local);
        expect(resolveMcpOptions({ timezone: 'local' }, () => instant).options.today).toEqual(
            local,
        );
    });

    it('draws an omitted now at the civil date in the timezone argument', () => {
        const instant = new Date('2026-02-09T23:30:00-08:00');
        const today = (timezone: string) =>
            resolveMcpOptions({ timezone }, () => instant).options.today;
        // 23:30 in San Francisco is already the 10th in UTC and in Tokyo.
        expect(today('America/Los_Angeles')).toEqual(new Date(Date.UTC(2026, 1, 9)));
        expect(today('UTC')).toEqual(new Date(Date.UTC(2026, 1, 10)));
        expect(today('+09:00')).toEqual(new Date(Date.UTC(2026, 1, 10)));
        expect(today('Asia/Tokyo')).toEqual(new Date(Date.UTC(2026, 1, 10)));
    });

    it('ignores the timezone when now is given', () => {
        const options = resolveMcpOptions({ now: '2026-02-09', timezone: 'Asia/Tokyo' }).options;
        expect(options.today).toEqual(new Date(Date.UTC(2026, 1, 9)));
    });

    it('throws an input error for an impossible now rather than rolling it over', () => {
        expect(() => resolveMcpOptions({ now: '2026-02-30' })).toThrow(InputRequiredError);
        expect(() => resolveMcpOptions({ now: '2026-02-30' })).toThrow(
            'Invalid now "2026-02-30": must be a real calendar date',
        );
    });

    it('throws an input error for an unknown timezone', () => {
        expect(() => resolveMcpOptions({ timezone: 'Mars/Olympus' })).toThrow(InputRequiredError);
        expect(() => resolveMcpOptions({ timezone: 'Mars/Olympus' })).toThrow(
            /^Invalid timezone: unrecognised timezone "Mars\/Olympus"/,
        );
    });

    it('passes nonWorking through and leaves it unset when omitted', () => {
        expect(resolveMcpOptions({ nonWorking: 'show' }).options.nonWorking).toBe('show');
        expect(resolveMcpOptions({}).options.nonWorking).toBeUndefined();
    });

    it('throws an input error naming the theme list', () => {
        expect(() => resolveMcpOptions({ theme: 'neon' })).toThrow(InputRequiredError);
        expect(() => resolveMcpOptions({ theme: 'neon' })).toThrow(
            'Unknown theme "neon". Expected one of: light, dark, grayscale.',
        );
    });

    it('rejects a nonWorking value outside hide and show', () => {
        expect(() => resolveMcpOptions({ nonWorking: 'maybe' })).toThrow(
            'Invalid nonWorking "maybe". Expected one of: hide, show.',
        );
    });

    it('accepts a width of at least 320 and leaves it unset when omitted', () => {
        expect(resolveMcpOptions({ width: 320 }).options.width).toBe(320);
        expect(resolveMcpOptions({ width: 1600 }).options.width).toBe(1600);
        expect(resolveMcpOptions({}).options.width).toBeUndefined();
    });

    it('rejects a width below 320 or that is not an integer', () => {
        for (const width of [0, 1, 319, -5, 400.5, Number.NaN]) {
            expect(() => resolveMcpOptions({ width })).toThrow(InputRequiredError);
        }
        expect(() => resolveMcpOptions({ width: 100 })).toThrow(
            'Invalid width "100": must be an integer ≥ 320',
        );
    });
});

describe('resolveMcpPageOptions', () => {
    it('records where the page size came from, for an error that names it', () => {
        expect(resolveMcpPageOptions('pdf', { pdf: { pageSize: 'a4' } }).pageSizeSource).toEqual({
            kind: 'argument',
            name: 'pdf.pageSize',
        });
        const file = { config: { pptx: { 'page-size': 'standard' } } };
        expect(resolveMcpPageOptions('pptx', {}, file).pageSizeSource).toEqual({
            kind: 'rc',
            key: 'pptx.page-size',
        });
        expect(resolveMcpPageOptions('pdf', {}).pageSizeSource).toBeUndefined();
    });

    it('reads the pdf block for pdf: page size, orientation and margin in points', () => {
        const page = resolveMcpPageOptions('pdf', {
            pdf: { pageSize: 'A4', orientation: 'Landscape', margin: '1in' },
        });
        expect(page.pageSize).toBeDefined();
        expect(page.orientation).toBe('landscape');
        expect(page.margin).toEqual({ top: 72, right: 72, bottom: 72, left: 72 });
    });

    it('reads a numeric margin as points, as marginPt did', () => {
        expect(resolveMcpPageOptions('pdf', { pdf: { margin: 18 } }).margin).toEqual({
            top: 18,
            right: 18,
            bottom: 18,
            left: 18,
        });
        const mm = resolveMcpPageOptions('pptx', { pptx: { margin: '12mm' } }).margin;
        expect(typeof mm === 'object' && mm.left).toBeCloseTo(34.016, 3);
    });

    it('reads 1 to 4 lengths, and the pptx sizes and named margins', () => {
        expect(resolveMcpPageOptions('pdf', { pdf: { margin: '1in,0.5in' } }).margin).toEqual({
            top: 72,
            right: 36,
            bottom: 72,
            left: 36,
        });
        expect(
            resolveMcpPageOptions('pptx', { pptx: { pageSize: 'google', margin: 'title-only' } }),
        ).toEqual({
            pageSize: { kind: 'preset', name: 'google' },
            pageSizeSource: { kind: 'argument', name: 'pptx.pageSize' },
            margin: 'title-only',
        });
        expect(resolveMcpPageOptions('pptx', { pptx: { pageSize: '4:3' } }).pageSize).toEqual({
            kind: 'ratio',
            width: 4,
            height: 3,
        });
        expect(() => resolveMcpPageOptions('pptx', { pptx: { pageSize: 'letter' } })).toThrow(
            'Invalid pptx.pageSize "letter". Expected one of: widescreen (16:9), standard (4:3), 16:10, google, a ratio like 3:2, WxH with a unit, content.',
        );
        expect(() => resolveMcpPageOptions('pdf', { pdf: { margin: 'title-only' } })).toThrow(
            'Invalid pdf.margin "title-only": title-only is a PowerPoint margin',
        );
    });

    it('reads the pptx block for pptx, with no orientation', () => {
        const page = resolveMcpPageOptions('pptx', { pptx: { pageSize: '10x7.5in' } });
        expect(page.pageSize).toBeDefined();
        expect(page.orientation).toBeUndefined();
        expect(page.margin).toBeUndefined();
    });

    it('reads only the block of the format, so another block is never parsed', () => {
        expect(resolveMcpPageOptions('pptx', { pdf: { pageSize: 'bogus' } })).toEqual({});
        expect(resolveMcpPageOptions('pdf', { pptx: { margin: 'wide' } })).toEqual({});
        expect(resolveMcpPageOptions('svg', { pdf: { pageSize: 'bogus' } })).toEqual({});
    });

    it('reads pdf.pages as 1 or auto, and never for pptx', () => {
        expect(resolveMcpPageOptions('pdf', { pdf: { pages: 'auto' } })).toEqual({ pages: 'auto' });
        expect(resolveMcpPageOptions('pdf', { pdf: { pages: 1 } })).toEqual({ pages: 1 });
        expect(resolveMcpPageOptions('pdf', {})).toEqual({});
        expect(resolveMcpPageOptions('pptx', { pdf: { pages: 'auto' } })).toEqual({});
        expect(() => resolveMcpPageOptions('pdf', { pdf: { pages: 2 } })).toThrow(
            'Invalid pdf.pages "2". Expected one of: 1, auto.',
        );
    });

    it('reads minTextSize for pptx, and for pdf with pages "auto"', () => {
        expect(resolveMcpPageOptions('pptx', { pptx: { minTextSize: 7.5 } })).toEqual({
            minTextSize: 7.5,
        });
        expect(resolveMcpPageOptions('pdf', { pdf: { pages: 'auto', minTextSize: 4 } })).toEqual({
            pages: 'auto',
            minTextSize: 4,
        });
        expect(resolveMcpPageOptions('pptx', { pdf: { minTextSize: 0 } })).toEqual({});
    });

    it('rejects a pdf.minTextSize argument when pages is 1, but not a config default', () => {
        const message = 'pdf.minTextSize applies to pdf with pdf.pages "auto", and to pptx.';
        expect(() => resolveMcpPageOptions('pdf', { pdf: { minTextSize: 8 } })).toThrow(message);
        expect(() => resolveMcpPageOptions('pdf', { pdf: { pages: 1, minTextSize: 8 } })).toThrow(
            message,
        );
        // The config file's own key is a preference, unused with one page.
        const file = {
            path: '/repo/.config/nowline.yaml',
            config: { pdf: { 'min-text-size': 9 } },
        };
        expect(resolveMcpPageOptions('pdf', {}, file)).toEqual({ minTextSize: 9 });
        // pages from the file counts when the argument gives the floor.
        const auto = { path: file.path, config: { pdf: { pages: 'auto' } } };
        expect(resolveMcpPageOptions('pdf', { pdf: { minTextSize: 8 } }, auto)).toEqual({
            pages: 'auto',
            minTextSize: 8,
        });
    });

    it('names pdf.minTextSize in the input error for a value outside 1 to 24', () => {
        expect(() => resolveMcpPageOptions('pptx', { pptx: { minTextSize: 0 } })).toThrow(
            'Invalid pptx.minTextSize "0". Expected a size in points from 1 to 24, like 8 or 7.5pt.',
        );
        expect(() =>
            resolveMcpPageOptions('pdf', { pdf: { pages: 'auto', minTextSize: 25 } }),
        ).toThrow(/^Invalid pdf\.minTextSize "25"\. Expected a size in points from 1 to 24/);
    });

    it('treats an empty string as unset', () => {
        expect(resolveMcpPageOptions('pdf', { pdf: { pageSize: '', margin: '' } })).toEqual({});
    });

    it('throws an input error naming the argument in its block', () => {
        expect(() => resolveMcpPageOptions('pdf', { pdf: { pageSize: 'bogus' } })).toThrow(
            InputRequiredError,
        );
        expect(() => resolveMcpPageOptions('pdf', { pdf: { pageSize: 'bogus' } })).toThrow(
            /^Invalid pdf\.pageSize "bogus"\. Expected one of: letter \(default\),/,
        );
        expect(() => resolveMcpPageOptions('pptx', { pptx: { margin: 'wide' } })).toThrow(
            /^Invalid pptx\.margin "wide": /,
        );
        expect(() => resolveMcpPageOptions('pdf', { pdf: { orientation: 'sideways' } })).toThrow(
            'Invalid pdf.orientation "sideways". Expected one of: portrait, landscape, auto.',
        );
    });
});

describe('resolveMcpBackground', () => {
    const file = (background: unknown): McpConfigFile => ({
        config: { background } as McpConfigFile['config'],
        path: '/repo/.config/nowline.yaml',
    });

    it('is undefined unless none is asked for, by argument or by the config file', () => {
        expect(resolveMcpBackground('svg', {})).toBeUndefined();
        expect(resolveMcpBackground('svg', { background: 'theme' })).toBeUndefined();
        expect(resolveMcpBackground('svg', { background: 'none' })).toBe('none');
        expect(resolveMcpBackground('png', {}, file('none'))).toBe('none');
        expect(resolveMcpBackground('pptx', {}, file('NONE'))).toBe('none');
    });

    it('lets the argument win over the config file', () => {
        expect(resolveMcpBackground('svg', { background: 'theme' }, file('none'))).toBeUndefined();
    });

    it('words an explicit none with another format by the shared rule', () => {
        for (const format of ['pdf', 'html', 'xlsx', 'json']) {
            expect(() => resolveMcpBackground(format, { background: 'none' })).toThrow(
                new InputRequiredError(
                    `background none applies to svg, png and pptx, not ${format}.`,
                ),
            );
        }
        expect(resolveMcpBackground('pdf', { background: 'theme' })).toBeUndefined();
    });

    it('does not read the config key for another format, bad or not', () => {
        expect(resolveMcpBackground('pdf', {}, file('none'))).toBeUndefined();
        expect(resolveMcpBackground('pdf', {}, file('white'))).toBeUndefined();
    });

    it('names the key and the file for a bad config value, and the argument for a bad one', () => {
        expect(() => resolveMcpBackground('svg', {}, file('white'))).toThrow(
            'Invalid config background "white" in /repo/.config/nowline.yaml. Expected one of: theme, none.',
        );
        expect(() => resolveMcpBackground('pdf', { background: 'white' })).toThrow(
            'Invalid background "white". Expected one of: theme, none.',
        );
    });
});
