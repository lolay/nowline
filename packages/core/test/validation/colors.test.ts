// `color` declarations (specs/dsl.md § Config Section, Colors; Validation
// Rules 17l to 17r): parsing, the per-declaration codes NL.E0813 to NL.E0818,
// and the color keys that name a color (NL.E0801, NL.E0819).

import { describe, expect, it } from 'vitest';
import {
    isColorDeclaration,
    isItemDeclaration,
    isLabelDeclaration,
    isStyleDeclaration,
    isSwimlaneDeclaration,
} from '../../src/generated/ast.js';
import type { MessageCode } from '../../src/i18n/codes.js';
import { tr } from '../../src/i18n/index.js';
import { getServices, parse } from '../helpers.js';

const BODY = 'roadmap r\nswimlane s\n  item x duration:1w\n';
const NBSP = ' ';

type Coded = { code: string; args: unknown[] };

async function errors(config: string, body = BODY) {
    const r = await parse(`config\n${config}\n${body}`);
    expect(r.lexerErrors).toEqual([]);
    expect(r.parserErrors).toEqual([]);
    return r.diagnostics
        .filter((d) => d.severity === 1)
        .map((d) => ({ message: d.message, ...(d.data as Coded) }));
}

const codesOf = async (config: string, body = BODY) =>
    (await errors(config, body)).map((e) => e.code);

describe('parsing a color declaration', () => {
    it('reads the id, title and per-theme values', async () => {
        const r = await parse(
            `config\ncolor brand "Customer brand" light:#2f855a dark:#48bb78 grayscale:gray\n${BODY}`,
            { validate: false },
        );
        expect(r.parserErrors).toEqual([]);
        const decl = r.ast.configEntries.find(isColorDeclaration);
        expect(decl?.name).toBe('brand');
        expect(decl?.title).toBe('Customer brand');
        expect(decl?.properties.map((p) => [p.key, p.value])).toEqual([
            ['light', '#2f855a'],
            ['dark', '#48bb78'],
            ['grayscale', 'gray'],
        ]);
    });

    it('keeps the next config line its own declaration', async () => {
        const r = await parse(
            'config\ncolor a light:red\ncolor b dark:blue\nstyle s\n  bg: a\ncolor c light:#fff\n' +
                BODY,
            { validate: false },
        );
        expect(r.parserErrors).toEqual([]);
        expect(r.ast.configEntries.map((e) => e.$type)).toEqual([
            'ColorDeclaration',
            'ColorDeclaration',
            'StyleDeclaration',
            'ColorDeclaration',
        ]);
    });

    // `color` is a keyword only where a config declaration starts; a v1 file
    // that used it as an id or a value keeps parsing (the `wave` precedent).
    it('keeps `color` usable as an id and a value', async () => {
        const r = await parse(
            [
                'config',
                'style color',
                '  icon: color',
                'scale',
                '  name: color',
                'default item color:x',
                'roadmap r',
                'label color "Color"',
                'swimlane color "Lane"',
                '  item color "Color picker" duration:1w labels:[color] owner:color style:color',
                '',
            ].join('\n'),
            { validate: false },
        );
        expect(r.lexerErrors).toEqual([]);
        expect(r.parserErrors).toEqual([]);
        expect(r.ast.configEntries.find(isStyleDeclaration)?.name).toBe('color');
        expect(r.ast.roadmapEntries.find(isLabelDeclaration)?.name).toBe('color');
        const lane = r.ast.roadmapEntries.find(isSwimlaneDeclaration);
        expect(lane?.name).toBe('color');
        const item = lane?.content.find(isItemDeclaration);
        expect(item?.name).toBe('color');
        expect(item?.properties.map((p) => p.value ?? p.values)).toEqual([
            '1w',
            ['color'],
            'color',
            'color',
        ]);
    });

    it('lexes `color` as a keyword, `color:` as a key and longer words as ID', () => {
        const tokens = getServices().Nowline.parser.Lexer.tokenize(
            'color color: color-blind colors',
        ).tokens;
        expect(tokens.map((t) => [t.image, t.tokenType.name])).toEqual([
            ['color', 'color'],
            ['color:', 'PROPERTY_KEY_WITH_COLON'],
            ['color-blind', 'ID'],
            ['colors', 'ID'],
        ]);
    });
});

describe('valid color declarations', () => {
    it.each([
        ['every theme', 'color brand light:#2f855a dark:#48bb78 grayscale:#cccccc'],
        ['one theme', 'color edge dark:yellow'],
        ['the greyscale alias', 'color c greyscale:#cccccc'],
        ['named values and aliases', 'color c light:grey dark:violet grayscale:white'],
        ['none', 'color c light:none dark:#000'],
        ['universal properties', 'color c "C" light:#fff link:https://example.com/brand'],
    ])('%s', async (_name, line) => {
        expect(await codesOf(line)).toEqual([]);
    });

    it('takes an indented description', async () => {
        expect(await codesOf('color c light:#fff\n  description "Brand"')).toEqual([]);
    });
});

