// The wave plan of a resolved roadmap (specs/waves.md §5.1, §7.3), and the
// locale helper for coded resolver diagnostics (§7.4). Layout (engines A and C)
// and the exporters read waves through `buildWavePlan` so they agree on
// membership and floors.

import type { AstNode } from 'langium';
import type { ItemDeclaration, SwimlaneDeclaration, WaveDeclaration } from '../generated/ast.js';
import { isItemDeclaration, isSwimlaneDeclaration } from '../generated/ast.js';
import type { MessageArgs } from '../i18n/index.js';
import { tr } from '../i18n/index.js';
import { pieceWavesOf } from './breaks.js';
import type { ResolveDiagnostic, ResolveResult } from './include-resolver.js';
import { resolvedContentLookup } from './include-waves.js';
import { assignWaves, type WaveRefLookup, waveFloorDate } from './waves.js';

/**
 * A resolver diagnostic's text in `locale`: the coded message when the
 * diagnostic carries a code, else its fixed (en-US) message.
 */
export function localizeResolveDiagnostic(locale: string, d: ResolveDiagnostic): string {
    if (d.code === undefined) return d.message;
    // `args` is the rest tuple `acceptTr` stores; the code union does not
    // narrow through the generic, so widen it to one code here.
    return tr(locale, d.code as 'NL.E0202', ...((d.args ?? []) as MessageArgs<'NL.E0202'>));
}

/** A wave's start floor `A_k`: the date and the `after:` element that set it. */
export interface WaveFloor {
    date: string;
    ref: string;
}

/**
 * Waves of a resolved roadmap. Wave indices are **1-based**, as in §5.1
 * (`w_1 … w_n`): wave k is `waves[k - 1]`.
 */
export interface WavePlan {
    /** The root's waves in declaration order. */
    waves: readonly WaveDeclaration[];
    /** Wave id to its 1-based index. */
    index: ReadonlyMap<string, number>;
    /** `A_k` for wave k at `floors[k - 1]`, resolved against the merged content; null: no floor. */
    floors: ReadonlyArray<WaveFloor | null>;
    /**
     * `ew(x)`, 1-based, for every item, group and parallel layout places (the
     * main lanes and each first-level isolated region) that has an effective
     * wave. Absent: background work.
     */
    waveOf: WeakMap<AstNode, number>;
    /** `lw(x)`, 1-based, for every such node with a lead wave. */
    leadOf: WeakMap<AstNode, number>;
    /**
     * The 1-based wave of a member (a leaf item with an effective wave), else
     * undefined. For an item with breaks: the wave of its first piece.
     */
    memberWave(node: AstNode): number | undefined;
    /**
     * The wave of each of an item's pieces, in order (specs/break.md §4.4):
     * one entry per break plus one, computed statically from the item's
     * effective wave and each break's `before:<wave>`; `undefined` entries are
     * background. An item without breaks has one entry. Not an item: `[]`.
     *
     * The list is static: it has an entry for every break whether or not the
     * break later collapses. The resolver (`resolveBreaks`, layout) emits a
     * piece only for work that exists, so its pieces map onto this list by
     * break index: piece `i` of the resolver is the stretch of work between
     * break `i - 1` and break `i`, and a collapsed break contributes no piece
     * of its own (the work on both sides belongs to the entries the plan gives
     * the surrounding breaks). Walk the breaks in order and, for each one that
     * emits a piece, read `pieceWaves(item)[breakIndexOfThatPiece]`.
     */
    pieceWaves(item: AstNode): ReadonlyArray<number | undefined>;
    /** True for a member of wave `k` (1-based), or of any wave when `k` is omitted. */
    isMember(node: AstNode, k?: number): boolean;
}

/**
 * The wave plan of a resolved roadmap, or undefined when the root declares
 * no waves (callers then do nothing). Membership covers the merged main
 * lanes and each first-level isolated region; a region's `wave:x` maps to the
 * root's wave with the same id, which include rule 12 guarantees exists.
 */
export function buildWavePlan(resolved: ResolveResult): WavePlan | undefined {
    const { content } = resolved;
    const waves = [...(content.waves?.values() ?? [])];
    if (waves.length === 0) return undefined;

    const index = new Map<string, number>();
    waves.forEach((w, i) => {
        index.set(w.name as string, i + 1);
    });
    const lookup = resolvedContentLookup(content);
    const floors = waves.map((w) => waveFloorDate(w, lookup));

    const waveOf = new WeakMap<AstNode, number>();
    const leadOf = new WeakMap<AstNode, number>();
    const assign = (lanes: readonly SwimlaneDeclaration[]): void => {
        const a = assignWaves(lanes, index);
        for (const [node, k] of a.waveOf) waveOf.set(node, k);
        for (const [node, k] of a.leadOf) leadOf.set(node, k);
    };
    assign([...content.swimlanes.values()]);
    for (const region of content.isolatedRegions) {
        assign([...region.content.swimlanes.values()]);
    }

    const memberWave = (node: AstNode): number | undefined =>
        isItemDeclaration(node) ? waveOf.get(node) : undefined;
    const names = waves.map((w) => w.name as string);
    // An item in an isolated region resolves that region's declarations, not the host's.
    const regionLookups = new Map<AstNode, WaveRefLookup>();
    for (const region of content.isolatedRegions) {
        const regionLookup = resolvedContentLookup(region.content);
        for (const lane of region.content.swimlanes.values()) regionLookups.set(lane, regionLookup);
    }
    const lookupFor = (node: AstNode): WaveRefLookup => {
        if (regionLookups.size === 0) return lookup;
        let top: AstNode = node;
        while (top.$container && !isSwimlaneDeclaration(top)) top = top.$container;
        return regionLookups.get(top) ?? lookup;
    };
    const pieceCache = new WeakMap<ItemDeclaration, ReadonlyArray<number | undefined>>();
    const pieceWaves = (node: AstNode): ReadonlyArray<number | undefined> => {
        if (!isItemDeclaration(node)) return [];
        let pieces = pieceCache.get(node);
        if (!pieces) {
            pieces = pieceWavesOf(node, { ids: index, names, waveOf }, lookupFor(node));
            pieceCache.set(node, pieces);
        }
        return pieces;
    };
    return {
        waves,
        index,
        floors,
        waveOf,
        leadOf,
        memberWave,
        pieceWaves,
        isMember: (node, k) =>
            pieceWaves(node).some((w) => w !== undefined && (k === undefined || w === k)),
    };
}
