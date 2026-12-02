// The scale block takes `label-every` only (r1.f13). `name:` and `label:` were
// documented (specs/dsl.md, Config Section) but no layout path read them, so
// they draw NL.W0700 like any other key the block does not take, and a file
// that had them renders the same without.

import { describe, expect, it } from 'vitest';
import { check } from './wave-fixtures.js';

const ROADMAP = 'roadmap r "R" start:2026-01-05 scale:1w\nswimlane s\n  item x duration:1w\n';
const scale = (...lines: string[]) =>
    `nowline v1\n\nconfig\n\nscale\n${lines.join('\n')}\n\n${ROADMAP}`;

const w0700 = async (src: string) => (await check(src)).filter((d) => d.code === 'NL.W0700');

describe('scale block: name: and label: (r1.f13)', () => {
    it('warns NL.W0700 on label:, at the key', async () => {
        const found = await w0700(scale('  label: "Sprint {n}"'));
        expect(found.map((d) => [d.line, d.severity])).toEqual([[6, 'warning']]);
        expect(found[0].message).toBe(
            'Unknown property "label" on scale. The renderer ignores it.',
        );
    });

    it('warns NL.W0700 on name:', async () => {
        const found = await w0700(scale('  name: sprints'));
        expect(found.map((d) => [d.line, d.severity])).toEqual([[6, 'warning']]);
        expect(found[0].message).toBe('Unknown property "name" on scale. The renderer ignores it.');
    });

    it('warns once per key and leaves label-every alone', async () => {
        const found = await w0700(scale('  name: sprints', '  label-every: 2', '  label: "S{n}"'));
        expect(found.map((d) => d.line)).toEqual([6, 8]);
    });

    it('is only a warning: nothing fails', async () => {
        const ds = await check(scale('  name: sprints', '  label: "S{n}"'));
        expect(ds.filter((d) => d.severity === 'error')).toEqual([]);
    });

    it('label-every alone is silent', async () => {
        expect(await check(scale('  label-every: 4'))).toEqual([]);
    });

    it('suggests the near miss for a mistyped key', async () => {
        const found = await w0700(scale('  label-evry: 2'));
        expect(found[0].message).toContain('Did you mean "label-every"?');
    });
});
