import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from '../helpers.js';

const repoRoot = new URL('../../../../', import.meta.url);

describe('example files', () => {
    for (const name of [
        'minimal',
        'teams',
        'product',
        'continuation',
        'waves',
        'waves-program',
        'breaks',
    ]) {
        it(`parses ${name}.nowline without errors`, async () => {
            const text = readFileSync(new URL(`examples/${name}.nowline`, repoRoot), 'utf-8');
            const { lexerErrors, parserErrors } = await parse(text, { validate: false });
            expect(lexerErrors, lexerErrors.join('\n')).toEqual([]);
            expect(parserErrors, parserErrors.join('\n')).toEqual([]);
        });
    }
});
