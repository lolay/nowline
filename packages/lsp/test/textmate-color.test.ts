import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The TextMate grammar colours keywords and property keys on its own, without
// the language server (grammars/nowline.tmLanguage.json). `color` is a common
// word, so like `wave` it is a keyword only where a declaration starts.
const grammar = JSON.parse(
    readFileSync(new URL('../../../grammars/nowline.tmLanguage.json', import.meta.url), 'utf8'),
) as {
    repository: {
        keywords: { patterns: { match: string }[] };
        properties: { patterns: { match: string }[] };
    };
};

const declarationKeyword = new RegExp(grammar.repository.keywords.patterns[0].match);
const propertyKey = new RegExp(grammar.repository.properties.patterns[0].match);

describe('TextMate: color', () => {
    it('captures color at the start of a declaration', () => {
        expect(declarationKeyword.exec('color brand light:#2f855a')?.[1]).toBe('color');
    });

    it('captures color as neither an id, a value, a key nor part of a longer word', () => {
        for (const line of [
            'item color "Picker"',
            'labels:[color]',
            'color:',
            'color-blind x',
            'colors x',
        ]) {
            expect(declarationKeyword.exec(line), line).toBeNull();
        }
    });

    it.each(['light', 'dark', 'grayscale'])('captures %s: as a property key', (key) => {
        expect(propertyKey.exec(`color brand ${key}:#ffffff`)?.[1]).toBe(key);
    });
});
