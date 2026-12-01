// Break diagnostics (NL.E1200-E1205, specs/break.md §5): en-US is asserted
// verbatim against the spec's message table; fr is asserted structurally (every
// variant renders and follows the U+00A0 punctuation convention of messages.fr.ts).

import { describe, expect, it } from 'vitest';
import { ALL_CODES, type MessageCode } from '../../src/i18n/codes.js';
import { type MessageArgs, tr } from '../../src/i18n/index.js';
import { messages as frMessages } from '../../src/i18n/messages.fr.js';

const en = <K extends MessageCode>(code: K, ...args: MessageArgs<K>) => tr('en-US', code, ...args);
const fr = <K extends MessageCode>(code: K, ...args: MessageArgs<K>) => tr('fr', code, ...args);

const BREAK_CODES = [
    'NL.E1200',
    'NL.E1201',
    'NL.E1202',
    'NL.E1203',
    'NL.E1204',
    'NL.E1205',
] as const;

describe('break codes are registered', () => {
    it('lists every break code in ALL_CODES and in the French bundle', () => {
        for (const code of BREAK_CODES) {
            expect(ALL_CODES).toContain(code);
            expect(frMessages[code]).toBeTypeOf('function');
        }
    });
});

describe('NL.E1200', () => {
    it('too-few', () => {
        expect(
            en('NL.E1200', { reason: 'too-few', count: 1, missing: ['before', 'duration'] }),
        ).toBe(
            'A break needs exactly two of after:, before: and duration: to fix its window; this one has 1. Add one of before: or duration:.',
        );
        expect(
            en('NL.E1200', {
                reason: 'too-few',
                count: 0,
                missing: ['after', 'before', 'duration'],
            }),
        ).toBe(
            'A break needs exactly two of after:, before: and duration: to fix its window; this one has 0. Add two of after:, before: or duration:.',
        );
    });
    it('too-many', () => {
        expect(en('NL.E1200', { reason: 'too-many' })).toBe(
            'A break takes exactly two of after:, before: and duration:; this one has all three. Remove one: two already fix the window.',
        );
    });
    it('repeated', () => {
        expect(en('NL.E1200', { reason: 'repeated', key: 'duration' })).toBe(
            'A break takes each of after:, before: and duration: at most once; this one repeats duration:. Remove the extra duration:.',
        );
    });
});

describe('NL.E1201', () => {
    it('size', () => {
        expect(en('NL.E1201', { reason: 'size' })).toBe(
            '"size:" is not allowed on a break: a pause has no effort. Keep the work on the item and give the pause a length with duration:.',
        );
    });
    it('wave', () => {
        expect(en('NL.E1201', { reason: 'wave' })).toBe(
            '"wave:" is not allowed on a break. To resume in a later wave, use before:<wave>: the pause ends when that wave opens.',
        );
    });
    it('other', () => {
        expect(en('NL.E1201', { reason: 'other', key: 'owner' })).toBe(
            '"owner:" is not allowed on a break; only after:, before: and duration: describe a pause.',
        );
    });
});

describe('NL.E1202', () => {
    it('two-splits', () => {
        expect(en('NL.E1202', { reason: 'two-splits', a: '1w', b: '20%' })).toBe(
            "after:1w and before:20% are both offsets into the item's work, so they name two split points. Give one a date, an anchor, a milestone or a wave, or use duration:.",
        );
    });
    it('two-stops', () => {
        expect(en('NL.E1202', { reason: 'two-stops', a: '1w', b: 'legal' })).toBe(
            'before:1w and after:legal both say when the pause starts. Pair before:<offset> with duration:, or after:<reference> with before:<reference>.',
        );
    });
});

describe('NL.E1203', () => {
    it('zero, percent and list', () => {
        expect(en('NL.E1203', { reason: 'zero', key: 'duration', value: '0w' })).toBe(
            '0w is not a valid break duration: a pause or offset must be longer than zero.',
        );
        expect(en('NL.E1203', { reason: 'percent', key: 'after', value: '120%' })).toBe(
            '120% is not a valid break after: a percent must be above 0% and at most 100%.',
        );
        expect(en('NL.E1203', { reason: 'list', key: 'before', value: '1w' })).toBe(
            '1w is not a valid break before: an offset cannot be one element of a list.',
        );
        expect(
            en('NL.E1203', { reason: 'duration-list', key: 'duration', value: '[1w, 2w]' }),
        ).toBe('[1w, 2w] is not a valid break duration: a duration is a single value, not a list.');
    });
});