describe('per-declaration codes', () => {
    it('NL.E0813: a color without an id', async () => {
        expect(await codesOf('color "Brand" light:#fff')).toEqual(['NL.E0813']);
        expect(await codesOf('color light:#fff')).toEqual(['NL.E0813']);
    });

    it.each(['red', 'grey', 'violet', 'white', 'none'])(
        'NL.E0814: the id "%s" is a built-in color',
        async (id) => {
            expect(await codesOf(`color ${id} light:#fff`)).toEqual(['NL.E0814']);
        },
    );

    it('NL.E0815: no theme value', async () => {
        expect(await codesOf('color c "C"')).toEqual(['NL.E0815']);
        expect(await codesOf('color c link:https://example.com')).toEqual(['NL.E0815']);
    });

    it('NL.E0816: a value that is not a color, once per value', async () => {
        expect(
            await codesOf(
                'color base light:#fff\ncolor c light:base dark:"#zz" grayscale:[#fff, #000]',
            ),
        ).toEqual(['NL.E0816', 'NL.E0816', 'NL.E0816']);
    });

    it('NL.E0816 accepts a quoted named color like the style keys do', async () => {
        // Quotes are stripped before the AST, as for every value.
        expect(await codesOf('color c dark:"red"')).toEqual([]);
    });

    it('NL.E0817: a key a color does not take', async () => {
        // A warning: the keys are ignored, so there is no error.
        expect(await codesOf('color c light:#fff wave:w bg:red')).toEqual([]);
        const r = await parse(`config\ncolor c light:#fff wave:w bg:red\n${BODY}`);
        expect(
            r.diagnostics
                .filter((d) => d.severity === 2)
                .map((d) => (d.data as { code: string }).code),
        ).toEqual(['NL.E0817', 'NL.E0817']);
    });

    it('NL.E0818: a duplicate id in one file', async () => {
        expect(await codesOf('color c light:#fff\ncolor c dark:#000')).toEqual(['NL.E0818']);
    });

    it('does not collide with a style, symbol or entity of the same id', async () => {
        expect(
            await codesOf(
                'color x light:#fff\ncolor y dark:#000\nstyle y\n  bg: x\nsymbol x unicode:"*"',
                'roadmap r\nswimlane s\n  item x duration:1w style:y\n',
            ),
        ).toEqual([]);
    });
});

describe('color keys that name a color (rule 17r)', () => {
    it('accepts a declared color in a style block and on a default line', async () => {
        expect(
            await codesOf(
                'color brand light:#fff dark:#000\nstyle st\n  bg: brand\n  fg: brand\n  text: brand\ndefault item bg:brand',
            ),
        ).toEqual([]);
    });

    it('NL.E0801: an unknown name', async () => {
        const errs = await errors('style st\n  bg: brand\ndefault item text:ink');
        expect(errs.map((e) => [e.code, e.args])).toEqual([
            ['NL.E0801', [{ value: 'brand', key: 'bg' }]],
            ['NL.E0801', [{ value: 'ink', key: 'text' }]],
        ]);
    });

    it('NL.E0819: a forward reference', async () => {
        const errs = await errors('style st\n  bg: brand\ncolor brand light:#fff');
        expect(errs.map((e) => [e.code, e.args])).toEqual([
            ['NL.E0819', [{ key: 'bg', value: 'brand' }]],
        ]);
    });

    it('defers an unknown name to resolveIncludes in a file with a config:merge include', async () => {
        const body = BODY;
        const r = await parse(`include "brand.nowline"\nconfig\nstyle s\n  bg: brand\n${body}`);
        expect(
            r.diagnostics.filter((d) => (d.data as Coded | undefined)?.code === 'NL.E0801'),
        ).toEqual([]);
    });

    it.each(['config:ignore', 'config:isolate'])(
        'still reports an unknown name when the only include is %s',
        async (mode) => {
            const r = await parse(
                `include "brand.nowline" ${mode} roadmap:ignore\nconfig\nstyle s\n  bg: brand\n${BODY}`,
            );
            expect(r.diagnostics.map((d) => (d.data as Coded | undefined)?.code)).toContain(
                'NL.E0801',
            );
        },
    );

    it('still reports a forward reference in a file with a config:merge include', async () => {
        const r = await parse(
            `include "brand.nowline"\nconfig\nstyle s\n  bg: brand\ncolor brand light:#fff\n${BODY}`,
        );
        expect(r.diagnostics.map((d) => (d.data as Coded | undefined)?.code)).toContain('NL.E0819');
    });
});

describe('messages', () => {
    const cases: Array<[MessageCode, unknown, string, string]> = [
        [
            'NL.E0813',
            undefined,
            'A color needs an id so bg:, fg: and text: can name it, e.g. color brand "Brand" light:#2f855a dark:#48bb78.',
            `Une couleur a besoin d'un identifiant pour que bg:, fg: et text: puissent la nommer, par exemple color brand "Brand" light:#2f855a dark:#48bb78.`,
        ],
        [
            'NL.E0815',
            { name: 'c' },
            'Color "c" needs a value for at least one theme: light:, dark: or grayscale:.',
            `La couleur «${NBSP}c${NBSP}» a besoin d'une valeur pour au moins un thème${NBSP}: light:, dark: ou grayscale:.`,
        ],
        [
            'NL.E0819',
            { key: 'bg', value: 'brand' },
            'bg: color "brand" is referenced before its declaration. Move "color brand" above this entry.',
            `bg: la couleur «${NBSP}brand${NBSP}» est référencée avant sa déclaration. Déplacez «${NBSP}color brand${NBSP}» au-dessus de cette entrée.`,
        ],
    ];

    it.each(cases)('%s in English and French', (code, arg, en, fr) => {
        const args = (arg === undefined ? [] : [arg]) as never[];
        expect(tr('en-US', code as 'NL.E0813', ...args)).toBe(en);
        expect(tr('fr', code as 'NL.E0813', ...args)).toBe(fr);
    });
});
