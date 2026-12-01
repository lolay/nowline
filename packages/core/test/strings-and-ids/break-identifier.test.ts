import {
    createDefaultCoreModule,
    createDefaultSharedCoreModule,
    EmptyFileSystem,
    inject,
} from 'langium';
import { afterAll, beforeAll, describe, expect, it, type MockInstance, vi } from 'vitest';
import {
    type EntityProperty,
    isItemDeclaration,
    isSwimlaneDeclaration,
    type NowlineFile,
    type SwimlaneContent,
} from '../../src/generated/ast.js';
import {
    NowlineGeneratedModule,
    NowlineGeneratedSharedModule,
} from '../../src/generated/module.js';
import { NowlineModule } from '../../src/language/nowline-module.js';
import { getServices, parse } from '../helpers.js';

// specs/break.md §3.1 and §3.5: `break` is a grammar keyword, so the lexer prefers it
// over ID. The EntityName rule and the `| 'break'` value-rule alternatives re-admit the
// bare word everywhere a v1 file could already write it (the `wave` precedent).

const consoleSpies: MockInstance[] = [];
beforeAll(() => {
    consoleSpies.push(
        vi.spyOn(console, 'warn'),
        vi.spyOn(console, 'error'),
        vi.spyOn(console, 'log'),
    );
});
afterAll(() => {
    for (const spy of consoleSpies) spy.mockRestore();
});

function ambiguityMessages(): string[] {
    return consoleSpies
        .flatMap((spy) => spy.mock.calls)
        .map((args) => args.map(String).join(' '))
        .filter((msg) => /ambigu/i.test(msg));
}

async function parseClean(input: string): Promise<NowlineFile> {
    const r = await parse(input, { validate: false });
    expect(r.lexerErrors).toEqual([]);
    expect(r.parserErrors).toEqual([]);
    expect(ambiguityMessages()).toEqual([]);
    return r.ast;
}

function firstLane(ast: NowlineFile) {
    const lane = ast.roadmapEntries.find(isSwimlaneDeclaration);
    if (!lane) throw new Error('expected a swimlane');
    return lane;
}

function firstItem(content: SwimlaneContent[]) {
    const item = content.find(isItemDeclaration);
    if (!item) throw new Error('expected an item');
    return item;
}

function prop(properties: EntityProperty[], key: string): EntityProperty {
    const p = properties.find((x) => x.key === key);
    if (!p) throw new Error(`expected a ${key}: property`);
    return p;
}

const HEAD = 'roadmap r\nswimlane s\n';

describe('`break` lines under an item', () => {
    it('parses a description followed by breaks, in document order', async () => {
        const ast = await parseClean(
            `${HEAD}  item a duration:6w\n    description "Why"\n    break after:2w duration:1w\n    break after:1w before:launch\n`,
        );
        const item = firstItem(firstLane(ast).content);
        expect(item.description?.text).toBe('Why');
        expect(item.breaks.map((b) => b.$type)).toEqual(['BreakDeclaration', 'BreakDeclaration']);
        expect(item.breaks[0].properties.map((p) => p.key)).toEqual(['after', 'duration']);
        expect(prop(item.breaks[0].properties, 'after').value).toBe('2w');
        expect(item.breaks[1].properties.map((p) => p.key)).toEqual(['after', 'before']);
        expect(prop(item.breaks[1].properties, 'before').value).toBe('launch');
    });

    it('parses breaks with no description', async () => {
        const ast = await parseClean(
            `${HEAD}  item a duration:6w\n    break after:2w duration:1w\n`,
        );
        const item = firstItem(firstLane(ast).content);
        expect(item.description).toBeUndefined();
        expect(item.breaks).toHaveLength(1);
    });

    it('parses an item with a description and no break, and an item with neither', async () => {
        const ast = await parseClean(
            `${HEAD}  item a duration:1w\n    description "Why"\n  item b duration:1w\n`,
        );
        const [a, b] = firstLane(ast).content.filter(isItemDeclaration);
        expect(a.description?.text).toBe('Why');
        expect(a.breaks).toEqual([]);
        expect(b.description).toBeUndefined();
        expect(b.breaks).toEqual([]);
    });

    it('leaves the next item a sibling after an item with breaks', async () => {
        const ast = await parseClean(
            `${HEAD}  item a duration:4w\n    break after:2w duration:1w\n  item b duration:1w\n`,
        );
        const items = firstLane(ast).content.filter(isItemDeclaration);
        expect(items.map((i) => i.name)).toEqual(['a', 'b']);
        expect(items[1].breaks).toEqual([]);
    });

    it('parses breaks on an item inside a group and a parallel', async () => {
        const ast = await parseClean(
            `${HEAD}  group g\n    item a duration:4w\n      break after:2w duration:1w\n  parallel\n    item b duration:4w\n      break after:2w duration:1w\n`,
        );
        const lane = firstLane(ast);
        const group = lane.content.find((c) => c.$type === 'GroupBlock') as unknown as {
            content: SwimlaneContent[];
        };
        expect(firstItem(group.content).breaks).toHaveLength(1);
        const par = lane.content.find((c) => c.$type === 'ParallelBlock') as unknown as {
            content: SwimlaneContent[];
        };
        expect(firstItem(par.content).breaks).toHaveLength(1);
    });

    it('rejects a break before the description', async () => {
        const r = await parse(
            `${HEAD}  item a duration:4w\n    break after:2w duration:1w\n    description "Why"\n`,
            { validate: false },
        );
        expect(r.parserErrors.length).toBeGreaterThan(0);
    });

    it('rejects a titled break', async () => {
        const r = await parse(`${HEAD}  item a duration:4w\n    break "Pause" after:2w\n`, {
            validate: false,
        });
        expect(r.parserErrors.length).toBeGreaterThan(0);
    });

    it('rejects `default break`', async () => {
        const r = await parse(`config\ndefault break duration:1w\nroadmap r\n`, {
            validate: false,
        });
        expect(r.parserErrors.length).toBeGreaterThan(0);
    });

    it('rejects a break outside an item block', async () => {
        const r = await parse(`${HEAD}  break after:2w duration:1w\n`, { validate: false });
        expect(r.parserErrors.length).toBeGreaterThan(0);
    });
});