describe('NL.E1204', () => {
    it('not-later', () => {
        expect(
            en('NL.E1204', { reason: 'not-later', name: 'a', value: 'build', current: 'launch' }),
        ).toBe(
            'Break on "a" names wave "build", but the work before it is in wave "launch". Name a later wave, or remove the wave from before:.',
        );
    });
    it('after-wave', () => {
        expect(
            en('NL.E1204', { reason: 'after-wave', name: 'a', value: 'launch', wave: 'build' }),
        ).toBe(
            'after:launch on a break of "a" is not allowed because "a" is in wave "build". Use an offset such as after:2w.',
        );
    });
    it('container-wave', () => {
        expect(
            en('NL.E1204', {
                reason: 'container-wave',
                name: 'a',
                value: 'build',
                wave: 'foundations',
                container: 'group',
            }),
        ).toBe(
            'Break on "a" names wave "build", but "a" takes wave "foundations" from its enclosing group. Put wave: on the item instead of the group.',
        );
        expect(
            en('NL.E1204', {
                reason: 'container-wave',
                name: 'a',
                value: 'build',
                wave: 'foundations',
                container: 'parallel',
            }),
        ).toContain(
            'from its enclosing parallel block. Put wave: on the item instead of the parallel block.',
        );
    });
});

describe('NL.E1205', () => {
    it('floating-milestone', () => {
        expect(
            en('NL.E1205', { reason: 'floating-milestone', key: 'before', ref: 'm', name: 'a' }),
        ).toBe(
            'before:m on a break of "a" refers to milestone "m", which has no date. Floating milestones are placed after all work, so a break cannot read when it happens. Use a dated milestone, an anchor, a date or a wave.',
        );
    });
    it('swimlane', () => {
        expect(en('NL.E1205', { reason: 'swimlane', key: 'after', ref: 's', name: 'a' })).toBe(
            'after:s on a break of "a" refers to swimlane "s". A swimlane is not a schedule target: nothing starts or finishes against it, so a break cannot read when it happens. Use an item, group, parallel, milestone, anchor, date or wave.',
        );
    });
    it('enclosing', () => {
        expect(en('NL.E1205', { reason: 'enclosing', ref: 'g', name: 'a' })).toBe(
            'before:g on a break of "a" refers to "g", which contains "a". It starts no later than "a", so the pause would end before it began. Use a date, an anchor, a milestone, a wave or work outside "g".',
        );
    });
});

describe('French bundle', () => {
    const samples: Array<[MessageCode, string]> = [
        [
            'NL.E1200',
            fr('NL.E1200', { reason: 'too-few', count: 1, missing: ['before', 'duration'] }),
        ],
        [
            'NL.E1200',
            fr('NL.E1200', {
                reason: 'too-few',
                count: 0,
                missing: ['after', 'before', 'duration'],
            }),
        ],
        ['NL.E1200', fr('NL.E1200', { reason: 'too-many' })],
        ['NL.E1200', fr('NL.E1200', { reason: 'repeated', key: 'after' })],
        ['NL.E1201', fr('NL.E1201', { reason: 'size' })],
        ['NL.E1201', fr('NL.E1201', { reason: 'wave' })],
        ['NL.E1201', fr('NL.E1201', { reason: 'other', key: 'owner' })],
        ['NL.E1202', fr('NL.E1202', { reason: 'two-splits', a: '1w', b: '2w' })],
        ['NL.E1202', fr('NL.E1202', { reason: 'two-stops', a: '1w', b: 'legal' })],
        ['NL.E1203', fr('NL.E1203', { reason: 'zero', key: 'after', value: '0w' })],
        ['NL.E1203', fr('NL.E1203', { reason: 'percent', key: 'after', value: '0%' })],
        ['NL.E1203', fr('NL.E1203', { reason: 'list', key: 'before', value: '1w' })],
        [
            'NL.E1203',
            fr('NL.E1203', { reason: 'duration-list', key: 'duration', value: '[1w, 2w]' }),
        ],
        ['NL.E1204', fr('NL.E1204', { reason: 'not-later', name: 'a', value: 'b', current: 'c' })],
        ['NL.E1204', fr('NL.E1204', { reason: 'after-wave', name: 'a', value: 'b', wave: 'c' })],
        [
            'NL.E1204',
            fr('NL.E1204', {
                reason: 'container-wave',
                name: 'a',
                value: 'b',
                wave: 'c',
                container: 'parallel',
            }),
        ],
        [
            'NL.E1205',
            fr('NL.E1205', { reason: 'floating-milestone', key: 'after', ref: 'm', name: 'a' }),
        ],
        ['NL.E1205', fr('NL.E1205', { reason: 'swimlane', key: 'before', ref: 's', name: 'a' })],
        ['NL.E1205', fr('NL.E1205', { reason: 'enclosing', ref: 'g', name: 'a' })],
    ];

    it('renders every variant in French, not in English', () => {
        for (const [code, text] of samples) {
            expect(text, code).not.toBe(code);
            expect(text, code).not.toMatch(/\bis not allowed\b|\bBreak on\b|\bA break\b/);
        }
    });

    it('puts a no-break space before a colon, semicolon or question mark in prose', () => {
        for (const [code, text] of samples) {
            // A French colon or semicolon is preceded by U+00A0, except inside a key such as after:.
            expect(text, code).not.toMatch(/[a-zé)] [:;?!]/);
        }
    });
});
