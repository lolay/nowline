import { describe, expect, it } from 'vitest';
import {
    BACKGROUND_FORMATS,
    checkBackgroundFormat,
    describeBackgroundViolation,
    isBackgroundFormat,
} from '../src/index.js';

describe('the background format rule', () => {
    it('takes none for svg, png and pptx', () => {
        expect(BACKGROUND_FORMATS).toEqual(['svg', 'png', 'pptx']);
        for (const format of BACKGROUND_FORMATS) {
            expect(isBackgroundFormat(format)).toBe(true);
            expect(checkBackgroundFormat('none', format)).toBeUndefined();
        }
    });

    it('refuses none for every other format', () => {
        for (const format of ['pdf', 'html', 'mermaid', 'xlsx', 'msproj', 'json', 'nowline']) {
            expect(isBackgroundFormat(format)).toBe(false);
            expect(checkBackgroundFormat('none', format)).toEqual({ rule: 'format', format });
        }
    });

    it('lets theme, and no value, through for every format', () => {
        for (const format of ['svg', 'pdf', 'html', 'json']) {
            expect(checkBackgroundFormat('theme', format)).toBeUndefined();
            expect(checkBackgroundFormat(undefined, format)).toBeUndefined();
        }
    });

    it('words a violation as the format-limited options do, naming the source', () => {
        const violation = { rule: 'format', format: 'pdf' } as const;
        expect(describeBackgroundViolation(violation)).toBe(
            '--background none applies to svg, png and pptx, not pdf.',
        );
        expect(describeBackgroundViolation(violation, { kind: 'rc', key: 'background' })).toBe(
            'config background none applies to svg, png and pptx, not pdf.',
        );
        expect(
            describeBackgroundViolation(violation, {
                kind: 'setting',
                name: 'nowline.export.background',
            }),
        ).toBe('nowline.export.background none applies to svg, png and pptx, not pdf.');
    });
});
