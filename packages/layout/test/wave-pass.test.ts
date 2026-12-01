import type { ItemDeclaration, WavePlan } from '@nowline/core';
import { describe, expect, it } from 'vitest';
import { WavePass } from '../src/wave-barrier.js';

// A plan stub with three waves; WavePass reads only `waves.length`, `leadOf`.
const plan = { waves: [{}, {}, {}], leadOf: new WeakMap() } as unknown as WavePlan;
const item = (name: string) => ({ $type: 'ItemDeclaration', name }) as unknown as ItemDeclaration;

describe('WavePass per piece (specs/break.md §4.4)', () => {
    it('floors a piece by the wave it is given', () => {
        const pass = new WavePass(plan, [0, 10, 30]);
        const a = item('a');
        expect(pass.floor(a, 1)).toBe(0);
        expect(pass.floor(a, 3)).toBe(30);
        expect(pass.apply(a, 2, 4)).toBe(10);
        expect(pass.apply(a, 2, 40)).toBe(40);
        expect(pass.floor(a, undefined)).toBeUndefined();
        expect(pass.apply(a, undefined, 7)).toBe(7);
    });

    it('accumulates each piece into its own wave, counting an item once per wave', () => {
        const pass = new WavePass(plan, [0, 10, 30]);
        const a = item('a');
        pass.accumulate(a, 1, 5);
        pass.accumulate(a, 1, 8);
        pass.accumulate(a, 3, 50);
        expect(pass.memberEnd).toEqual([8, -Infinity, 50]);
        expect(pass.memberCount).toEqual([1, 0, 1]);
        expect(pass.binding[0]).toBe(a);
        expect(pass.binding[2]).toBe(a);
    });

    it('ignores a background piece', () => {
        const pass = new WavePass(plan, [0, 10, 30]);
        pass.accumulate(item('a'), undefined, 99);
        expect(pass.memberEnd).toEqual([-Infinity, -Infinity, -Infinity]);
        expect(pass.memberCount).toEqual([0, 0, 0]);
    });

    it('counts two items in one wave twice', () => {
        const pass = new WavePass(plan, [0, 10, 30]);
        pass.accumulate(item('a'), 2, 12);
        pass.accumulate(item('b'), 2, 20);
        expect(pass.memberCount[1]).toBe(2);
        expect(pass.memberEnd[1]).toBe(20);
    });
});
