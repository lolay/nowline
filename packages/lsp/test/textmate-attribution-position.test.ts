import { readFileSync } from 'node:fs';
import { STYLE_PROP_ENUMS } from '@nowline/core/internal';
import { describe, expect, it } from 'vitest';
import { scopeOf } from './textmate-tokenize.js';

// The TextMate grammar colours `attribution-position:` and its values on its
// own, without the language server (grammars/nowline.tmLanguage.json). Two of
// the values are words the grammar already colours as keywords or ids
// (`swimlane`, `header`), so they are matched only after their own key.
const ENUM = 'constant.language.enum.nowline';
const KEYWORD = 'keyword.control.nowline';
const STYLE_KEY = 'entity.other.attribute-name.style.nowline';

describe('TextMate: attribution-position', () => {
    it('colours the key as a style key and every value as an enum', () => {
        const values = STYLE_PROP_ENUMS['attribution-position'];
        expect(values).toEqual(['auto', 'swimlane', 'header', 'bottom']);
        for (const value of values) {
            const line = `default roadmap attribution-position:${value}`;
            expect(scopeOf(line, 'attribution-position'), line).toBe(STYLE_KEY);
            expect(scopeOf(line, value), line).toBe(ENUM);
        }
    });

    it('colours the value in a style block too', () => {
        expect(scopeOf('  attribution-position: swimlane', 'attribution-position')).toBe(STYLE_KEY);
        expect(scopeOf('  attribution-position: swimlane', 'swimlane')).toBe(ENUM);
    });

    it('leaves the swimlane keyword a keyword elsewhere', () => {
        expect(scopeOf('swimlane s', 'swimlane')).toBe(KEYWORD);
        expect(scopeOf('default swimlane style:s', 'swimlane')).toBe(KEYWORD);
    });

    it('is in the same grammar the extension copies', () => {
        const grammar = readFileSync(
            new URL('../../../grammars/nowline.tmLanguage.json', import.meta.url),
            'utf8',
        );
        expect(grammar).toContain('attribution-position');
    });
});
