import { describe, expect, it } from 'vitest';
import {
    decodeEntities,
    parseSvg,
    parseViewBox,
    type SvgElement,
    svgContentSize,
} from '../src/svg-parse.js';

const kids = (el: SvgElement): SvgElement[] =>
    el.children.filter((c): c is SvgElement => typeof c !== 'string');

describe('parseSvg', () => {
    it('reads elements, attributes with either quote, self-closing tags and text', () => {
        const root = parseSvg(
            `<?xml version="1.0"?><!DOCTYPE svg><svg xmlns="http://www.w3.org/2000/svg" width='10' height="20"><!-- c --><g data-id="a"><rect x="1"/><text>Hi &amp; <tspan>there</tspan></text></g></svg>`,
        );
        expect(root.attrs).toMatchObject({ width: '10', height: '20' });
        const g = kids(root)[0];
        expect(g.attrs['data-id']).toBe('a');
        expect(kids(g).map((k) => k.name)).toEqual(['rect', 'text']);
        const text = kids(g)[1];
        expect(text.children[0]).toBe('Hi & ');
        expect((text.children[1] as SvgElement).children).toEqual(['there']);
    });

    it('keeps a > inside a quoted attribute value, and decodes attribute entities', () => {
        const root = parseSvg(
            '<svg><text aria-label="a &gt; b &quot;q&quot;" data-x="1>2">x</text></svg>',
        );
        expect(kids(root)[0].attrs['aria-label']).toBe('a > b "q"');
        expect(kids(root)[0].attrs['data-x']).toBe('1>2');
    });

    it('reads CDATA as text and ignores a stray close tag', () => {
        const root = parseSvg('<svg><text><![CDATA[a < b]]></text></b><rect/></svg>');
        expect(kids(root)[0].children).toEqual(['a < b']);
        expect(kids(root)).toHaveLength(2);
    });

    it('finds the svg root after a prolog and throws when there is none', () => {
        expect(parseSvg('<!-- x --><svg/>').name).toBe('svg');
        expect(() => parseSvg('<div/>')).toThrow(/no <svg> root/);
    });
});

describe('decodeEntities', () => {
    it('decodes named and numeric references and leaves unknown ones', () => {
        expect(decodeEntities('&lt;&gt;&amp;&quot;&apos;&#65;&#x42;&bogus;&#xZZ;')).toBe(
            '<>&"\'AB&bogus;&#xZZ;',
        );
    });
});

describe('svgContentSize', () => {
    it('prefers width and height, else the viewBox', () => {
        expect(
            svgContentSize(parseSvg('<svg width="10.5" height="20" viewBox="0 0 1 1"/>')),
        ).toEqual({ width: 10.5, height: 20 });
        expect(svgContentSize(parseSvg('<svg viewBox="0 0 30 40"/>'))).toEqual({
            width: 30,
            height: 40,
        });
        expect(() => svgContentSize(parseSvg('<svg/>'))).toThrow(/no width\/height or viewBox/);
    });

    it('parses a viewBox with commas and rejects a bad one', () => {
        expect(parseViewBox('0,0,10,20')).toEqual({ x: 0, y: 0, width: 10, height: 20 });
        expect(parseViewBox('0 0 0 20')).toBeUndefined();
        expect(parseViewBox('a b c d')).toBeUndefined();
    });
});