describe('`break` as a bare word (v1 compatibility)', () => {
    it('lexes `break` as a keyword, `break:` as a property key, and `breaks`, `break-1` as ID', () => {
        const lexer = getServices().Nowline.parser.Lexer;
        const result = lexer.tokenize('break breaks break-1 breakfast break:');
        expect(result.errors).toEqual([]);
        expect(result.tokens.map((t) => [t.image, t.tokenType.name])).toEqual([
            ['break', 'break'],
            ['breaks', 'ID'],
            ['break-1', 'ID'],
            ['breakfast', 'ID'],
            ['break:', 'PROPERTY_KEY_WITH_COLON'],
        ]);
    });

    it('accepts `item break`', async () => {
        const ast = await parseClean(`${HEAD}  item break duration:1w\n`);
        const item = firstItem(firstLane(ast).content);
        expect(item.name).toBe('break');
        expect(item.breaks).toEqual([]);
    });

    it('accepts `item breaks` and `item break-1` as ordinary ids', async () => {
        const ast = await parseClean(
            `${HEAD}  item breaks duration:1w\n  item break-1 duration:1w\n`,
        );
        const items = firstLane(ast).content.filter(isItemDeclaration);
        expect(items.map((i) => i.name)).toEqual(['breaks', 'break-1']);
    });

    it('accepts `swimlane break` and `style break` used as `style:break`', async () => {
        const ast = await parseClean(
            'config\nstyle break\n  bg: blue\nroadmap r\nswimlane break "Break"\n  item a duration:1w style:break\n',
        );
        const lane = firstLane(ast);
        expect(lane.name).toBe('break');
        expect(prop(firstItem(lane.content).properties, 'style').value).toBe('break');
    });

    it('accepts `break` as a value: `after:break`, `owner:break`, `labels:[break]`', async () => {
        const ast = await parseClean(
            `${HEAD}  item a duration:1w owner:break labels:[break, x]\n  item b duration:1w after:break\n`,
        );
        const [a, b] = firstLane(ast).content.filter(isItemDeclaration);
        expect(prop(a.properties, 'owner').value).toBe('break');
        expect(prop(a.properties, 'labels').values).toEqual(['break', 'x']);
        expect(prop(b.properties, 'after').value).toBe('break');
    });

    it('accepts `break` as a value inside a break line', async () => {
        const ast = await parseClean(
            `${HEAD}  item break duration:4w\n    break after:2w before:break\n`,
        );
        const item = firstItem(firstLane(ast).content);
        expect(prop(item.breaks[0].properties, 'before').value).toBe('break');
    });

    it('accepts `break` as a config block value', async () => {
        await parseClean('config\nscale\n  name: break\nroadmap r\n');
    });
});

describe('grammar self-analysis', () => {
    // Langium skips Chevrotain's grammar validations by default, so an ambiguous
    // alternation introduced by a keyword would otherwise go unreported. Build the
    // parser with validations on, using the same lookahead config as production.
    it('reports no parser definition errors with validations enabled', () => {
        const productionConfig = NowlineModule.parser?.ParserConfig;
        if (typeof productionConfig !== 'function') throw new Error('expected a ParserConfig');
        const shared = inject(
            createDefaultSharedCoreModule(EmptyFileSystem),
            NowlineGeneratedSharedModule,
        );
        const services = inject(createDefaultCoreModule({ shared }), NowlineGeneratedModule, {
            ...NowlineModule,
            parser: {
                ...NowlineModule.parser,
                ParserConfig: () => ({ ...productionConfig({} as never), skipValidations: false }),
            },
        });
        // Chevrotain throws "Parser Definition Errors detected" from performSelfAnalysis.
        expect(() => services.parser.LangiumParser).not.toThrow();
        const r = services.parser.LangiumParser.parse(
            'roadmap r\nswimlane s\n  item a duration:4w\n    description "Why"\n    break after:2w duration:1w\n',
        );
        expect(r.parserErrors).toEqual([]);
    });
});
