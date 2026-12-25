// A Map that can be put back as it was. Each `set` logs what it replaced, so
// going back costs what was written since, however much the map holds.
// Placement places a child, takes it back and places it again, per child
// (`nodes/row-equalize.ts`); copying the maps for that costs time and memory
// that grow with the square of the number of children.

/** One `set` that `rewind` took back, kept so `replay` can make it again. */
export type MapWrite<K, V> = readonly [key: K, value: V];

/**
 * A mark is the length of the log: `rewind` returns the map, its insertion
 * order included, to what it held at the mark. A mark stays good until the
 * map is rewound past it. Entries can't be removed, which would lose their
 * place in that order.
 */
export class JournaledMap<K, V extends NonNullable<unknown>> extends Map<K, V> {
    /** Per `set`: the key, and its value before (undefined for a new key). */
    private readonly log: [K, V | undefined][] = [];
    private hidden: ReadonlySet<K> | undefined;

    constructor(entries?: Iterable<readonly [K, V]>) {
        super();
        // Past `set`: what the map starts with is never taken back.
        for (const [key, value] of entries ?? []) super.set(key, value);
    }

    override get(key: K): V | undefined {
        return this.hidden?.has(key) ? undefined : super.get(key);
    }

    /** Run `read` with `get` answering as if `keys` had never been set. */
    withHidden<T>(keys: ReadonlySet<K>, read: () => T): T {
        const outer = this.hidden;
        this.hidden = outer ? new Set([...outer, ...keys]) : keys;
        try {
            return read();
        } finally {
            this.hidden = outer;
        }
    }

    override set(key: K, value: V): this {
        this.log.push([key, super.get(key)]);
        return super.set(key, value);
    }

    override delete(_key: K): boolean {
        throw new Error('JournaledMap: entries cannot be deleted');
    }

    override clear(): void {
        throw new Error('JournaledMap: entries cannot be cleared');
    }

    mark(): number {
        return this.log.length;
    }

    /** Take back every `set` since `mark`, adding each to `taken`, newest first. */
    rewind(mark: number, taken?: MapWrite<K, V>[]): void {
        while (this.log.length > mark) {
            const [key, before] = this.log.pop() as [K, V | undefined];
            taken?.push([key, super.get(key) as V]);
            if (before === undefined) super.delete(key);
            else super.set(key, before);
        }
    }

    /** Make the writes `rewind` took back again, from the same mark. */
    replay(taken: readonly MapWrite<K, V>[]): void {
        for (let i = taken.length - 1; i >= 0; i--) this.set(taken[i][0], taken[i][1]);
    }
}
