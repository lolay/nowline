import { describe, expect, it } from 'vitest';
import { parse } from '../helpers.js';

// specs/dsl.md § Defaults, "Unsetting a key": `none` (or `[]`) unsets
// `owner:`, `status:`, `capacity:` and `labels:` on one entity. Valid
// wherever the key is; inside a list it is NL.E0415, on a default line it is
// NL.W0708, and `none` is reserved as an id (NL.E0304).

type Outcome = Awaited<ReturnType<typeof parse>>;

const codes = (r: Outcome): string[] =>
    r.diagnostics.map((d) => (d.data as { code?: string } | undefined)?.code ?? d.message);

const file = (config: string, body: string): string =>
    [
        'nowline v1',
        'config',
        config,
        'roadmap r "R" start:2026-01-05',
        'label a "A"',
        'person sam "Sam"',
        body,
        '',
    ].join('\n');

describe('unsetting a defaulted key', () => {
    it('parses an empty list', async () => {
        const r = await parse(file('', 'swimlane s\n  item x duration:1w labels:[]'));
        expect(r.parserErrors).toEqual([]);
        expect(codes(r)).toEqual([]);
    });

    it('accepts none on every unsettable key, with and without a default', async () => {
        const body = [
            'swimlane s "S" owner:none status:none capacity:none',
            '  item x duration:1w status:none labels:none capacity:none',
            '  item y duration:1w labels:[]',
            '  group g "G" owner:none status:none',
            '    item z duration:1w',
            'milestone m "M" after:x owner:none status:none',
            'anchor k date:2026-01-05 owner:none status:none',
            'footnote f "F" on:x owner:none',
        ].join('\n');
        const defaults = [
            'default item status:at-risk labels:[a] capacity:2',
            'default swimlane owner:sam status:at-risk',
            'default group owner:sam',
            'default milestone owner:sam',
        ].join('\n');
        expect(codes(await parse(file(defaults, body)))).toEqual([]);
        expect(codes(await parse(file('', body)))).toEqual([]);
    });

    it('does not warn on labels:none off an item (NL.W0706)', async () => {
        const r = await parse(
            file('', 'swimlane s labels:none\n  group g "G" labels:[]\n    item x duration:1w'),
        );
        expect(codes(r)).toEqual([]);
    });

    it('rejects none inside a list (NL.E0415)', async () => {
        const r = await parse(
            file(
                '',
                [
                    'swimlane s',
                    '  item x duration:1w owner:[sam, none]',
                    '  item y duration:1w labels:[a, none]',
                    '  item z duration:1w labels:[none]',
                    '  item w duration:1w status:[none]',
                ].join('\n'),
            ),
        );
        expect(codes(r)).toEqual(['NL.E0415', 'NL.E0415', 'NL.E0415', 'NL.E0415']);
        expect(r.diagnostics[0].message).toBe(
            '"none" unsets owner: and can\'t share a list. Write owner:none on its own.',
        );
    });

    it('warns on none on a default line (NL.W0708)', async () => {
        const r = await parse(
            file(
                'default group owner:none\ndefault item labels:[]',
                'swimlane s\n  item x duration:1w',
            ),
        );
        expect(codes(r)).toEqual(['NL.W0708', 'NL.W0708']);
        expect(r.diagnostics[0].message).toBe(
            '"owner:none" on "default group" sets nothing: an entity without owner: already has none. Remove it.',
        );
    });

    it('reserves none as an id (NL.E0304)', async () => {
        for (const decl of ['person none "N"', 'team none "N"', 'status none', 'label none']) {
            const r = await parse(file('', `${decl}\nswimlane s\n  item x duration:1w`));
            expect(codes(r), decl).toEqual(['NL.E0304']);
        }
    });

    it('needs an element in [] on every key [] does not unset (NL.E0408)', async () => {
        const r = await parse(
            file(
                'non-working w every:[]\ndefault item shadow:[]',
                'swimlane s\n  item x duration:[] size:[]\n  item y duration:1w link:[] style:[]',
            ),
        );
        expect(codes(r).filter((c) => c === 'NL.E0408')).toHaveLength(6);
    });

    it('still needs an element in after:[] (NL.E0408)', async () => {
        const r = await parse(file('', 'swimlane s\n  item x duration:1w after:[]'));
        expect(codes(r)).toEqual(['NL.E0408']);
    });
});
