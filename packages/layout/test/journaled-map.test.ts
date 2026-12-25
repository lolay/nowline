import { describe, expect, it } from 'vitest';
import { JournaledMap, type MapWrite } from '../src/journaled-map.js';

describe('JournaledMap', () => {
    it('rewinds to a mark, insertion order included, and replays what it took back', () => {
        const map = new JournaledMap<string, number>([
            ['a', 1],
            ['b', 2],
        ]);
        const mark = map.mark();
        map.set('c', 3).set('a', 4).set('c', 5);
        const taken: MapWrite<string, number>[] = [];
        map.rewind(mark, taken);
        expect([...map]).toEqual([
            ['a', 1],
            ['b', 2],
        ]);
        map.replay(taken);
        expect([...map]).toEqual([
            ['a', 4],
            ['b', 2],
            ['c', 5],
        ]);
        // The replayed writes are logged again, so the mark still holds.
        map.rewind(mark);
        expect([...map]).toEqual([
            ['a', 1],
            ['b', 2],
        ]);
    });

    it('answers as if a hidden key were unset, and still rewinds to its value', () => {
        const map = new JournaledMap<string, number>([['a', 1]]);
        const mark = map.mark();
        map.withHidden(new Set(['a']), () => {
            expect(map.get('a')).toBeUndefined();
            map.set('a', 2);
        });
        expect(map.get('a')).toBe(2);
        map.rewind(mark);
        expect(map.get('a')).toBe(1);
    });

    it('refuses to drop an entry, which would lose its place in the order', () => {
        const map = new JournaledMap<string, number>([['a', 1]]);
        expect(() => map.delete('a')).toThrow();
        expect(() => map.clear()).toThrow();
    });
});
