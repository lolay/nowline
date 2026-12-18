// The standalone entry's flag parsing (`src/args.ts`): the `--flag=value` form must mean what
// `--flag value` does, because a flag the parser ignores is a flag the operator thinks is set
// (`--root=` leaves the file tools on the cwd, `--share-url=` serves production links).

import { describe, expect, it } from 'vitest';
import { parseArgs } from '../src/args.js';

const parse = (...flags: string[]) => parseArgs(['node', 'nowline-mcp', ...flags]);

describe('parseArgs', () => {
    it.each([
        [['--root', '/work'], '/work'],
        [['--root=/work'], '/work'],
        [['--root='], ''],
    ])('%j sets root to %j', (flags, root) => {
        expect(parse(...flags).root).toBe(root);
    });

    it.each([
        [['--port', '8080'], '8080'],
        [['--port=8080'], '8080'],
        [['--port='], ''],
    ])('%j sets port to %j', (flags, port) => {
        expect(parse(...flags).port).toBe(port);
    });

    it('takes --share-url both ways, and a missing value as an empty one', () => {
        const url = 'https://app.example.test/open#text={text}';
        expect(parse('--share-url', url).shareUrl).toBe(url);
        expect(parse(`--share-url=${url}`).shareUrl).toBe(url);
        expect(parse('--share-url').shareUrl).toBe('');
        expect(parse('--share-url', '--no-skills')).toMatchObject({ shareUrl: '', skills: false });
    });

    it('reads the switches, and defaults to everything on', () => {
        expect(parse()).toEqual({
            root: undefined,
            port: undefined,
            skills: true,
            localFiles: true,
            shareUrl: undefined,
            help: false,
            version: false,
        });
        expect(parse('--no-skills', '--no-local-files', '-v', '-h')).toMatchObject({
            skills: false,
            localFiles: false,
            version: true,
            help: true,
        });
    });
});
