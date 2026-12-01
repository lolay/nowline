import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// specs/break.md §8: `break` joins the start-of-line keyword pattern, and its
// keys (`after`, `before`, `duration`) are already property keys. The grammar
// is the source of truth (grammars/nowline.tmLanguage.json); the extension
// copy is generated and not tracked.
const grammar = JSON.parse(
    readFileSync(new URL('../../../grammars/nowline.tmLanguage.json', import.meta.url), 'utf8'),
) as {
    repository: {
        keywords: { patterns: { match: string }[] };
        properties: { patterns: { match: string }[] };
    };
};

const lineStart = new RegExp(grammar.repository.keywords.patterns[0].match);
const general = new RegExp(grammar.repository.keywords.patterns[1].match);
const propertyKey = new RegExp(grammar.repository.properties.patterns[0].match, 'g');

describe('TextMate: break', () => {
    it('colours break at the start of a line, indented or not', () => {
        for (const line of ['break after:2w duration:1w', '    break before:launch duration:1w']) {
            expect(lineStart.exec(line)?.[1], line).toBe('break');
        }
    });

    it('does not colour break as a bare word, an id or a value', () => {
        for (const line of [
            '  item break',
            'item break-1 duration:1w',
            'breaks',
            'after:break',
            'labels:[break]',
            'owner:break',
            'break',
        ]) {
            expect(lineStart.test(line), line).toBe(false);
            expect(general.exec(line)?.[1], line).not.toBe('break');
        }
    });

    it('colours the keys of a break line as property keys', () => {
        const keys = (line: string) => [...line.matchAll(propertyKey)].map((m) => m[1]);
        expect(keys('    break after:2w before:launch')).toEqual(['after', 'before']);
        expect(keys('    break before:1w duration:2w')).toEqual(['before', 'duration']);
    });
});
