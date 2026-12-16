import { describe, expect, it } from 'vitest';
import { checkConfigKeys, RENAMED_CONFIG_KEYS } from '../src/index.js';

// specs/paged-export.md D1 and D11: removed keys are errors naming their
// replacement, page keys belong to a format block, and the blocks are strict.

describe('checkConfigKeys', () => {
    it('accepts the new keys, and ignores unknown top-level keys as before', () => {
        expect(
            checkConfigKeys({
                format: 'pdf',
                theme: 'dark',
                width: 900,
                locale: 'fr',
                'asset-root': 'assets',
                'font-sans': 'dejavu',
                'font-mono': 'dejavu',
                headless: true,
                'use-system-fonts': false,
                pdf: { 'page-size': 'a4', orientation: 'auto', margin: '0.5in' },
                pptx: { 'page-size': '13.333x7.5in', margin: 36 },
                quiet: true,
            }),
        ).toEqual([]);
    });

    it('names every renamed key once, in file order, with its replacement', () => {
        expect(
            checkConfigKeys({
                pdfMargin: '1in',
                theme: 'dark',
                defaultFormat: 'pdf',
                headlessFonts: true,
                assetRoot: 'x',
                pdfPageSize: 'a4',
            }),
        ).toEqual([
            'renamed keys: pdfMargin is now pdf: margin; defaultFormat is now format; headlessFonts is now headless; assetRoot is now asset-root; pdfPageSize is now pdf: page-size. Run nowline --print-config to see every key.',
        ]);
    });

    it('maps all nine removed keys', () => {
        const problems = checkConfigKeys(
            Object.fromEntries(Object.keys(RENAMED_CONFIG_KEYS).map((key) => [key, 'x'])),
        );
        expect(problems).toHaveLength(1);
        for (const [key, replacement] of Object.entries(RENAMED_CONFIG_KEYS)) {
            expect(problems[0]).toContain(`${key} is now ${replacement}`);
        }
    });

    it('sends a page key at the top level to the blocks', () => {
        expect(checkConfigKeys({ 'page-size': 'a4', margin: '1in' })).toEqual([
            'page-size goes under pdf: or pptx:.',
            'margin goes under pdf: or pptx:.',
        ]);
    });

    it('takes min-text-size under pdf: and pptx: only, naming both blocks at the top level', () => {
        expect(
            checkConfigKeys({ pdf: { 'min-text-size': 6 }, pptx: { 'min-text-size': '7.5pt' } }),
        ).toEqual([]);
        expect(checkConfigKeys({ 'min-text-size': 8 })).toEqual([
            'min-text-size goes under pdf: or pptx:.',
        ]);
    });

    it('takes pages under pdf: only', () => {
        expect(checkConfigKeys({ pdf: { pages: 'auto' } })).toEqual([]);
        expect(checkConfigKeys({ pages: 'auto' })).toEqual(['pages goes under pdf: or pptx:.']);
        expect(checkConfigKeys({ pptx: { pages: 'auto' } })).toEqual([
            'unknown key pptx: pages. Keys under pptx: are page-size, margin, min-text-size.',
        ]);
    });

    it('rejects an unknown key in a block and lists the block keys', () => {
        expect(checkConfigKeys({ pptx: { orientation: 'portrait' } })).toEqual([
            'unknown key pptx: orientation. Keys under pptx: are page-size, margin, min-text-size.',
        ]);
        expect(checkConfigKeys({ pdf: { pageSize: 'a4' } })).toEqual([
            'unknown key pdf: pageSize. Keys under pdf: are page-size, orientation, margin, pages, min-text-size.',
        ]);
    });

    it('rejects a block that is not a mapping, and accepts an empty one', () => {
        expect(checkConfigKeys({ pdf: 'a4' })).toEqual([
            'pdf: must be a block of keys (page-size, orientation, margin, pages, min-text-size).',
        ]);
        expect(checkConfigKeys({ pdf: null, pptx: {} })).toEqual([]);
    });
});
