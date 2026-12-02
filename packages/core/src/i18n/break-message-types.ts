// Argument shapes for the break diagnostics (NL.E1200-E1205, specs/break.md
// §5). Every message takes exactly one object, as the wave messages do, and the
// variants are a discriminated union on `reason` so each bundle renders its own
// prose.

/** A group or parallel that gives its items a wave (`NL.E1204 container-wave`). */
export type BreakContainerKind = 'group' | 'parallel';

export type E1200Args =
    | {
          reason: 'too-few';
          /** How many of after:, before: and duration: the break has (0 or 1). */
          count: number;
          /** The ones it lacks, in the order after, before, duration. */
          missing: Array<'after' | 'before' | 'duration'>;
      }
    | { reason: 'too-many' }
    | { reason: 'repeated'; key: 'after' | 'before' | 'duration' };

export type E1201Args = { reason: 'size' } | { reason: 'wave' } | { reason: 'other'; key: string };

export type E1202Args = { reason: 'two-splits' | 'two-stops'; a: string; b: string };

export type E1203Args = {
    reason: 'zero' | 'percent' | 'list' | 'duration-list';
    key: 'after' | 'before' | 'duration';
    value: string;
};

export type E1204Args =
    | { reason: 'not-later'; name: string; value: string; current: string }
    | { reason: 'after-wave'; name: string; value: string; wave: string }
    | {
          reason: 'container-wave';
          name: string;
          value: string;
          wave: string;
          container: BreakContainerKind;
      };

export type E1205Args =
    | { reason: 'floating-milestone'; key: 'after' | 'before'; ref: string; name: string }
    | {
          reason: 'not-schedulable';
          key: 'after' | 'before';
          ref: string;
          name: string;
          type: string;
      }
    | { reason: 'enclosing'; ref: string; name: string };
