import { describe, expect, it } from 'vitest';
import { resolveDiagnosticCode } from '../../src/diagnostics/index.js';
import { tr } from '../../src/i18n/index.js';
import { errorMessages, parse, warningMessages } from '../helpers.js';

function hasError(diags: ReturnType<typeof errorMessages>, pattern: RegExp): boolean {
    return diags.some((m) => pattern.test(m));
}

describe('validation rules', () => {
    it('Rule 1: empty file emits no errors', async () => {
        const r = await parse('', { validate: true });
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('Rule 2: duplicate identifiers within a file are an error', async () => {
        const r = await parse(
            `roadmap r\nswimlane s\n  item x duration:1w\n  item x duration:2w\n`,
        );
        expect(hasError(errorMessages(r.diagnostics), /Duplicate identifier/i)).toBe(true);
    });

    it('Rule 3: entity without id or title is an error', async () => {
        const r = await parse(`roadmap r\nswimlane s\n  item duration:1w\n`);
        expect(hasError(errorMessages(r.diagnostics), /identifier.*title/i)).toBe(true);
    });

    it('Rule 4: config after roadmap is rejected', async () => {
        const r = await parse(
            `roadmap r\nswimlane s\n  item x duration:1w\nconfig\nscale\n  label-every: 2\n`,
        );
        expect(r.parserErrors.length + errorMessages(r.diagnostics).length).toBeGreaterThan(0);
    });

    it('Rule 4 / Issue #1: 2+ includes with config:isolate and a config block validate cleanly', async () => {
        const r = await parse(
            `nowline v1\n` +
                `include "./child-a.nowline" config:isolate roadmap:isolate\n` +
                `include "./child-b.nowline" config:isolate roadmap:isolate\n` +
                `config\n` +
                `default item shadow:subtle\n` +
                `roadmap parent "Parent" start:2026-01-05 scale:1w calendar:business\n` +
                `swimlane parent-lane "Parent"\n` +
                `  item parent-item "Parent item" duration:1w\n`,
        );
        expect(
            hasError(errorMessages(r.diagnostics), /Include declarations must appear before/i),
        ).toBe(false);
    });

    it('Rule 4: config block placed after roadmap is rejected even when an include uses config:isolate', async () => {
        const r = await parse(
            `nowline v1\n` +
                `include "./child-a.nowline" config:isolate roadmap:isolate\n` +
                `roadmap parent "Parent" start:2026-01-05 scale:1w calendar:business\n` +
                `swimlane parent-lane "Parent"\n` +
                `  item parent-item "Parent item" duration:1w\n` +
                `config\n` +
                `default item shadow:subtle\n`,
        );
        expect(r.parserErrors.length + errorMessages(r.diagnostics).length).toBeGreaterThan(0);
    });

    it('Rule 5: invalid version format is an error', async () => {
        const r = await parse(`nowline 1.0\nroadmap r\nswimlane s\n  item x duration:1w\n`);
        expect(r.parserErrors.length + errorMessages(r.diagnostics).length).toBeGreaterThan(0);
    });

    it('Rule 5: version beyond supported is an error', async () => {
        const r = await parse(`nowline v99\nroadmap r\nswimlane s\n  item x duration:1w\n`);
        expect(hasError(errorMessages(r.diagnostics), /requires.*v99|only supports/i)).toBe(true);
    });

    it('Directive locale: well-formed BCP-47 tag parses cleanly', async () => {
        for (const tag of ['en-US', 'fr', 'fr-CA', 'fr-FR', 'zh-CN', 'es-419']) {
            const r = await parse(
                `nowline v1 locale:${tag}\nroadmap r\nswimlane s\n  item x duration:1w\n`,
            );
            expect(errorMessages(r.diagnostics)).toEqual([]);
            expect(r.ast.directive?.properties[0]?.value).toBe(tag);
        }
    });

    it('Directive locale: malformed tag is a warning', async () => {
        const r = await parse(
            `nowline v1 locale:englishUS\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(hasError(warningMessages(r.diagnostics), /Invalid locale.*BCP-47/i)).toBe(true);
    });

    it('Directive locale: unknown directive property is an error', async () => {
        const r = await parse(
            `nowline v1 strict:true\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(hasError(errorMessages(r.diagnostics), /Unknown directive property/i)).toBe(true);
    });

    it('Directive locale: duplicate keys are rejected', async () => {
        // Both values are en-US so the duplicate-detection message itself is
        // emitted in English (validation messages localize to the file's own
        // declared locale; switching locale here would only test the French
        // bundle, not the rule).
        const r = await parse(
            `nowline v1 locale:en-US locale:en-US\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(hasError(errorMessages(r.diagnostics), /Duplicate directive property/i)).toBe(true);
    });

    it('Directive: bare `nowline v1` without properties stays valid', async () => {
        const r = await parse(`nowline v1\nroadmap r\nswimlane s\n  item x duration:1w\n`);
        expect(errorMessages(r.diagnostics)).toEqual([]);
        expect(r.ast.directive?.properties).toEqual([]);
    });

    it('Rule 6: roadmap without swimlane is an error', async () => {
        const r = await parse(`roadmap r "R"\n`);
        expect(hasError(errorMessages(r.diagnostics), /swimlane/i)).toBe(true);
    });

    it('Rule 10: item without duration: is an error', async () => {
        const r = await parse(`roadmap r\nswimlane s\n  item x\n`);
        expect(hasError(errorMessages(r.diagnostics), /duration/i)).toBe(true);
    });

    it('Rule 11: anchor without date: is an error', async () => {
        const r = await parse(`roadmap r\nanchor kickoff\nswimlane s\n  item x duration:1w\n`);
        expect(hasError(errorMessages(r.diagnostics), /requires.*date/i)).toBe(true);
    });

    it('Rule 11: anchor with invalid date is an error', async () => {
        const r = await parse(
            `roadmap r start:2026-01-01\nanchor kickoff date:2026-13-45\nswimlane s\n  item x duration:1w\n`,
        );
        const combined = r.parserErrors.concat(errorMessages(r.diagnostics));
        expect(combined.some((m) => /date|2026-13-45/i.test(m))).toBe(true);
    });

    it('Rule 12: milestone without date: or after: is an error', async () => {
        const r = await parse(`roadmap r\nswimlane s\n  item x duration:1w\nmilestone bad "Bad"\n`);
        expect(hasError(errorMessages(r.diagnostics), /Milestone.*date.*after/i)).toBe(true);
    });

    it('Rule 13: duration with wrong-type value is an error', async () => {
        const r = await parse(`roadmap r\nswimlane s\n  item x duration:50%\n`);
        expect(hasError(errorMessages(r.diagnostics), /duration/i)).toBe(true);
    });

    it('Rule 14: remaining outside 0..100 is an error', async () => {
        const r = await parse(`roadmap r\nswimlane s\n  item x duration:1w remaining:150%\n`);
        expect(hasError(errorMessages(r.diagnostics), /remaining.*0.*100|between 0/i)).toBe(true);
    });

    it('Rule 14: remaining non-percentage is an error', async () => {
        const r = await parse(`roadmap r\nswimlane s\n  item x duration:1w remaining:half\n`);
        expect(hasError(errorMessages(r.diagnostics), /remaining/i)).toBe(true);
    });

    it('Rule 15: forward reference to a size is an error', async () => {
        const r = await parse(
            `roadmap r
swimlane s
  item a size:md
size md effort:1w
`,
        );
        expect(
            hasError(errorMessages(r.diagnostics), /referenced before its declaration|Size "md"/i),
        ).toBe(true);
    });

    it('Rule 15: undeclared size name is an error', async () => {
        const r = await parse(
            `roadmap r
swimlane s
  item a size:mystery
`,
        );
        expect(hasError(errorMessages(r.diagnostics), /not declared/i)).toBe(true);
    });

    it('Rule 15: forward reference to a status is an error', async () => {
        const r = await parse(
            `roadmap r
swimlane s
  item a duration:1w status:awaiting-review
status awaiting-review
`,
        );
        expect(
            hasError(
                errorMessages(r.diagnostics),
                /Status.*referenced before its declaration|Status "awaiting-review" is not a built-in/i,
            ),
        ).toBe(true);
    });

    it('Rule 15: built-in status values do not require a declaration', async () => {
        const r = await parse(
            `roadmap r
swimlane s
  item a duration:1w status:planned
`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('Rule 16: footnote without on: is an error', async () => {
        const r = await parse(`roadmap r\nswimlane s\n  item x duration:1w\nfootnote f "bad"\n`);
        expect(hasError(errorMessages(r.diagnostics), /Footnote.*on/i)).toBe(true);
    });

    it('Rule 16a: footnote: as a property on an item is a warning', async () => {
        const r = await parse(
            `roadmap r\nswimlane s\n  item x duration:1w footnote:vendor-dep\nfootnote vendor-dep "Vendor dep" on:x\n`,
        );
        expect(hasError(warningMessages(r.diagnostics), /"footnote:" is not valid/i)).toBe(true);
    });

    it('Rule 16a: footnote: as a property on a swimlane is a warning', async () => {
        const r = await parse(
            `roadmap r\nswimlane s footnote:capacity-risk\n  item x duration:1w\nfootnote capacity-risk "Capacity risk" on:x\n`,
        );
        expect(hasError(warningMessages(r.diagnostics), /"footnote:" is not valid/i)).toBe(true);
    });

    it('Rule 16a: footnote ... on:item-id is accepted (spec-mandated direction)', async () => {
        const r = await parse(
            `roadmap r\nswimlane s\n  item x duration:1w\nfootnote vendor-dep "Vendor dep" on:x\n`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('Rule 13a: footnote on: an entity that draws its number is accepted', async () => {
        const r = await parse(
            [
                'roadmap r start:2026-01-05',
                'anchor k date:2026-01-12',
                'swimlane s',
                '  group g "G"',
                '    item x duration:1w',
                '  parallel p "P"',
                '    item y duration:1w',
                '    item z duration:1w',
                'milestone m after:x',
                'footnote f "Note" on:[s, g, p, x, k, m]',
                '',
            ].join('\n'),
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('Rule 13a: footnote on: a kind the chart cannot mark is NL.E0506', async () => {
        const r = await parse(
            [
                'roadmap r',
                'person sam "Sam"',
                'team plat "Platform"',
                'label risky "Risky"',
                'size med effort:1w',
                'status waiting "Waiting"',
                'swimlane s',
                '  item x duration:1w',
                'footnote f0 "Item" on:x',
                'footnote f1 "Note" on:[sam, plat, risky, med, waiting, f0, r]',
                '',
            ].join('\n'),
        );
        const e0506 = r.diagnostics.filter(
            (d) => (d.data as { code?: string } | undefined)?.code === 'NL.E0506',
        );
        expect(e0506.map((d) => d.message)).toEqual(
            [
                'person "sam"',
                'team "plat"',
                'label "risky"',
                'size "med"',
                'status "waiting"',
                'footnote "f0"',
                'roadmap "r"',
            ].map(
                (named) =>
                    `Footnote "on:" names ${named}, which has no place on the chart for the footnote number. Attach it to an item, swimlane, group, parallel, anchor, milestone or wave.`,
            ),
        );
        // An id that names nothing is NL.E0302's alone.
        const missing = await parse(
            `roadmap r\nswimlane s\n  item x duration:1w\nfootnote f "Note" on:nope\n`,
        );
        expect(
            missing.diagnostics.some(
                (d) => (d.data as { code?: string } | undefined)?.code === 'NL.E0506',
            ),
        ).toBe(false);
    });

    it('Rule 13b: an entity with more than three footnotes is NL.W0707, once, at the fourth', async () => {
        const w0706 = (
            diagnostics: {
                data?: unknown;
                severity?: number;
                range: { start: { line: number } };
            }[],
        ) =>
            diagnostics.filter(
                (d) => (d.data as { code?: string } | undefined)?.code === 'NL.W0707',
            );
        const r = await parse(
            [
                'roadmap r',
                'swimlane s',
                '  item x duration:1w',
                '  item y duration:1w',
                'footnote f1 "One" on:x',
                'footnote f2 "Two" on:[x, y]',
                // Naming x twice in one footnote counts once.
                'footnote f3 "Three" on:[x, x]',
                'footnote f4 "Four" on:[y, x]',
                'footnote f5 "Five" on:x',
                '',
            ].join('\n'),
        );
        const found = w0706(r.diagnostics);
        expect(found.map((d) => [d.severity, d.range.start.line, d.message])).toEqual([
            [
                2,
                7,
                '"x" has 5 footnotes, but the chart shows at most 3 numbers on one entity: it draws the first two and "+", and only the footnote panel lists the rest. Merge some of them.',
            ],
        ]);
        // Three is quiet.
        const three = await parse(
            'roadmap r\nswimlane s\n  item x duration:1w\nfootnote a "A" on:x\nfootnote b "B" on:x\nfootnote c "C" on:x\n',
        );
        expect(w0706(three.diagnostics)).toEqual([]);
        // An unresolved id stays NL.E0302 only, and a person stays NL.E0506 only.
        const invalid = await parse(
            [
                'roadmap r',
                'person sam "Sam"',
                'swimlane s',
                '  item x duration:1w',
                ...[1, 2, 3, 4].map((n) => `footnote g${n} "G${n}" on:[nope, sam]`),
                '',
            ].join('\n'),
        );
        expect(w0706(invalid.diagnostics)).toEqual([]);
    });

    it('Rule 17: bg with bad color is an error', async () => {
        const r = await parse(
            `config\nstyle bad\n  bg: xyzzy\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(hasError(errorMessages(r.diagnostics), /color|bg/i)).toBe(true);
    });

    it('Rule 17: bg with hex color is accepted', async () => {
        const r = await parse(
            `config\nstyle ok\n  bg: #abcdef\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('Rule 18: border with invalid value is an error', async () => {
        const r = await parse(
            `config\nstyle s1\n  border: squiggly\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(hasError(errorMessages(r.diagnostics), /border|squiggly/i)).toBe(true);
    });

    it('Rule 18: header-position beside/above are accepted', async () => {
        const rBeside = await parse(
            `config\nstyle compact\n  header-position: beside\nroadmap r style:compact\nswimlane s\n  item x duration:1w\n`,
        );
        expect(errorMessages(rBeside.diagnostics)).toEqual([]);
        const rAbove = await parse(
            `config\nstyle wide\n  header-position: above\nroadmap r style:wide\nswimlane s\n  item x duration:1w\n`,
        );
        expect(errorMessages(rAbove.diagnostics)).toEqual([]);
    });

    it('Rule 18: header-position with invalid value is an error', async () => {
        const r = await parse(
            `config\nstyle bad\n  header-position: sideways\nroadmap r style:bad\nswimlane s\n  item x duration:1w\n`,
        );
        expect(hasError(errorMessages(r.diagnostics), /header-position|sideways/i)).toBe(true);
    });

    it('Rule 18: header-position on default roadmap is accepted', async () => {
        const r = await parse(
            `config\ndefault roadmap header-position:above\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('Rule 20: raw header-position on roadmap declaration is a warning', async () => {
        const r = await parse(
            `roadmap r header-position:above\nswimlane s\n  item x duration:1w\n`,
        );
        expect(
            hasError(warningMessages(r.diagnostics), /Raw style property "header-position"/i),
        ).toBe(true);
    });

    it('Rule 18: timeline-position top/bottom/both are accepted', async () => {
        for (const value of ['top', 'bottom', 'both']) {
            const r = await parse(
                `config\ndefault roadmap timeline-position:${value}\nroadmap r\nswimlane s\n  item x duration:1w\n`,
            );
            expect(errorMessages(r.diagnostics)).toEqual([]);
        }
    });

    it('Rule 18: timeline-position with invalid value is an error', async () => {
        const r = await parse(
            `config\ndefault roadmap timeline-position:sideways\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(hasError(errorMessages(r.diagnostics), /timeline-position|sideways/i)).toBe(true);
    });

    it('Rule 19: attribution-position auto/swimlane/header/bottom are accepted', async () => {
        for (const value of ['auto', 'swimlane', 'header', 'bottom']) {
            const r = await parse(
                `config\ndefault roadmap attribution-position:${value}\nroadmap r\nswimlane s\n  item x duration:1w\n`,
            );
            expect(errorMessages(r.diagnostics), value).toEqual([]);
            expect(warningMessages(r.diagnostics), value).toEqual([]);
        }
    });

    it('Rule 19: attribution-position has no none, and any other value is exactly one error', async () => {
        for (const value of ['none', 'top']) {
            const r = await parse(
                `config\ndefault roadmap attribution-position:${value}\nroadmap r\nswimlane s\n  item x duration:1w\n`,
            );
            expect(errorMessages(r.diagnostics), value).toEqual([
                `Invalid value "${value}" for "attribution-position". Allowed: auto, swimlane, header, bottom.`,
            ]);
        }
    });

    it('Rule 20: raw attribution-position on roadmap declaration is a warning', async () => {
        const r = await parse(
            `roadmap r attribution-position:header\nswimlane s\n  item x duration:1w\n`,
        );
        expect(
            hasError(warningMessages(r.diagnostics), /Raw style property "attribution-position"/i),
        ).toBe(true);
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('Rule 18: minor-grid true/false are accepted', async () => {
        for (const value of ['true', 'false']) {
            const r = await parse(
                `config\ndefault roadmap minor-grid:${value}\nroadmap r\nswimlane s\n  item x duration:1w\n`,
            );
            expect(errorMessages(r.diagnostics)).toEqual([]);
        }
    });

    it('Rule 18: minor-grid with invalid value is an error', async () => {
        const r = await parse(
            `config\ndefault roadmap minor-grid:maybe\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(hasError(errorMessages(r.diagnostics), /minor-grid|maybe/i)).toBe(true);
    });

    // No enum key accepts a colour (rule 19), so a colour-shaped value on a
    // `default` line is the same single error it is in a `style` block.
    it('Rule 18: a hex colour for minor-grid on a default line is exactly one error', async () => {
        const r = await parse(
            `config\ndefault roadmap minor-grid:#fff\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([
            'Invalid value "#fff" for "minor-grid". Allowed: true, false.',
        ]);
    });

    it('Rule 18: a named colour for timeline-position on a default line is exactly one error', async () => {
        const r = await parse(
            `config\ndefault roadmap timeline-position:red\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([
            'Invalid value "red" for "timeline-position". Allowed: top, bottom, both.',
        ]);
    });

    it('Rule 18: default lines and style blocks agree on colour-shaped enum values', async () => {
        const body = 'roadmap r\nswimlane s\n  item x duration:1w\n';
        const cases: Array<[string, string]> = [
            ['minor-grid', '#fff'],
            ['timeline-position', 'red'],
            ['border', 'none'],
            ['header-height', 'navy'],
            ['bracket', '#123456'],
        ];
        for (const [key, value] of cases) {
            const fromDefault = await parse(`config\ndefault roadmap ${key}:${value}\n${body}`);
            const fromStyle = await parse(`config\nstyle s1\n  ${key}: ${value}\n${body}`);
            const expected = errorMessages(fromStyle.diagnostics);
            expect(expected).toHaveLength(1);
            expect(errorMessages(fromDefault.diagnostics)).toEqual(expected);
        }
    });

    it('Rule 20: raw timeline-position on roadmap declaration is a warning', async () => {
        const r = await parse(
            `roadmap r timeline-position:both\nswimlane s\n  item x duration:1w\n`,
        );
        expect(
            hasError(warningMessages(r.diagnostics), /Raw style property "timeline-position"/i),
        ).toBe(true);
    });

    it('Rule 20: raw style property on item is a warning', async () => {
        const r = await parse(`roadmap r\nswimlane s\n  item x duration:1w bg:red\n`);
        expect(hasError(warningMessages(r.diagnostics), /Raw style property "bg"/i)).toBe(true);
    });

    it('Rule 20: raw style property on label is a warning', async () => {
        const r = await parse(
            `roadmap r\nlabel urgent "Urgent" bg:red\nswimlane s\n  item x duration:1w\n`,
        );
        expect(hasError(warningMessages(r.diagnostics), /Raw style property "bg"/i)).toBe(true);
    });

    it('Rule 20: raw style property on swimlane is a warning', async () => {
        const r = await parse(`roadmap r\nswimlane s bg:red\n  item x duration:1w\n`);
        expect(hasError(warningMessages(r.diagnostics), /Raw style property "bg"/i)).toBe(true);
    });

    it('Rule 20: style:id reference on label is accepted', async () => {
        const r = await parse(
            `config\nstyle ent\n  bg: blue\nroadmap r\nlabel urgent "Urgent" style:ent\nswimlane s\n  item x duration:1w\n`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('Rule 21: default of unknown entity type is an error', async () => {
        const r = await parse(
            `config\ndefault widget shadow:subtle\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(hasError(errorMessages(r.diagnostics), /not a supported entity type/i)).toBe(true);
    });

    it('Rule 22: duplicate default for same entity is an error', async () => {
        const r = await parse(
            `config\ndefault item shadow:subtle\ndefault item padding:sm\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(hasError(errorMessages(r.diagnostics), /Duplicate "default item"/i)).toBe(true);
    });

    it('Rule 23: banned property on default item is a warning', async () => {
        const r = await parse(
            `config\ndefault item duration:1w\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(
            hasError(warningMessages(r.diagnostics), /"duration" cannot be set on "default item"/i),
        ).toBe(true);
    });

    it('Rule 24: after: reference that does not resolve is an error', async () => {
        const r = await parse(`roadmap r\nswimlane s\n  item a duration:1w after:nonexistent\n`);
        expect(hasError(errorMessages(r.diagnostics), /after: reference.*does not resolve/i)).toBe(
            true,
        );
    });

    it('Rule 24: owner: with no matching declaration is allowed (per dsl.md "declarations are optional")', async () => {
        const r = await parse(`roadmap r\nswimlane s\n  item a duration:1w owner:sam\n`);
        expect(errorMessages(r.diagnostics).some((m) => /owner.*does not resolve/i.test(m))).toBe(
            false,
        );
    });

    it('Rule 25: circular dependency via after: is an error', async () => {
        const r = await parse(
            `roadmap r\nswimlane s\n  item a duration:1w after:b\n  item b duration:1w after:a\n`,
        );
        expect(hasError(errorMessages(r.diagnostics), /Circular dependency/i)).toBe(true);
    });

    it('Rule 25: 3-cycle via mixed after/before is an error', async () => {
        const r = await parse(
            `roadmap r\nswimlane s\n  item a duration:1w after:c\n  item b duration:1w after:a\n  item c duration:1w after:b\n`,
        );
        expect(hasError(errorMessages(r.diagnostics), /Circular dependency/i)).toBe(true);
    });

    // Rule 25 counts the order layout schedules in: lane and group order,
    // and containment. A loop closed through it is an error like an explicit
    // cycle, and the message names each implicit edge on the loop.
    describe('Rule 25: loops through lane order and containment', () => {
        const cycles = (diagnostics: Parameters<typeof errorMessages>[0]) =>
            errorMessages(diagnostics).filter((m) => m.startsWith('Circular dependency'));
        const lines = (...rows: string[]) => `roadmap r\n${rows.join('\n')}\n`;

        it('an explicit cycle names no implicit edge', async () => {
            const r = await parse(
                lines('swimlane s', '  item a duration:1w after:b', '  item b duration:1w after:a'),
            );
            expect(cycles(r.diagnostics)).toEqual(['Circular dependency detected: a → b → a.']);
        });

        it('a loop through a later swimlane is an error that names the lane order', async () => {
            const r = await parse(
                lines(
                    'swimlane x',
                    '  item a1 duration:1w after:q',
                    '  item a2 duration:1w',
                    'swimlane y',
                    '  item q duration:1w after:a2',
                    '  item r duration:1w',
                ),
            );
            expect(cycles(r.diagnostics)).toEqual([
                'Circular dependency detected: a1 → q → a2 → a1 (a2 follows a1 in swimlane "x").',
            ]);
        });

        it("a swimlane's after: on its own work is an error", async () => {
            const r = await parse(
                lines('swimlane s after:b', '  item a duration:1w', '  item b duration:1w'),
            );
            expect(cycles(r.diagnostics)).toEqual([
                'Circular dependency detected: s → b → s (b is inside swimlane "s").',
            ]);
        });

        it("a swimlane's after: on another lane's work is not a loop", async () => {
            const r = await parse(
                lines(
                    'swimlane s after:q',
                    '  item a duration:1w',
                    'swimlane t',
                    '  item q duration:1w',
                ),
            );
            expect(cycles(r.diagnostics)).toEqual([]);
        });

        it('an after: naming the lane that holds the item is an error', async () => {
            const r = await parse(lines('swimlane s', '  item a duration:1w after:s'));
            expect(cycles(r.diagnostics)).toEqual([
                'Circular dependency detected: a → s → a (swimlane "s" ends when a ends).',
            ]);
        });

        it("an after: naming a lane whose work waits on the item's lane is an error", async () => {
            const r = await parse(
                lines(
                    'swimlane s',
                    '  item a duration:1w after:t',
                    'swimlane t',
                    '  item q duration:1w after:a',
                ),
            );
            expect(cycles(r.diagnostics)).toEqual([
                'Circular dependency detected: a → t → q → a (swimlane "t" ends when q ends).',
            ]);
        });

        it('an after: naming another lane is not a loop', async () => {
            const r = await parse(
                lines(
                    'swimlane s',
                    '  item a duration:1w after:t',
                    'swimlane t',
                    '  item q duration:1w',
                ),
            );
            expect(cycles(r.diagnostics)).toEqual([]);
        });

        it("a lane's before: that only its own order closes is an unmeetable deadline, not a loop", async () => {
            const r = await parse(
                lines('swimlane s', '  item a duration:1w', '  item b duration:1w before:s'),
            );
            expect(cycles(r.diagnostics)).toEqual([]);
        });

        it('a before: on a lane whose work the item also waits for is soft: no error, layout paints the overrun', async () => {
            // `x` ends after `a`, and `a` is inside `s`, so `s` cannot start after `x`
            // ends: the loop needs the `before:` to close.
            const r = await parse(
                lines(
                    'swimlane s',
                    '  item a duration:1w',
                    'swimlane t',
                    '  item x duration:1w after:a before:s',
                ),
            );
            expect(cycles(r.diagnostics)).toEqual([]);
        });

        it('a lane before: holding work that waits on a later lane is soft: no error', async () => {
            const r = await parse(
                lines(
                    'swimlane design before:build',
                    '  item polish duration:1w after:api',
                    'swimlane build',
                    '  item api duration:1w',
                ),
            );
            expect(cycles(r.diagnostics)).toEqual([]);
        });

        it('a group before: holding work that waits on a later item is soft: no error', async () => {
            const r = await parse(
                lines(
                    'swimlane s',
                    '  group g before:api',
                    '    item polish duration:1w after:api',
                    'swimlane t',
                    '  item api duration:1w',
                ),
            );
            expect(cycles(r.diagnostics)).toEqual([]);
        });

        it('a loop through a later lane that waits on its after: is an error', async () => {
            const r = await parse(
                lines(
                    'swimlane s after:q',
                    '  item a duration:1w',
                    'swimlane t',
                    '  item q duration:1w after:a',
                ),
            );
            expect(cycles(r.diagnostics)).toEqual([
                'Circular dependency detected: s → q → a → s (a is inside swimlane "s").',
            ]);
        });

        it('a forward reference within one lane is an error', async () => {
            const r = await parse(
                lines('swimlane s', '  item a duration:1w after:b', '  item b duration:1w'),
            );
            expect(cycles(r.diagnostics)).toEqual([
                'Circular dependency detected: a → b → a (b follows a in swimlane "s").',
            ]);
        });

        it('a forward reference within one group is an error', async () => {
            const r = await parse(
                lines(
                    'swimlane s',
                    '  group g',
                    '    item a duration:1w after:b',
                    '    item b duration:1w',
                ),
            );
            expect(cycles(r.diagnostics)).toEqual([
                'Circular dependency detected: a → b → a (b follows a in group "g").',
            ]);
        });

        it('a reference to an enclosing group is an error', async () => {
            const r = await parse(
                lines(
                    'swimlane s',
                    '  group g',
                    '    item a duration:1w after:g',
                    '    item b duration:1w',
                ),
            );
            expect(cycles(r.diagnostics)).toEqual([
                'Circular dependency detected: a → g → b → a (group "g" ends when b ends; b follows a in group "g").',
            ]);
        });

        it('an after: on an enclosing parallel, two levels up, is an error', async () => {
            const r = await parse(
                lines(
                    'swimlane s',
                    '  parallel p',
                    '    group g',
                    '      item a duration:1w after:p',
                    '    item c duration:1w',
                ),
            );
            expect(cycles(r.diagnostics)).toEqual([
                'Circular dependency detected: a → p → g → a (parallel "p" ends when g ends; group "g" ends when a ends).',
            ]);
        });

        it('a before: on an enclosing parallel is soft: no error, layout paints the overrun', async () => {
            const r = await parse(
                lines(
                    'swimlane s',
                    '  parallel p',
                    '    group g',
                    '      item a duration:1w before:p',
                    '    item c duration:1w',
                ),
            );
            expect(cycles(r.diagnostics)).toEqual([]);
        });

        it('a before: on earlier work in the same lane is soft: no error', async () => {
            const r = await parse(
                lines('swimlane s', '  item a duration:1w', '  item b duration:1w before:a'),
            );
            expect(cycles(r.diagnostics)).toEqual([]);
        });

        it('a before: loop through a later lane is soft: no error', async () => {
            const r = await parse(
                lines(
                    'swimlane x',
                    '  item a1 duration:1w',
                    '  item a2 duration:1w before:q',
                    'swimlane y',
                    '  item q duration:1w before:a1',
                ),
            );
            expect(cycles(r.diagnostics)).toEqual([]);
        });

        it('a loop that needs a before: to close is soft even where it also holds an after:', async () => {
            // a1 → q → a2 → a1 needs a2's `before:q`; the `after:q` alone closes nothing.
            const r = await parse(
                lines(
                    'swimlane x',
                    '  item a1 duration:1w after:q',
                    '  item a2 duration:1w before:q',
                    'swimlane y',
                    '  item q duration:1w',
                ),
            );
            expect(cycles(r.diagnostics)).toEqual([]);
        });

        it('an explicit before: cycle is soft: no error, layout paints the overrun', async () => {
            const r = await parse(
                lines(
                    'swimlane s',
                    '  item a duration:1w before:b',
                    'swimlane t',
                    '  item b duration:1w before:a',
                ),
            );
            expect(cycles(r.diagnostics)).toEqual([]);
        });

        it('an item that names another in both after: and before: is soft', async () => {
            const r = await parse(
                lines(
                    'swimlane s',
                    '  item a duration:1w after:b before:b',
                    'swimlane t',
                    '  item b duration:1w',
                ),
            );
            expect(cycles(r.diagnostics)).toEqual([]);
        });

        it('a loop of after: references is an error even where before: references surround it', async () => {
            const r = await parse(
                lines(
                    'swimlane s',
                    '  item a duration:1w after:b before:b',
                    'swimlane t',
                    '  item b duration:1w after:a',
                ),
            );
            expect(cycles(r.diagnostics)).toEqual(['Circular dependency detected: a → b → a.']);
        });

        it('a forward reference to a later swimlane with no loop is not an error', async () => {
            const r = await parse(
                lines(
                    'swimlane data',
                    '  item a duration:1w',
                    '  item b duration:1w after:p',
                    'swimlane partner',
                    '  item p duration:1w',
                ),
            );
            expect(cycles(r.diagnostics)).toEqual([]);
        });

        it('a reference between two tracks of one parallel is not an error', async () => {
            const r = await parse(
                lines(
                    'swimlane s',
                    '  parallel p',
                    '    item a duration:1w after:b',
                    '    item b duration:1w',
                ),
            );
            expect(cycles(r.diagnostics)).toEqual([]);
        });

        it('a group that is a parallel track is sequential inside', async () => {
            const r = await parse(
                lines(
                    'swimlane s',
                    '  parallel p',
                    '    group g',
                    '      item a duration:1w after:b',
                    '      item b duration:1w',
                    '    item c duration:1w after:b',
                ),
            );
            expect(cycles(r.diagnostics)).toEqual([
                'Circular dependency detected: a → b → a (b follows a in group "g").',
            ]);
        });

        it("a child inherits its container's place in the lane", async () => {
            // p waits for c; c starts with g; g follows p.
            const r = await parse(
                lines(
                    'swimlane s',
                    '  item p duration:1w after:c',
                    '  group g',
                    '    item c duration:1w',
                ),
            );
            expect(cycles(r.diagnostics)).toEqual([
                'Circular dependency detected: p → c → g → p (c is inside group "g"; g follows p in swimlane "s").',
            ]);
        });

        it('a reference to a parallel waits for every track', async () => {
            const r = await parse(
                lines(
                    'swimlane s',
                    '  parallel p',
                    '    item t1 duration:1w',
                    '    item t2 duration:1w after:z',
                    '  item z duration:1w',
                ),
            );
            expect(cycles(r.diagnostics)).toEqual([
                'Circular dependency detected: t2 → z → p → t2 (z follows p in swimlane "s"; parallel "p" ends when t2 ends).',
            ]);
        });

        it('a milestone keeps its place in the graph', async () => {
            // m waits for b, b follows a, a waits for m.
            const r = await parse(
                lines(
                    'swimlane s',
                    '  item a duration:1w after:m',
                    '  item b duration:1w',
                    'milestone m after:b',
                ),
            );
            expect(cycles(r.diagnostics)).toEqual([
                'Circular dependency detected: a → m → b → a (b follows a in swimlane "s").',
            ]);
        });

        it('an unnamed group or parallel is named by position', async () => {
            const r = await parse(
                lines(
                    'swimlane s',
                    '  item a duration:1w after:b',
                    '  group',
                    '    item b duration:1w',
                ),
            );
            expect(cycles(r.diagnostics)).toEqual([
                'Circular dependency detected: a → b → the group on line 4 → a (b is inside the group on line 4; the group on line 4 follows a in swimlane "s").',
            ]);
        });

        it('a titled entity without an id is named by its title', async () => {
            const r = await parse(
                lines('swimlane s', '  item "Design" duration:1w after:b', '  item b duration:1w'),
            );
            expect(cycles(r.diagnostics)).toEqual([
                'Circular dependency detected: Design → b → Design (b follows Design in swimlane "s").',
            ]);
        });

        it('one mistake is one report, however many paths close it', async () => {
            // The parallel ends with each of its three tracks; z follows it.
            const r = await parse(
                lines(
                    'swimlane s',
                    '  parallel p after:z',
                    '    item t1 duration:1w',
                    '    item t2 duration:1w',
                    '    item t3 duration:1w',
                    '  item z duration:1w',
                ),
            );
            expect(cycles(r.diagnostics)).toEqual([
                'Circular dependency detected: p → z → p (z follows p in swimlane "s").',
            ]);
        });

        it('a long swimlane does not exhaust the stack', async () => {
            const items = Array.from({ length: 3000 }, (_, i) => `  item i${i} duration:1d`);
            items[0] = '  item i0 duration:1d after:i2999';
            const r = await parse(lines('swimlane s', ...items));
            const found = cycles(r.diagnostics);
            expect(found).toHaveLength(1);
            expect(found[0]).toMatch(/^Circular dependency detected: i0 → i2999 → i2998 → /);
        });
    });

    it('Include rule: duplicate config option is an error', async () => {
        const r = await parse(
            `include "./a.nowline" config:merge config:ignore\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(hasError(errorMessages(r.diagnostics), /Duplicate "config"/i)).toBe(true);
    });

    it('Include rule: unknown include mode is an error', async () => {
        const r = await parse(
            `include "./a.nowline" config:weird\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(hasError(errorMessages(r.diagnostics), /include mode|merge|ignore|isolate/i)).toBe(
            true,
        );
    });

    it('Parallel rule: parallel with one child emits a warning', async () => {
        const r = await parse(`roadmap r\nswimlane s\n  parallel p\n    item a duration:1w\n`);
        expect(warningMessages(r.diagnostics).some((m) => /Parallel/i.test(m))).toBe(true);
    });

    it('Group rule: group with zero non-description children is an error', async () => {
        const r = await parse(`roadmap r\nswimlane s\n  group g "G"\n    description "d"\n`);
        expect(hasError(errorMessages(r.diagnostics), /at least 1 child|Group/i)).toBe(true);
    });

    it('Parallel/group rule: duration on parallel is a warning', async () => {
        const r = await parse(
            `roadmap r\nswimlane s\n  parallel p duration:1w\n    item a duration:1w\n    item b duration:1w\n`,
        );
        expect(
            hasError(warningMessages(r.diagnostics), /duration.*parallel|not valid on parallel/i),
        ).toBe(true);
    });

    it('Parallel/group rule: remaining on group is a warning', async () => {
        const r = await parse(
            `roadmap r\nswimlane s\n  group g "G" remaining:30%\n    item a duration:1w\n`,
        );
        expect(
            hasError(warningMessages(r.diagnostics), /remaining.*group|not valid on group/i),
        ).toBe(true);
    });

    // --- R1: roadmap start: format ---

    it('R1: roadmap start with invalid format is an error', async () => {
        const r = await parse(`roadmap r start:not-a-date\nswimlane s\n  item a duration:1w\n`);
        expect(hasError(errorMessages(r.diagnostics), /start.*ISO 8601|Invalid start/i)).toBe(true);
    });

    it('R1: roadmap start with calendar-invalid value is an error', async () => {
        const r = await parse(`roadmap r start:2026-13-45\nswimlane s\n  item a duration:1w\n`);
        expect(hasError(errorMessages(r.diagnostics), /start|Invalid/i)).toBe(true);
    });

    it('R1: valid roadmap start is accepted', async () => {
        const r = await parse(`roadmap r start:2026-01-06\nswimlane s\n  item a duration:1w\n`);
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    // --- R2: dated roadmap requires start: (per offender) ---

    it('R2: a single anchor without roadmap start is an error on the anchor', async () => {
        const r = await parse(
            `roadmap r\nanchor kickoff date:2026-01-06\nswimlane s\n  item a duration:1w\n`,
        );
        const matches = errorMessages(r.diagnostics).filter((m) =>
            /missing "start:"|missing start/i.test(m),
        );
        expect(matches.length).toBe(1);
        expect(matches[0]).toMatch(/Anchor/i);
    });

    it('R2: a dated milestone without roadmap start is an error on the milestone', async () => {
        const r = await parse(
            `roadmap r\nswimlane s\n  item a duration:1w\nmilestone ga "GA" date:2026-06-01\n`,
        );
        const matches = errorMessages(r.diagnostics).filter((m) =>
            /missing "start:"|missing start/i.test(m),
        );
        expect(matches.length).toBe(1);
        expect(matches[0]).toMatch(/Milestone/i);
    });

    it('R2: two anchors and a dated milestone without start produce three errors', async () => {
        const r = await parse(
            `roadmap r\nanchor kickoff date:2026-01-06\nanchor midyear date:2026-07-01\nswimlane s\n  item a duration:1w\nmilestone ga "GA" date:2026-12-01\n`,
        );
        const matches = errorMessages(r.diagnostics).filter((m) =>
            /missing "start:"|missing start/i.test(m),
        );
        expect(matches.length).toBe(3);
    });

    it('R2: undated milestone in a roadmap without start is not flagged', async () => {
        const r = await parse(
            `roadmap r\nswimlane s\n  item a duration:1w\nmilestone beta "Beta" after:a\n`,
        );
        expect(errorMessages(r.diagnostics).some((m) => /missing "start:"/i.test(m))).toBe(false);
    });

    // --- R3: dated entities must not precede start: ---

    it('R3: anchor before roadmap start is an error', async () => {
        const r = await parse(
            `roadmap r start:2026-02-01\nanchor kickoff date:2026-01-06\nswimlane s\n  item a duration:1w\n`,
        );
        const matches = errorMessages(r.diagnostics).filter((m) => /before roadmap start/i.test(m));
        expect(matches.length).toBe(1);
        expect(matches[0]).toMatch(/Anchor/i);
    });

    it('R3: dated milestone before roadmap start is an error', async () => {
        const r = await parse(
            `roadmap r start:2026-02-01\nswimlane s\n  item a duration:1w\nmilestone ga "GA" date:2026-01-15\n`,
        );
        const matches = errorMessages(r.diagnostics).filter((m) => /before roadmap start/i.test(m));
        expect(matches.length).toBe(1);
        expect(matches[0]).toMatch(/Milestone/i);
    });

    it('R3: anchor equal to start is accepted', async () => {
        const r = await parse(
            `roadmap r start:2026-01-06\nanchor kickoff date:2026-01-06\nswimlane s\n  item a duration:1w\n`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('R3: anchor after start is accepted', async () => {
        const r = await parse(
            `roadmap r start:2026-01-01\nanchor kickoff date:2026-01-06\nswimlane s\n  item a duration:1w\n`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('R3: dated milestone after start is accepted', async () => {
        const r = await parse(
            `roadmap r start:2026-01-01\nswimlane s\n  item a duration:1w\nmilestone ga "GA" date:2026-06-01\n`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    // --- R4: no cascade when start: is malformed ---

    it('R4: malformed start does not cascade to missing/ordering errors', async () => {
        const r = await parse(
            `roadmap r start:not-a-date\nanchor kickoff date:2000-01-01\nswimlane s\n  item a duration:1w\n`,
        );
        const errors = errorMessages(r.diagnostics);
        expect(errors.length).toBe(1);
        expect(errors[0]).toMatch(/start/i);
        expect(errors[0]).not.toMatch(/before roadmap start|missing "start:"/i);
    });

    // --- R6: pure-relative roadmaps stay valid ---

    it('R6: pure-relative roadmap without start: or dates is valid', async () => {
        const r = await parse(
            `roadmap r\nswimlane s\n  item a duration:2w\n  item b duration:1w after:a\n`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
        expect(warningMessages(r.diagnostics)).toEqual([]);
    });

    // --- Size declaration: effort: is required ---

    it('Size decl: missing effort: is an error', async () => {
        const r = await parse(`roadmap r\nsize md\nswimlane s\n  item a size:md\n`);
        expect(hasError(errorMessages(r.diagnostics), /effort/i)).toBe(true);
    });

    it('Size decl: invalid effort value is an error', async () => {
        const r = await parse(`roadmap r\nsize md effort:maybe\nswimlane s\n  item a size:md\n`);
        expect(hasError(errorMessages(r.diagnostics), /effort/i)).toBe(true);
    });

    it('Size decl: quarter suffix is accepted in effort: and in item duration:', async () => {
        const r = await parse(
            `roadmap r\nsize big effort:1q\nswimlane s\n  item a size:big\n  item b duration:2q\n`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('Size decl: decimal effort is accepted (0.5d)', async () => {
        const r = await parse(`roadmap r\nsize tiny effort:0.5d\nswimlane s\n  item a size:tiny\n`);
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    // --- Item duration: literal-only ---

    it('Item duration: identifier (alias-style) is an error — use size:NAME', async () => {
        const r = await parse(`roadmap r\nsize md effort:1w\nswimlane s\n  item a duration:md\n`);
        expect(hasError(errorMessages(r.diagnostics), /Invalid duration "md".*size:NAME/i)).toBe(
            true,
        );
    });

    it('Item duration: decimal literal is accepted (0.5d)', async () => {
        const r = await parse(`roadmap r\nswimlane s\n  item a duration:0.5d\n`);
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    // --- Item remaining: percent OR literal ---

    it('Item remaining: duration literal is accepted (1w)', async () => {
        const r = await parse(`roadmap r\nswimlane s\n  item a duration:2w remaining:1w\n`);
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('Item remaining: decimal literal is accepted (0.5d)', async () => {
        const r = await parse(`roadmap r\nswimlane s\n  item a duration:1w remaining:0.5d\n`);
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('Item remaining: literal larger than duration is accepted at parse-time (overflow handled at layout)', async () => {
        const r = await parse(`roadmap r\nswimlane s\n  item a duration:1w remaining:4w\n`);
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    // --- Raw-style ban: confirm every roadmap entity type is covered ---

    it('Rule 20: raw style property on anchor is a warning', async () => {
        const r = await parse(
            `roadmap r start:2026-01-01\nanchor kickoff date:2026-01-06 bg:red\nswimlane s\n  item x duration:1w\n`,
        );
        expect(hasError(warningMessages(r.diagnostics), /Raw style property "bg"/i)).toBe(true);
    });

    it('Rule 20: raw style property on milestone is a warning', async () => {
        const r = await parse(
            `roadmap r\nswimlane s\n  item a duration:1w\nmilestone ga "GA" after:a bg:red\n`,
        );
        expect(hasError(warningMessages(r.diagnostics), /Raw style property "bg"/i)).toBe(true);
    });

    it('Rule 20: raw style property on footnote is a warning', async () => {
        const r = await parse(
            `roadmap r\nswimlane s\n  item a duration:1w\nfootnote f "F" on:a bg:red\n`,
        );
        expect(hasError(warningMessages(r.diagnostics), /Raw style property "bg"/i)).toBe(true);
    });

    it('Rule 20: raw style property on group is a warning', async () => {
        const r = await parse(
            `roadmap r\nswimlane s\n  group g "G" bg:red\n    item a duration:1w\n    item b duration:1w\n`,
        );
        expect(hasError(warningMessages(r.diagnostics), /Raw style property "bg"/i)).toBe(true);
    });

    // --- Calendar modes / custom block ---

    it('Calendar: valid mode on roadmap is accepted', async () => {
        const r = await parse(`roadmap r calendar:full\nswimlane s\n  item x duration:1w\n`);
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('Calendar: unknown mode on roadmap is an error', async () => {
        const r = await parse(`roadmap r calendar:weekendly\nswimlane s\n  item x duration:1w\n`);
        expect(hasError(errorMessages(r.diagnostics), /calendar|business|full|custom/i)).toBe(true);
    });

    it('Calendar: custom calendar without a calendar block is an error', async () => {
        const r = await parse(`roadmap r calendar:custom\nswimlane s\n  item x duration:1w\n`);
        expect(hasError(errorMessages(r.diagnostics), /custom|calendar/i)).toBe(true);
    });

    it('Calendar: non-integer days-per-week is an error', async () => {
        const r = await parse(
            `config\ncalendar\n  days-per-week: seven\nroadmap r calendar:custom\nswimlane s\n  item x duration:1w\n`,
        );
        expect(hasError(errorMessages(r.diagnostics), /integer|days-per-week/i)).toBe(true);
    });

    it('Scale: invalid label-every is an error', async () => {
        const r = await parse(
            `config\nscale\n  label-every: hello\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(hasError(errorMessages(r.diagnostics), /label-every|integer/i)).toBe(true);
    });

    it('Scale: pixels-per-unit is an unknown scale property', async () => {
        const r = await parse(
            `config\nscale\n  pixels-per-unit: 200\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(
            hasError(warningMessages(r.diagnostics), /Unknown property "pixels-per-unit" on scale/),
        ).toBe(true);
    });

    it('Scale: unit is an unknown scale property', async () => {
        const r = await parse(
            `config\nscale\n  unit: days\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(hasError(warningMessages(r.diagnostics), /Unknown property "unit" on scale/)).toBe(
            true,
        );
    });

    // --- Milestone: date: OR after: required ---

    it('Milestone: date: alone is accepted', async () => {
        const r = await parse(
            `roadmap r start:2026-01-01\nswimlane s\n  item a duration:1w\nmilestone ga date:2026-06-01\n`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('Milestone: after: alone is accepted', async () => {
        const r = await parse(
            `roadmap r\nswimlane s\n  item a duration:1w\nmilestone ga after:a\n`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    // --- Person declaration rules ---

    it('Person: declaring the same person twice is an error', async () => {
        const r = await parse(
            `roadmap r\nperson sam "Sam"\nperson sam "Sam again"\nswimlane s\n  item x duration:1w\n`,
        );
        expect(
            hasError(errorMessages(r.diagnostics), /Duplicate|already declared|Person "sam"/i),
        ).toBe(true);
    });

    it('Person: declaring a person inside a team is accepted', async () => {
        const r = await parse(
            `roadmap r\nteam eng "Engineering"\n  person sam\nswimlane s\n  item x duration:1w\n`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    // --- Capacity (rules 17a–17e) ---

    it('Rule 17a: positive integer/decimal capacity on swimlane is accepted', async () => {
        const r = await parse(`roadmap r\nswimlane s capacity:5\n  item x duration:1w\n`);
        expect(errorMessages(r.diagnostics)).toEqual([]);
        const r2 = await parse(`roadmap r\nswimlane s capacity:1.5\n  item x duration:1w\n`);
        expect(errorMessages(r2.diagnostics)).toEqual([]);
    });

    it('Rule 17a: percent literal on swimlane capacity is an error', async () => {
        const r = await parse(`roadmap r\nswimlane s capacity:50%\n  item x duration:1w\n`);
        expect(
            hasError(
                errorMessages(r.diagnostics),
                /swimlane capacity.*Percent literals are not allowed/i,
            ),
        ).toBe(true);
    });

    it('Rule 17a: zero swimlane capacity is an error', async () => {
        const r = await parse(`roadmap r\nswimlane s capacity:0\n  item x duration:1w\n`);
        expect(hasError(errorMessages(r.diagnostics), /swimlane capacity/i)).toBe(true);
    });

    it('Rule 17b: integer/decimal/percent on item capacity is accepted', async () => {
        const r = await parse(
            `roadmap r\nswimlane s\n  item a duration:1w capacity:2\n  item b duration:1w capacity:0.5\n  item c duration:1w capacity:50%\n  item d duration:1w capacity:12.5%\n`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('Rule 17b: zero item capacity is an error', async () => {
        const r = await parse(`roadmap r\nswimlane s\n  item a duration:1w capacity:0\n`);
        expect(hasError(errorMessages(r.diagnostics), /Item capacity.*positive/i)).toBe(true);
    });

    it('Rule 17c: capacity on parallel is a warning', async () => {
        const r = await parse(
            `roadmap r\nswimlane s\n  parallel "P" capacity:3\n    item a duration:1w\n    item b duration:1w\n`,
        );
        expect(hasError(warningMessages(r.diagnostics), /capacity.*not valid on parallel/i)).toBe(
            true,
        );
    });

    it('Rule 17c: capacity on group is a warning', async () => {
        const r = await parse(
            `roadmap r\nswimlane s\n  group g "G" capacity:3\n    item a duration:1w\n    item b duration:1w\n`,
        );
        expect(hasError(warningMessages(r.diagnostics), /capacity.*not valid on group/i)).toBe(
            true,
        );
    });

    it('Rule 17d (removal): overcapacity:show|hide is rejected with a migration hint', async () => {
        const r = await parse(
            `roadmap r\nswimlane s capacity:5 overcapacity:hide\n  item x duration:1w\n`,
        );
        expect(
            hasError(
                errorMessages(r.diagnostics),
                /overcapacity.*was removed.*utilization-over-at:none/i,
            ),
        ).toBe(true);
    });

    it('Rule 17d (removal): overcapacity:show is also rejected (no value carve-out)', async () => {
        const r = await parse(
            `roadmap r\nswimlane s capacity:5 overcapacity:show\n  item x duration:1w\n`,
        );
        expect(hasError(errorMessages(r.diagnostics), /overcapacity.*was removed/i)).toBe(true);
    });

    it('Rule 17d: utilization-warn-at percent and decimal-fraction values are accepted on swimlane and default swimlane', async () => {
        const r = await parse(
            `config\ndefault swimlane utilization-warn-at:80% utilization-over-at:100%\nroadmap r\nswimlane s capacity:5 utilization-warn-at:75% utilization-over-at:120%\n  item x duration:1w\n`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
        const r2 = await parse(
            `roadmap r\nswimlane s capacity:5 utilization-warn-at:0.5 utilization-over-at:1.25\n  item x duration:1w\n`,
        );
        expect(errorMessages(r2.diagnostics)).toEqual([]);
    });

    it('Rule 17d: utilization-*-at:none opts out of that color band', async () => {
        const r = await parse(
            `roadmap r\nswimlane s capacity:5 utilization-warn-at:none utilization-over-at:none\n  item x duration:1w\n`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('Rule 17d: bare integers are rejected with a disambiguation hint', async () => {
        const r = await parse(
            `roadmap r\nswimlane s capacity:5 utilization-warn-at:80\n  item x duration:1w\n`,
        );
        expect(
            hasError(
                errorMessages(r.diagnostics),
                /utilization-warn-at.*"80".*Use the percent form.*"80%".*decimal-fraction.*"0\.80"/i,
            ),
        ).toBe(true);
    });

    it('Rule 17d: malformed values are rejected', async () => {
        const r = await parse(
            `roadmap r\nswimlane s capacity:5 utilization-over-at:maybe\n  item x duration:1w\n`,
        );
        expect(
            hasError(
                errorMessages(r.diagnostics),
                /utilization-over-at.*positive percent.*decimal fraction.*none/i,
            ),
        ).toBe(true);
    });

    it('Rule 17d: utilization-warn-at on an item is an error', async () => {
        const r = await parse(
            `roadmap r\nswimlane s\n  item x duration:1w utilization-warn-at:50%\n`,
        );
        expect(
            hasError(errorMessages(r.diagnostics), /utilization-warn-at.*only valid on.*swimlane/i),
        ).toBe(true);
    });

    it('Rule 17d (ordering): warn > over is an error', async () => {
        const r = await parse(
            `roadmap r\nswimlane s capacity:5 utilization-warn-at:120% utilization-over-at:100%\n  item x duration:1w\n`,
        );
        expect(
            hasError(
                errorMessages(r.diagnostics),
                /utilization-warn-at.*120%.*must be ≤.*utilization-over-at.*100%/i,
            ),
        ).toBe(true);
    });

    it('Rule 17d (ordering): warn == over is allowed (binary indicator)', async () => {
        const r = await parse(
            `roadmap r\nswimlane s capacity:5 utilization-warn-at:100% utilization-over-at:100%\n  item x duration:1w\n`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('Rule 17d (ordering): `none` on either side skips the comparison', async () => {
        const r = await parse(
            `roadmap r\nswimlane s capacity:5 utilization-warn-at:none utilization-over-at:50%\n  item x duration:1w\n`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
        const r2 = await parse(
            `roadmap r\nswimlane s capacity:5 utilization-warn-at:200% utilization-over-at:none\n  item x duration:1w\n`,
        );
        expect(errorMessages(r2.diagnostics)).toEqual([]);
    });

    it('Rule 17d (ordering): default swimlane is also checked', async () => {
        const r = await parse(
            `config\ndefault swimlane utilization-warn-at:120% utilization-over-at:100%\nroadmap r\nswimlane s capacity:5\n  item x duration:1w\n`,
        );
        expect(
            hasError(
                errorMessages(r.diagnostics),
                /utilization-warn-at.*must be ≤.*utilization-over-at/i,
            ),
        ).toBe(true);
    });

    it('default swimlane capacity is banned (rule: lane budgets must be explicit)', async () => {
        const r = await parse(
            `config\ndefault swimlane capacity:5\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(hasError(warningMessages(r.diagnostics), /capacity.*default swimlane/i)).toBe(true);
    });

    it('default item capacity is allowed', async () => {
        const r = await parse(
            `config\ndefault item capacity:1\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('Rule 17e: capacity-icon built-in identifier is accepted in style block', async () => {
        const r = await parse(
            `config\nstyle finance\n  capacity-icon: person\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('Rule 17e: capacity-icon string literal is accepted in default swimlane', async () => {
        const r = await parse(
            `config\ndefault swimlane capacity-icon:"⚙"\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('Rule 17e: capacity-icon symbol reference is accepted when declared earlier', async () => {
        const r = await parse(
            `config\nsymbol budget unicode:"💰"\nstyle finance\n  capacity-icon: budget\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('Rule 17e: capacity-icon as inline property on roadmap entity is a warning (rule 20)', async () => {
        const r = await parse(`roadmap r\nswimlane s capacity-icon:person\n  item x duration:1w\n`);
        expect(
            hasError(warningMessages(r.diagnostics), /Raw style property "capacity-icon"/i),
        ).toBe(true);
    });

    // --- Symbol declaration (rules 17f–17k) ---

    it('Rule 17f: symbol without unicode: is an error', async () => {
        const r = await parse(
            `config\nsymbol budget "Budget"\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(hasError(errorMessages(r.diagnostics), /requires a "unicode/i)).toBe(true);
    });

    it('Rule 17g: symbol with empty unicode string is an error', async () => {
        const r = await parse(
            `config\nsymbol budget unicode:""\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(hasError(errorMessages(r.diagnostics), /unicode.*non-empty/i)).toBe(true);
    });

    it('Rule 17h: symbol ascii longer than 3 chars is an error', async () => {
        const r = await parse(
            `config\nsymbol budget unicode:"💰" ascii:"BUDG"\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(hasError(errorMessages(r.diagnostics), /ascii.*1-3 ASCII/i)).toBe(true);
    });

    it('Rule 17h: symbol ascii of 1-3 ASCII chars is accepted', async () => {
        const r = await parse(
            `config\nsymbol budget unicode:"💰" ascii:"$"\nsymbol star unicode:"⭐" ascii:"*"\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('Rule 17i: symbol id shadowing a built-in icon name is an error', async () => {
        const r = await parse(
            `config\nsymbol points unicode:"💰"\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(hasError(errorMessages(r.diagnostics), /collides with a built-in icon name/i)).toBe(
            true,
        );
    });

    it('Rule 17j: duplicate symbol ids are an error', async () => {
        const r = await parse(
            `config\nsymbol budget unicode:"💰"\nsymbol budget unicode:"$"\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(hasError(errorMessages(r.diagnostics), /Duplicate symbol id/i)).toBe(true);
    });

    it('Rule 17k: capacity-icon referencing an unknown symbol is an error', async () => {
        const r = await parse(
            `config\nstyle finance\n  capacity-icon: nonesuch\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(
            hasError(errorMessages(r.diagnostics), /capacity-icon.*nonesuch.*neither a built-in/i),
        ).toBe(true);
    });

    it('Rule 17k: capacity-icon referencing a symbol declared later is a forward-reference error', async () => {
        const r = await parse(
            `config\nstyle finance\n  capacity-icon: budget\nsymbol budget unicode:"💰"\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(
            hasError(
                errorMessages(r.diagnostics),
                /capacity-icon.*budget.*before its declaration/i,
            ),
        ).toBe(true);
    });

    it('Rule 17k: icon: referencing an unknown symbol is an error', async () => {
        const r = await parse(
            `config\nstyle finance\n  icon: mystery\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(hasError(errorMessages(r.diagnostics), /icon.*mystery.*neither a built-in/i)).toBe(
            true,
        );
    });

    it.each([
        ['icon', 'budget'],
        ['capacity-icon', 'budget'],
    ])(
        'Rule 17k: defers an unknown %s: to resolveIncludes in a file with a config:merge include',
        async (key, value) => {
            const r = await parse(
                `include "icons.nowline" roadmap:ignore\nconfig\nstyle finance\n  ${key}: ${value}\nroadmap r\nswimlane s\n  item x duration:1w\n`,
            );
            expect(
                errorMessages(r.diagnostics).filter((m) => /neither a built-in/.test(m)),
            ).toEqual([]);
        },
    );

    it.each(['config:ignore', 'config:isolate'])(
        'Rule 17k: still reports an unknown symbol when the only include is %s',
        async (mode) => {
            const r = await parse(
                `include "icons.nowline" ${mode} roadmap:ignore\nconfig\nstyle finance\n  icon: budget\nroadmap r\nswimlane s\n  item x duration:1w\n`,
            );
            expect(
                hasError(errorMessages(r.diagnostics), /icon.*budget.*neither a built-in/i),
            ).toBe(true);
        },
    );

    it('Rule 17k: still reports a forward reference in a file with a config:merge include', async () => {
        const r = await parse(
            `include "icons.nowline"\nconfig\nstyle finance\n  icon: budget\nsymbol budget unicode:"💰"\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(
            hasError(errorMessages(r.diagnostics), /icon.*budget.*before its declaration/i),
        ).toBe(true);
    });

    it('Rule 17k: built-in icon name (shield) is accepted', async () => {
        const r = await parse(
            `config\nstyle danger\n  icon: shield\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('lane and item capacity are independent — item capacity without lane capacity is OK', async () => {
        const r = await parse(`roadmap r\nswimlane s\n  item x duration:1w capacity:3\n`);
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('lane capacity without item capacity is OK', async () => {
        const r = await parse(`roadmap r\nswimlane s capacity:5\n  item x duration:1w\n`);
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    // --- Vocabulary aliases (additive, behavior-equivalent) ---

    it('accepts status alias "active" (= in-progress)', async () => {
        const r = await parse(`roadmap r\nswimlane s\n  item x duration:1w status:active\n`);
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('accepts status alias "completed" (= done)', async () => {
        const r = await parse(`roadmap r\nswimlane s\n  item x duration:1w status:completed\n`);
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('accepts color alias "grey" inside a style block (= gray)', async () => {
        const r = await parse(
            `config\nstyle muted\n  bg: grey\nroadmap r\nswimlane s\n  item x duration:1w style:muted\n`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('accepts color alias "violet" inside a style block (= purple)', async () => {
        const r = await parse(
            `config\nstyle accent\n  bg: violet\nroadmap r\nswimlane s\n  item x duration:1w style:accent\n`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    // --- Pre-release renames: old spellings must be rejected ---

    it('rejects shadow:fuzzy (renamed to soft)', async () => {
        const r = await parse(
            `config\nstyle elevated\n  shadow: fuzzy\nroadmap r\nswimlane s\n  item x duration:1w style:elevated\n`,
        );
        expect(hasError(errorMessages(r.diagnostics), /shadow/i)).toBe(true);
    });

    it('accepts shadow:soft, which draws as subtle (NL.W0712)', async () => {
        const r = await parse(
            `config\nstyle elevated\n  shadow: soft\nroadmap r\nswimlane s\n  item x duration:1w style:elevated\n`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
        expect(warningMessages(r.diagnostics)).toEqual([
            'shadow:soft now draws as subtle: the soft shadow is gone, and the rest of the style stands. Write shadow:subtle to say so.',
        ]);
    });

    it.each(['none', 'subtle', 'hard'])('draws no NL.W0712 for shadow:%s', async (kind) => {
        const r = await parse(
            `config\nstyle elevated\n  shadow: ${kind}\ndefault item shadow:${kind}\nroadmap r\nswimlane s\n  item x duration:1w style:elevated\n`,
        );
        expect(warningMessages(r.diagnostics)).toEqual([]);
    });

    it('draws NL.W0712 once on a default line carrying shadow:soft', async () => {
        const r = await parse(
            `config\ndefault item shadow:soft\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        expect(r.diagnostics.map((d) => (d.data as { code?: string } | undefined)?.code)).toEqual([
            'NL.W0712',
        ]);
    });

    it('rejects the legacy "glyph" keyword (renamed to "symbol")', async () => {
        // The keyword `glyph` is no longer a config-section keyword, so the
        // parser refuses the line. Surface error on either parserErrors or
        // validation diagnostics — the parser front-ends differ.
        const r = await parse(
            `config\nglyph budget unicode:"💰"\nroadmap r\nswimlane s\n  item x duration:1w\n`,
        );
        const hadProblem =
            r.parserErrors.length > 0 ||
            r.lexerErrors.length > 0 ||
            r.diagnostics.some((d) => d.severity === 'error');
        expect(hadProblem).toBe(true);
    });

    // --- NL.W0700: unknown property on entity declaration ---

    it('NL.W0700: unknown roadmap property emits a warning, not an error', async () => {
        const r = await parse(
            `roadmap r "R" start:2026-01-05 scale:1w now:2026-01-25\nswimlane s\n  item x duration:1w\n`,
        );
        const warnings = warningMessages(r.diagnostics);
        expect(warnings.some((m) => /Unknown property "now" on/.test(m))).toBe(true);
        expect(hasError(errorMessages(r.diagnostics), /Unknown property "now"/)).toBe(false);
    });

    it('NL.W0700: unknown item property emits exactly one warning', async () => {
        const r = await parse(`roadmap r\nswimlane s\n  item a duration:1w foo:bar\n`);
        const warnings = warningMessages(r.diagnostics).filter((m) =>
            /Unknown property "foo"/.test(m),
        );
        expect(warnings.length).toBe(1);
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('NL.W0700: typo close to a known key includes a "did you mean" suggestion', async () => {
        const r = await parse(`roadmap r\nswimlane s\n  item a duration:1w ownr:jane\n`);
        const warnings = warningMessages(r.diagnostics);
        const hit = warnings.find((m) => /Unknown property "ownr"/.test(m));
        expect(hit).toBeDefined();
        expect(hit).toMatch(/Did you mean "owner"\?/);
    });

    it('NL.W0700: description: as a property warns on every entity and points to the directive', async () => {
        const r = await parse(
            `${[
                `roadmap r "R" start:2026-01-05 description:"a"`,
                `anchor k date:2026-01-12 description:"b"`,
                `swimlane s description:"c"`,
                `  item a duration:1w description:"d"`,
                `  parallel p description:"e"`,
                `    item b duration:1w`,
                `    item c duration:1w`,
                `  group g description:"f"`,
                `    item d duration:1w`,
                `milestone m date:2026-02-02 description:"g"`,
                `footnote fn "N" on:a description:"h"`,
            ].join('\n')}\n`,
        );
        const warnings = warningMessages(r.diagnostics).filter((m) => /Unknown property/.test(m));
        expect(warnings).toHaveLength(8);
        for (const w of warnings) {
            expect(w).toMatch(/Unknown property "description" on /);
            expect(w).not.toMatch(/Did you mean/);
            expect(w).toMatch(/indent it under the declaration as description "text"/);
        }
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('NL.W0700: description: as a property warns on a symbol and a color line too', async () => {
        const r = await parse(
            `${[
                `config`,
                `symbol rocket unicode:"R" description:"x"`,
                `color brand light:#123456 description:"y"`,
                `roadmap r`,
                `swimlane s`,
                `  item a duration:1w`,
            ].join('\n')}\n`,
        );
        const warnings = warningMessages(r.diagnostics).filter((m) => /Unknown property/.test(m));
        expect(warnings).toEqual([
            'Unknown property "description" on symbol "rocket". The renderer ignores it. "description" is a directive: indent it under the declaration as description "text".',
            'Unknown property "description" on color "brand". The renderer ignores it. "description" is a directive: indent it under the declaration as description "text".',
        ]);
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('NL.W0700: the description directive form draws no warning', async () => {
        const r = await parse(
            `${[
                `roadmap r "R" start:2026-01-05`,
                `  description "A roadmap"`,
                `swimlane s`,
                `  description "A lane"`,
                `  item a duration:1w`,
                `    description "An item"`,
                `milestone m date:2026-02-02`,
                `  description "A milestone"`,
            ].join('\n')}\n`,
        );
        expect(r.parserErrors).toEqual([]);
        expect(warningMessages(r.diagnostics)).toEqual([]);
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('NL.W0700: description: on a default line is a warning on every entity type', async () => {
        const r = await parse(
            `${[
                `config`,
                `default item description:"x"`,
                `default swimlane description:"x"`,
                `default roadmap description:"x"`,
                `default parallel description:"x"`,
                `default group description:"x"`,
                `roadmap r`,
                `swimlane s`,
                `  item a duration:1w`,
            ].join('\n')}\n`,
        );
        expect(
            warningMessages(r.diagnostics).filter((m) => /"description" cannot be set on/.test(m)),
        ).toHaveLength(5);
    });

    it('NL.W0700: "progress" on an item suggests status: + remaining:', async () => {
        const r = await parse(`roadmap r\nswimlane s\n  item a duration:1w progress:60\n`);
        const warnings = warningMessages(r.diagnostics);
        const hit = warnings.find((m) => /Unknown property "progress"/.test(m));
        expect(hit).toBeDefined();
        expect(hit).toMatch(/Did you mean "status: \+ remaining:"\?/);
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('NL.W0700: "progress" on a roadmap line has no remaining-based suggestion', async () => {
        // The roadmap declaration has no `remaining:` support, so the concept
        // alias is gated off — the message must not point at status/remaining.
        const r = await parse(`roadmap r "R" start:2026-01-05 scale:1w progress:60\n`);
        const warnings = warningMessages(r.diagnostics);
        const hit = warnings.find((m) => /Unknown property "progress"/.test(m));
        expect(hit).toBeDefined();
        expect(hit).not.toMatch(/remaining:/);
    });

    it('NL.W0700: date: and start: on an item warn and suggest after:<date>', async () => {
        // Work has no fixed start pin (specs/dsl.md § Item Properties).
        const r = await parse(
            `roadmap r "R" start:2026-01-05\nswimlane s\n  item a duration:1w date:2026-02-02\n  item b duration:1w start:2026-02-09\n`,
        );
        const warnings = warningMessages(r.diagnostics).filter((m) => /Unknown property/.test(m));
        expect(warnings).toEqual([
            'Unknown property "date" on item "a". The renderer ignores it. Did you mean "after:<date>"?',
            'Unknown property "start" on item "b". The renderer ignores it. Did you mean "after:<date>"?',
        ]);
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('NL.W0700: date: on a group or parallel suggests after:<date>; on a swimlane it does not', async () => {
        const r = await parse(
            `${[
                `roadmap r "R" start:2026-01-05`,
                `swimlane s date:2026-02-02`,
                `  group g start:2026-02-02`,
                `    item a duration:1w`,
                `  parallel p date:2026-02-02`,
                `    item b duration:1w`,
            ].join('\n')}\n`,
        );
        const warnings = warningMessages(r.diagnostics).filter((m) => /Unknown property/.test(m));
        expect(warnings).toHaveLength(3);
        // An inline date in after: is not valid on a swimlane (Validation Rule 24a).
        expect(warnings.find((m) => /on swimlane/.test(m))).not.toMatch(/after:<date>/);
        expect(warnings.filter((m) => /Did you mean "after:<date>"\?/.test(m))).toHaveLength(2);
    });

    it('NL.W0700: roadmap start: and anchor or milestone date: stay known', async () => {
        const r = await parse(
            `roadmap r "R" start:2026-01-05\nanchor k date:2026-01-12\nswimlane s\n  item a duration:1w\nmilestone m date:2026-02-02\n`,
        );
        expect(warningMessages(r.diagnostics).filter((m) => /Unknown property/.test(m))).toEqual(
            [],
        );
    });

    it('NL.W0700: documented per-entity properties produce no warnings', async () => {
        const r = await parse(
            `${[
                `roadmap r "R" start:2026-01-05 length:6m scale:1w calendar:business author:"Jane"`,
                `  description "A roadmap"`,
                `swimlane s "S" owner:jane capacity:5 utilization-warn-at:80% utilization-over-at:100%`,
                `  anchor kickoff date:2026-01-05`,
                `  milestone launch date:2026-02-15`,
                `  item x "X" duration:1w status:in-progress owner:jane after:kickoff remaining:50%`,
                `  parallel`,
                `    item p1 "P1" duration:1w owner:jane`,
                `    item p2 "P2" duration:1w owner:jane`,
                `  group g1`,
                `    item g1a "G1A" duration:1w`,
                `    item g1b "G1B" duration:1w`,
                `  footnote fn1 "Note" on:x`,
                `person jane "Jane Doe"`,
                `team team-a "Team A"`,
            ].join('\n')}\n`,
        );
        const warnings = warningMessages(r.diagnostics).filter((m) => /Unknown property/.test(m));
        expect(warnings).toEqual([]);
    });

    it('NL.W0700: raw style key on an entity is a warning and does NOT emit a duplicate warning', async () => {
        const r = await parse(`roadmap r\nswimlane s\n  item a duration:1w bg:#ff0000\n`);
        expect(hasError(warningMessages(r.diagnostics), /Raw style property "bg"/)).toBe(true);
        const warnings = warningMessages(r.diagnostics).filter((m) =>
            /Unknown property "bg"/.test(m),
        );
        expect(warnings).toEqual([]);
    });
});

describe('diagnostics that echo an item title', () => {
    // A title can carry an explicit line break (`\n` in the source parses to a
    // real newline, and the chart paints two lines), but a diagnostic is one
    // line of text: the break shows as a single space.
    it('shows "Technology\\nSelection" as "Technology Selection" in a message', async () => {
        // Title-only item with neither size: nor duration: NL.E0600 echoes its
        // title (`displayName`).
        const missing = await parse(`roadmap r\nswimlane s\n  item "Technology\\nSelection"\n`);
        const e0600 = errorMessages(missing.diagnostics).filter((m) =>
            /requires a "size:"/.test(m),
        );
        expect(e0600).toEqual([
            'Item "Technology Selection" requires a "size:" or "duration:" property.',
        ]);

        // An unknown property names the entity (`describeNode`), title-only too.
        const unknown = await parse(
            `roadmap r\nswimlane s\n  item "Technology\\nSelection" duration:1w foo:bar\n`,
        );
        const w0700 = warningMessages(unknown.diagnostics).filter((m) =>
            /Unknown property "foo"/.test(m),
        );
        expect(w0700).toHaveLength(1);
        expect(w0700[0]).toContain('item "Technology Selection"');

        // No diagnostic carries a raw line break.
        for (const m of [...e0600, ...w0700]) expect(m).not.toMatch(/[\r\n]/);
    });
});

// `non-working` is a roadmap style key (specs/dsl.md style table, rule 19 and
// 20; specs/working-calendar.md 4.2): `hide` or `show`, set on the config
// default line. Any other value is exactly one NL.E0800. The key is not in the
// generic enum table, so no NL.E0802 and no colour bypass reaches it.
describe('non-working style key', () => {
    const body = 'roadmap r\nswimlane s\n  item x duration:1w\n';
    const NBSP = '\u00A0';

    type Outcome = Awaited<ReturnType<typeof parse>>;

    const e0800 = (r: Outcome) =>
        r.diagnostics.filter((d) => (d.data as { code?: string } | undefined)?.code === 'NL.E0800');

    it('accepts hide and show on the default roadmap line', async () => {
        for (const value of ['hide', 'show']) {
            const r = await parse(`config\ndefault roadmap non-working:${value}\n${body}`);
            expect(errorMessages(r.diagnostics)).toEqual([]);
        }
    });

    it('rejects a word that is not hide or show with exactly one NL.E0800', async () => {
        const r = await parse(`config\ndefault roadmap non-working:maybe\n${body}`);
        expect(errorMessages(r.diagnostics)).toEqual([
            'Invalid non-working value "maybe". Use hide or show.',
        ]);
        expect(e0800(r)).toHaveLength(1);
    });

    it('rejects a colour literal with exactly one NL.E0800 (no colour bypass)', async () => {
        const r = await parse(`config\ndefault roadmap non-working:#fff\n${body}`);
        expect(errorMessages(r.diagnostics)).toEqual([
            'Invalid non-working value "#fff". Use hide or show.',
        ]);
        expect(e0800(r)).toHaveLength(1);
    });

    it('rejects a bad value in a style block with exactly one NL.E0800', async () => {
        const r = await parse(`config\nstyle night\n  non-working: maybe\n${body}`);
        expect(errorMessages(r.diagnostics)).toEqual([
            'Invalid non-working value "maybe". Use hide or show.',
        ]);
        expect(e0800(r)).toHaveLength(1);
    });

    it('accepts hide and show in a style block', async () => {
        for (const value of ['hide', 'show']) {
            const r = await parse(`config\nstyle night\n  non-working: ${value}\n${body}`);
            expect(errorMessages(r.diagnostics)).toEqual([]);
        }
    });

    it('warns on the key raw on the roadmap line with only the Rule 20 warning', async () => {
        const r = await parse(`roadmap r non-working:show\nswimlane s\n  item x duration:1w\n`);
        expect(errorMessages(r.diagnostics)).toEqual([]);
        const warnings = warningMessages(r.diagnostics);
        expect(warnings).toHaveLength(1);
        expect(warnings[0]).toMatch(/Raw style property "non-working"/i);
        expect(e0800(r)).toEqual([]);
    });

    // The validator always writes the en-US text and stashes `{ code, args }`
    // for a surface to re-render in the operator's locale (specs/
    // localization.md), so the French text is checked from that data.
    it('translates the message into French', async () => {
        const r = await parse(
            `nowline v1 locale:fr\nconfig\ndefault roadmap non-working:maybe\n${body}`,
        );
        const [diag] = e0800(r);
        expect(e0800(r)).toHaveLength(1);
        const { code, args } = diag.data as { code: 'NL.E0800'; args: [{ value: string }] };
        expect(tr('fr', code, ...args)).toBe(
            `Valeur non-working invalide \u00AB${NBSP}maybe${NBSP}\u00BB. Utilisez hide ou show.`,
        );
    });
});

// Rule 19 style values and unknown style keys carry stable codes (NL.E0801
// colour, NL.E0802 enum, NL.E0803 unknown key). The English text predates the
// codes and must not change by accident, so each case pins it exactly. NL.E0801
// changed once on purpose, to name declared colors (specs/dsl.md rule 17r). Both paths are
// covered: a `style` block (checkStylePropertyEnum) and a `default` line
// (the entity-property switch).
describe('style value codes', () => {
    const body = 'roadmap r\nswimlane s\n  item x duration:1w\n';
    const NBSP = '\u00A0';

    type Outcome = Awaited<ReturnType<typeof parse>>;
    type Coded = { code: string; args: unknown[] };

    const coded = (r: Outcome) =>
        r.diagnostics
            .filter((d) => d.severity === 1 || d.severity === 2)
            .map((d) => ({ message: d.message, data: d.data as Coded | undefined }));

    const cases: Array<{
        name: string;
        src: string;
        code: string;
        en: string;
        fr: string;
    }> = [
        {
            name: 'bad colour in a style block',
            src: `config\nstyle s1\n  bg: chartreuse-ish\n${body}`,
            code: 'NL.E0801',
            en: 'Invalid color "chartreuse-ish" for "bg". Use a named color, hex value, "none", or the id of a color declared in config.',
            fr: `Couleur invalide \u00AB${NBSP}chartreuse-ish${NBSP}\u00BB pour \u00AB${NBSP}bg${NBSP}\u00BB. Utilisez une couleur nommée, une valeur hexadécimale, \u00AB${NBSP}none${NBSP}\u00BB ou l'identifiant d'une couleur déclarée dans la config.`,
        },
        {
            name: 'bad colour on a default line',
            src: `config\ndefault item fg:chartreuse-ish\n${body}`,
            code: 'NL.E0801',
            en: 'Invalid color "chartreuse-ish" for "fg". Use a named color, hex value, "none", or the id of a color declared in config.',
            fr: `Couleur invalide \u00AB${NBSP}chartreuse-ish${NBSP}\u00BB pour \u00AB${NBSP}fg${NBSP}\u00BB. Utilisez une couleur nommée, une valeur hexadécimale, \u00AB${NBSP}none${NBSP}\u00BB ou l'identifiant d'une couleur déclarée dans la config.`,
        },
        {
            name: 'bad enum value in a style block',
            src: `config\nstyle s1\n  border: wavy\n${body}`,
            code: 'NL.E0802',
            en: 'Invalid value "wavy" for "border". Allowed: solid, dashed, dotted.',
            fr: `Valeur invalide \u00AB${NBSP}wavy${NBSP}\u00BB pour \u00AB${NBSP}border${NBSP}\u00BB. Valeurs admises${NBSP}: solid, dashed, dotted.`,
        },
        {
            name: 'bad enum value on a default line',
            src: `config\ndefault item shadow:loud\n${body}`,
            code: 'NL.E0802',
            en: 'Invalid value "loud" for "shadow". Allowed: none, subtle, soft, hard.',
            fr: `Valeur invalide \u00AB${NBSP}loud${NBSP}\u00BB pour \u00AB${NBSP}shadow${NBSP}\u00BB. Valeurs admises${NBSP}: none, subtle, soft, hard.`,
        },
        {
            name: 'unknown key in a style block',
            src: `config\nstyle s1\n  sparkle: lots\n${body}`,
            code: 'NL.E0803',
            en: 'Unknown style property "sparkle".',
            fr: `Propriété de style inconnue \u00AB${NBSP}sparkle${NBSP}\u00BB.`,
        },
    ];

    for (const c of cases) {
        it(`${c.name} is exactly one ${c.code} with unchanged English text`, async () => {
            const r = await parse(c.src);
            const errors = coded(r);
            expect(errors.map((e) => e.message)).toEqual([c.en]);
            expect(errors[0].data?.code).toBe(c.code);
        });

        it(`${c.name} renders ${c.code} in French from its data`, async () => {
            const r = await parse(c.src);
            const [error] = coded(r);
            // One code stands in for the case's code: `tr` is generic per code,
            // and the runtime lookup goes by the string either way.
            const { code, args } = error.data as { code: 'NL.E0803'; args: [{ key: string }] };
            expect(tr('fr', code, ...args)).toBe(c.fr);
        });
    }

    // Before the code, these messages fell to the text heuristic, which
    // mislabels a key or value that happens to contain one of its trigger
    // words (here "duration"). The stable code now wins.
    it('resolves to the stable code, not the message heuristic', async () => {
        const r = await parse(`config\nstyle s1\n  duration: long\n${body}`);
        const [diag] = r.diagnostics.filter((d) => d.severity === 2);
        expect(diag.message).toBe('Unknown style property "duration".');
        expect(resolveDiagnosticCode(diag)).toBe('NL.E0803');
    });
});

// An ignored raw style key can't also fail the run: on a declaration Rule 20
// covers, the key is NL.E0804 alone and its value isn't checked (r5.f3). Where
// the key is read (a `style` block, a `default` line) a bad value still errors.
describe('a raw style key is ignored, so its value is not checked', () => {
    const head = 'roadmap r start:2026-01-05\n';
    const codes = (r: Awaited<ReturnType<typeof parse>>) =>
        r.diagnostics.map((d) => [d.severity, (d.data as { code?: string } | undefined)?.code]);

    it.each([
        ['an enum value', 'swimlane s\n  item a duration:1w border:wavy\n'],
        ['a color', 'swimlane s\n  item a duration:1w bg:nope\n'],
        [
            'a hide part on a milestone',
            'milestone m date:2026-02-02 hide:bogus\nswimlane s\n  item a duration:1w\n',
        ],
        ['a color on a swimlane', 'swimlane s bg:nope\n  item a duration:1w\n'],
        ['a color in a group', 'swimlane s\n  group g fg:nope\n    item a duration:1w\n'],
    ])('%s gives only NL.E0804 (a warning)', async (_what, body) => {
        const r = await parse(`${head}${body}`);
        expect(errorMessages(r.diagnostics)).toEqual([]);
        expect(codes(r)).toEqual([[2, 'NL.E0804']]);
    });

    it('keeps hide checked on an item, a swimlane, a group and a parallel', async () => {
        for (const line of [
            'swimlane s\n  item a duration:1w hide:bogus\n',
            'swimlane s hide:bogus\n  item a duration:1w\n',
            'swimlane s\n  group g hide:bogus\n    item a duration:1w\n',
            'swimlane s\n  parallel p hide:bogus\n    item a duration:1w\n    item b duration:1w\n',
        ]) {
            const r = await parse(`${head}${line}`);
            expect(codes(r), line).toEqual([[1, 'NL.E0802']]);
        }
    });

    it('still errors on a bad value in a style block or a default line', async () => {
        const body = 'swimlane s\n  item a duration:1w\n';
        const style = await parse(`config\nstyle chip\n  border: wavy\n  bg: nope\n${head}${body}`);
        expect(codes(style).sort()).toEqual([
            [1, 'NL.E0801'],
            [1, 'NL.E0802'],
        ]);
        const dflt = await parse(`config\ndefault item border:wavy bg:nope\n${head}${body}`);
        expect(codes(dflt).sort()).toEqual([
            [1, 'NL.E0801'],
            [1, 'NL.E0802'],
        ]);
    });
});

// Rule 20 raw style properties and the symbol rules (17f–17k) carry stable
// codes (NL.E0804–E0812). As with the style value codes above, the English
// text predates the codes and must not change, so each case pins it exactly.
describe('raw style and symbol codes', () => {
    const body = 'roadmap r\nswimlane s\n  item x duration:1w\n';
    const NBSP = ' ';
    const q = (s: string) => `«${NBSP}${s}${NBSP}»`;
    const iconBuiltins =
        'calendar, lock, multiplier, none, people, person, points, shield, time, warning';
    const capacityBuiltins = 'multiplier, none, people, person, points, time';

    type Outcome = Awaited<ReturnType<typeof parse>>;
    type Coded = { code: string; args: unknown[] };

    const coded = (r: Outcome) =>
        r.diagnostics
            .filter((d) => d.severity === 1 || d.severity === 2)
            .map((d) => ({ message: d.message, data: d.data as Coded | undefined }));

    const cases: Array<{
        name: string;
        src: string;
        code: string;
        en: string;
        fr: string;
    }> = [
        {
            name: 'raw style property on an item',
            src: 'roadmap r\nswimlane s\n  item x duration:1w bg:red\n',
            code: 'NL.E0804',
            en: 'Raw style property "bg" is not allowed on item "x". Declare a named style in config and reference it via "style:id".',
            fr: `La propriété de style brute ${q('bg')} n'est pas permise sur item "x". Déclarez un style nommé dans la config et référencez-le avec ${q('style:id')}.`,
        },
        {
            name: 'symbol id shadowing a built-in icon',
            src: `config\nsymbol points unicode:"💰"\n${body}`,
            code: 'NL.E0805',
            en: `Symbol id "points" collides with a built-in icon name. Reserved built-ins: ${iconBuiltins}.`,
            fr: `L'identifiant de symbole ${q('points')} entre en conflit avec le nom d'une icône intégrée. Noms réservés${NBSP}: ${iconBuiltins}.`,
        },
        {
            name: 'symbol without unicode:',
            src: `config\nsymbol budget "Budget"\n${body}`,
            code: 'NL.E0806',
            en: 'Symbol "budget" requires a "unicode:" property (e.g. unicode:"💰" or unicode:"\\u{1F464}").',
            fr: `Le symbole ${q('budget')} exige une propriété ${q('unicode:')} (p.${NBSP}ex. unicode:"💰" ou unicode:"\\u{1F464}").`,
        },
        {
            name: 'symbol with an empty unicode:',
            src: `config\nsymbol budget unicode:""\n${body}`,
            code: 'NL.E0807',
            en: 'Symbol "budget" unicode: must be a non-empty value.',
            fr: `La propriété ${q('unicode:')} du symbole ${q('budget')} doit avoir une valeur non vide.`,
        },
        {
            name: 'symbol ascii: too long',
            src: `config\nsymbol budget unicode:"💰" ascii:"BUDG"\n${body}`,
            code: 'NL.E0808',
            en: 'Symbol "budget" ascii: must be 1-3 ASCII characters (got 4 characters).',
            fr: `La propriété ${q('ascii:')} du symbole ${q('budget')} doit compter de 1 à 3 caractères ASCII (reçu${NBSP}: 4 caractères).`,
        },
        {
            name: 'symbol ascii: one non-ASCII character',
            src: `config\nsymbol budget unicode:"💰" ascii:"é"\n${body}`,
            code: 'NL.E0808',
            en: 'Symbol "budget" ascii: must be 1-3 ASCII characters (got 1 character).',
            fr: `La propriété ${q('ascii:')} du symbole ${q('budget')} doit compter de 1 à 3 caractères ASCII (reçu${NBSP}: 1 caractère).`,
        },
        {
            name: 'unknown symbol property',
            src: `config\nsymbol budget unicode:"💰" color:red\n${body}`,
            code: 'NL.E0809',
            en: 'Unknown symbol property "color". Allowed: unicode, ascii, link.',
            fr: `Propriété de symbole inconnue ${q('color')}. Valeurs admises${NBSP}: unicode, ascii, link.`,
        },
        {
            name: 'duplicate symbol id',
            src: `config\nsymbol budget unicode:"💰"\nsymbol budget unicode:"$"\n${body}`,
            code: 'NL.E0810',
            en: 'Duplicate symbol id "budget". First declared at line 2.',
            fr: `Identifiant de symbole en double ${q('budget')}. Première déclaration à line 2.`,
        },
        {
            name: 'capacity-icon naming an unknown symbol',
            src: `config\nstyle finance\n  capacity-icon: nonesuch\n${body}`,
            code: 'NL.E0811',
            en: `capacity-icon: "nonesuch" is neither a built-in (${capacityBuiltins}) nor a declared symbol. Add "symbol nonesuch unicode:..." earlier in config or use a quoted Unicode literal.`,
            fr: `capacity-icon: ${q('nonesuch')} n'est ni une icône intégrée (${capacityBuiltins}) ni un symbole déclaré. Ajoutez ${q('symbol nonesuch unicode:...')} plus haut dans la config ou utilisez un littéral Unicode entre guillemets.`,
        },
        {
            name: 'icon on a default line naming an unknown symbol',
            src: `config\ndefault item icon:mystery\n${body}`,
            code: 'NL.E0811',
            en: `icon: "mystery" is neither a built-in (${iconBuiltins}) nor a declared symbol. Add "symbol mystery unicode:..." earlier in config or use a quoted Unicode literal.`,
            fr: `icon: ${q('mystery')} n'est ni une icône intégrée (${iconBuiltins}) ni un symbole déclaré. Ajoutez ${q('symbol mystery unicode:...')} plus haut dans la config ou utilisez un littéral Unicode entre guillemets.`,
        },
        {
            name: 'capacity-icon referencing a later symbol',
            src: `config\nstyle finance\n  capacity-icon: budget\nsymbol budget unicode:"💰"\n${body}`,
            code: 'NL.E0812',
            en: 'capacity-icon: symbol "budget" is referenced before its declaration. Move "symbol budget" above this entry.',
            fr: `capacity-icon: le symbole ${q('budget')} est référencé avant sa déclaration. Déplacez ${q('symbol budget')} au-dessus de cette entrée.`,
        },
    ];

    for (const c of cases) {
        it(`${c.name} is exactly one ${c.code} with unchanged English text`, async () => {
            const r = await parse(c.src);
            const errors = coded(r);
            expect(errors.map((e) => e.message)).toEqual([c.en]);
            expect(errors[0].data?.code).toBe(c.code);
            expect(
                resolveDiagnosticCode(
                    r.diagnostics.filter((d) => d.severity === 1 || d.severity === 2)[0],
                ),
            ).toBe(c.code);
        });

        it(`${c.name} renders ${c.code} in French from its data`, async () => {
            const r = await parse(c.src);
            const [error] = coded(r);
            // One code stands in for the case's code: `tr` is generic per code,
            // and the runtime lookup goes by the string either way.
            const { code, args } = error.data as { code: 'NL.E0809'; args: [{ key: string }] };
            expect(tr('fr', code, ...args)).toBe(c.fr);
        });
    }
});

// Rule 20: header-height, header-position, timeline-position, minor-grid and
// non-working are read only from the roadmap's style. On another entity's `default` line they
// do nothing, so they warn (NL.W0703). Style blocks are left alone: one block
// can serve the roadmap and other entities alike.
describe('NL.W0703: roadmap-only style key on another default', () => {
    const body = 'roadmap r\nswimlane s\n  item x duration:1w\n';
    const NBSP = ' ';

    type Outcome = Awaited<ReturnType<typeof parse>>;

    const w0703 = (r: Outcome) =>
        r.diagnostics.filter((d) => (d.data as { code?: string } | undefined)?.code === 'NL.W0703');

    it.each([
        ['item', 'minor-grid:true'],
        ['swimlane', 'non-working:show'],
        ['group', 'header-height:lg'],
        ['milestone', 'timeline-position:both'],
        ['swimlane', 'header-position:above'],
        ['item', 'attribution-position:bottom'],
        ['anchor', 'attribution-position:swimlane'],
    ])('warns on default %s %s', async (entity, prop) => {
        const key = prop.split(':')[0];
        const r = await parse(`config\ndefault ${entity} ${prop}\n${body}`);
        expect(errorMessages(r.diagnostics)).toEqual([]);
        expect(warningMessages(r.diagnostics)).toEqual([
            `"${key}" on "default ${entity}" is ignored: it is a roadmap-only style key. Set it on "default roadmap" instead.`,
        ]);
        expect(w0703(r)).toHaveLength(1);
    });

    it('warns once per roadmap-only key on the same line', async () => {
        const r = await parse(
            `config\ndefault swimlane minor-grid:true non-working:show padding:sm\n${body}`,
        );
        expect(w0703(r).map((d) => (d.data as { args: [{ key: string }] }).args[0].key)).toEqual([
            'minor-grid',
            'non-working',
        ]);
    });

    it('stays clean on default roadmap', async () => {
        const r = await parse(
            `config\ndefault roadmap minor-grid:true non-working:show header-height:lg header-position:above timeline-position:both attribution-position:swimlane\n${body}`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
        expect(warningMessages(r.diagnostics)).toEqual([]);
    });

    it('does not check style blocks', async () => {
        const r = await parse(
            `config\nstyle grid\n  minor-grid: true\n  non-working: show\ndefault swimlane style:grid\n${body}`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
        expect(w0703(r)).toEqual([]);
    });

    it('keeps the value error alongside the warning for a bad value', async () => {
        const r = await parse(`config\ndefault item non-working:maybe\n${body}`);
        expect(errorMessages(r.diagnostics)).toEqual([
            'Invalid non-working value "maybe". Use hide or show.',
        ]);
        expect(w0703(r)).toHaveLength(1);
    });

    it('translates the message into French', async () => {
        const r = await parse(
            `nowline v1 locale:fr\nconfig\ndefault item minor-grid:true\n${body}`,
        );
        const [diag] = w0703(r);
        const { code, args } = diag.data as {
            code: 'NL.W0703';
            args: [{ key: string; entityType: string }];
        };
        expect(tr('fr', code, ...args)).toBe(
            `«${NBSP}minor-grid${NBSP}» sur «${NBSP}default item${NBSP}» est ignoré${NBSP}: c'est une clé de style propre à la roadmap. Définissez-la plutôt sur «${NBSP}default roadmap${NBSP}».`,
        );
    });
});

// Rule 20: a person, team, size, status, anchor, milestone or footnote draws
// only some style keys (ENTITY_DRAWN_STYLE_KEYS). A key it does not draw warns
// NL.W0703: on the key itself on `default anchor|milestone|footnote`, and on
// the `style:` key, naming every such key the referenced style sets.
describe('NL.W0703: style keys a vocabulary or marker entity does not draw', () => {
    const NBSP = '\u00A0';
    type Outcome = Awaited<ReturnType<typeof parse>>;
    const w0703 = (r: Outcome) =>
        r.diagnostics.filter((d) => (d.data as { code?: string } | undefined)?.code === 'NL.W0703');
    const lane = 'swimlane s\n  item x duration:1w\n';

    it.each([
        ['anchor', 'corner-radius:full'],
        ['milestone', 'padding:lg'],
        ['footnote', 'bg:red'],
        ['footnote', 'shadow:hard'],
        ['anchor', 'padding:sm'],
    ])('warns on default %s %s', async (entity, prop) => {
        const key = prop.split(':')[0];
        const r = await parse(`config\ndefault ${entity} ${prop}\nroadmap r\n${lane}`);
        expect(errorMessages(r.diagnostics)).toEqual([]);
        expect(warningMessages(r.diagnostics)).toEqual([
            `"${key}" on "default ${entity}" is ignored: ${entity}s do not draw it.`,
        ]);
    });

    it.each([
        [
            'anchor',
            'bg:red fg:blue text:navy border:dashed icon:shield shadow:hard font:mono weight:bold italic:true',
        ],
        [
            'milestone',
            'bg:red fg:blue text:navy border:dotted icon:lock shadow:hard font:serif weight:thin italic:true',
        ],
        ['footnote', 'fg:purple text:navy icon:warning font:mono weight:bold italic:true'],
    ])('stays clean on default %s with the keys it draws', async (entity, props) => {
        const r = await parse(`config\ndefault ${entity} ${props}\nroadmap r\n${lane}`);
        expect(errorMessages(r.diagnostics)).toEqual([]);
        expect(warningMessages(r.diagnostics)).toEqual([]);
    });

    it('keeps the roadmap-only wording for a roadmap-only key on default milestone', async () => {
        const r = await parse(`config\ndefault milestone minor-grid:true\nroadmap r\n${lane}`);
        expect(warningMessages(r.diagnostics)).toEqual([
            '"minor-grid" on "default milestone" is ignored: it is a roadmap-only style key. Set it on "default roadmap" instead.',
        ]);
    });

    it('does not widen the check to entities outside the table', async () => {
        const r = await parse(`config\ndefault item icon:shield bracket:solid\nroadmap r\n${lane}`);
        expect(w0703(r)).toEqual([]);
    });

    const loud = 'config\nstyle loud\n  bg: red\n  shadow: hard\n  text: navy\n  padding: lg\n';

    it.each([
        ['person sam "Sam" style:loud', 'person "sam"', ['bg', 'shadow', 'padding']],
        ['team core style:loud', 'team "core"', ['bg', 'shadow', 'padding']],
        ['size med effort:1w style:loud', 'size "med"', ['bg', 'shadow', 'padding']],
        ['status hold style:loud', 'status "hold"', ['shadow', 'padding']],
        ['anchor k date:2026-01-05 style:loud', 'anchor "k"', ['padding']],
        ['milestone m date:2026-01-12 style:loud', 'milestone "m"', ['padding']],
        ['footnote "N" on:x style:loud', 'footnote "N"', ['bg', 'shadow', 'padding']],
    ])('names the undrawn keys on the style: of %s', async (line, entity, keys) => {
        const r = await parse(`${loud}roadmap r start:2026-01-05\n${line}\n${lane}`);
        expect(errorMessages(r.diagnostics)).toEqual([]);
        const list =
            keys.length === 1
                ? `"${keys[0]}"`
                : `${keys
                      .slice(0, -1)
                      .map((k) => `"${k}"`)
                      .join(', ')} and "${keys[keys.length - 1]}"`;
        expect(warningMessages(r.diagnostics)).toEqual([
            `Style "loud" sets ${list}, which ${entity} does not draw. ${keys.length > 1 ? 'They are' : 'It is'} ignored here.`,
        ]);
        const [diag] = w0703(r);
        expect((diag.data as { args: [{ keys: string[] }] }).args[0].keys).toEqual(keys);
    });

    it('puts the warning on the style: key, not the style id', async () => {
        const r = await parse(`${loud}roadmap r start:2026-01-05\nstatus hold style:loud\n${lane}`);
        const [diag] = w0703(r);
        const line = 'status hold style:loud';
        expect(diag.range.start.character).toBe(line.indexOf('style'));
        expect(diag.range.end.character).toBe(line.indexOf('loud'));
    });

    it('checks a team nested in a team', async () => {
        const r = await parse(`${loud}roadmap r\nteam org\n  team core style:loud\n${lane}`);
        expect(errorMessages(r.diagnostics)).toEqual([]);
        expect(w0703(r)).toHaveLength(1);
    });

    it('checks the style: on a default line', async () => {
        const r = await parse(`${loud}default footnote style:loud\nroadmap r\n${lane}`);
        expect(warningMessages(r.diagnostics)).toEqual([
            'Style "loud" sets "bg", "shadow" and "padding", which "default footnote" does not draw. They are ignored here.',
        ]);
    });

    it('stays clean when the style sets only keys the entity draws', async () => {
        const r = await parse(
            'config\nstyle ink\n  text: purple\n  weight: bold\n  italic: true\n  font: mono\nroadmap r\nperson sam "Sam" style:ink\nteam core style:ink\nsize med effort:1w style:ink\nfootnote "N" on:x style:ink\n' +
                lane,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
        expect(warningMessages(r.diagnostics)).toEqual([]);
    });

    // Every entity that takes `style:` draws `icon` (specs/rendering.md
    // "Entity icons"), so it warns on none of them.
    it.each([
        'person sam "Sam" style:flag',
        'team core style:flag',
        'size med effort:1w style:flag',
        'status hold style:flag',
        'anchor k date:2026-01-05 style:flag',
        'milestone m date:2026-01-12 style:flag',
        'footnote "N" on:x style:flag',
    ])('stays clean on icon in the style: of %s', async (line) => {
        const r = await parse(
            `config\nstyle flag\n  icon: warning\nroadmap r start:2026-01-05\n${line}\n${lane}`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
        expect(w0703(r)).toEqual([]);
    });

    it('stays clean on a status style of bg, fg and text', async () => {
        const r = await parse(
            `config\nstyle hold\n  bg: yellow\n  fg: orange\n  text: navy\nroadmap r\nstatus hold style:hold\n${lane}`,
        );
        expect(warningMessages(r.diagnostics)).toEqual([]);
    });

    it('does not check the style block itself, nor an item using it', async () => {
        const r = await parse(`${loud}roadmap r\nswimlane s\n  item x duration:1w style:loud\n`);
        expect(warningMessages(r.diagnostics)).toEqual([]);
    });

    it('translates both forms into French', async () => {
        const r = await parse(
            `nowline v1 locale:fr\n${loud}default anchor padding:sm\nroadmap r\nperson sam style:loud\n${lane}`,
        );
        const texts = w0703(r).map((d) => {
            const { code, args } = d.data as { code: 'NL.W0703'; args: [never] };
            return tr('fr', code, ...args);
        });
        expect(texts.sort()).toEqual([
            `Le style «${NBSP}loud${NBSP}» définit «${NBSP}bg${NBSP}», «${NBSP}shadow${NBSP}» et «${NBSP}padding${NBSP}», que person "sam" ne dessine pas. Ces clés sont ignorées ici.`,
            `«${NBSP}padding${NBSP}» sur «${NBSP}default anchor${NBSP}» est ignoré${NBSP}: ce type d'entité ne la dessine pas.`,
        ]);
    });
});

// Rule 20: header-height:none removes every timeline date strip, so a
// timeline-position of bottom or both draws no dates (NL.W0704). The roadmap's
// style resolves as in layout: `default roadmap` (its `style:` block, then its
// own keys), then its own `style:`, a later key winning. Labels on the roadmap
// line style only their chips, so they never change the outcome.
describe('NL.W0704: header-height:none hides the timeline-position strip', () => {
    const body = 'swimlane s\n  item x duration:1w\n';
    const NBSP = '\u00A0';

    type Outcome = Awaited<ReturnType<typeof parse>>;

    const w0704 = (r: Outcome) =>
        r.diagnostics.filter((d) => (d.data as { code?: string } | undefined)?.code === 'NL.W0704');

    it.each(['bottom', 'both'])('warns on default roadmap timeline-position:%s', async (pos) => {
        const r = await parse(
            `config\ndefault roadmap header-height:none timeline-position:${pos}\nroadmap r\n${body}`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
        expect(warningMessages(r.diagnostics)).toEqual([
            `"timeline-position:${pos}" draws no dates: "header-height:none" removes every timeline date strip. Set header-height to xs, sm, md, lg or xl to show them.`,
        ]);
        const [diag] = w0704(r);
        expect(diag.range.start.line).toBe(1);
    });

    it('warns when a referenced style block supplies either key', async () => {
        const r = await parse(
            `config\nstyle dense\n  header-height: none\ndefault roadmap timeline-position:both\nroadmap r style:dense\n${body}`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
        expect(w0704(r)).toHaveLength(1);
    });

    it('ignores a label style on the roadmap that would supply the key', async () => {
        const r = await parse(
            `config\nstyle low\n  timeline-position: bottom\ndefault roadmap header-height:none\nroadmap r labels:flat\nlabel flat style:low\n${body}`,
        );
        expect(w0704(r)).toEqual([]);
    });

    it("warns when the default roadmap line's style block supplies the key", async () => {
        const r = await parse(
            `config\nstyle dense\n  header-height: none\ndefault roadmap style:dense timeline-position:both\nroadmap r\n${body}`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
        expect(w0704(r)).toHaveLength(1);
    });

    it("stays silent when the default roadmap line's own key overrides its style block", async () => {
        const r = await parse(
            `config\nstyle dense\n  header-height: none\n  timeline-position: both\ndefault roadmap header-height:md style:dense\nroadmap r\n${body}`,
        );
        expect(w0704(r)).toEqual([]);
    });

    it('stays silent when the default roadmap style is not declared in this file', async () => {
        const r = await parse(
            `config\ndefault roadmap header-height:none timeline-position:both style:elsewhere\nroadmap r\n${body}`,
        );
        expect(w0704(r)).toEqual([]);
    });

    it.each(['[roomy]', '[roomy, flat]', '[flat, roomy]'])(
        'still warns when roadmap labels:%s have styles that reset header-height',
        async (labels) => {
            const r = await parse(
                `config\nstyle tall\n  header-height: lg\nstyle dense\n  header-height: none\ndefault roadmap header-height:none timeline-position:both\nroadmap r labels:${labels}\nlabel roomy style:tall\nlabel flat style:dense\n${body}`,
            );
            expect(errorMessages(r.diagnostics)).toEqual([]);
            expect(w0704(r)).toHaveLength(1);
        },
    );

    it.each([
        ['top', 'default roadmap header-height:none timeline-position:top'],
        ['a visible strip', 'default roadmap header-height:xs timeline-position:both'],
        ['no position', 'default roadmap header-height:none'],
        ['another entity', 'default item header-height:none timeline-position:both'],
    ])('stays silent for %s', async (_case, line) => {
        const r = await parse(`config\n${line}\nroadmap r\n${body}`);
        expect(w0704(r)).toEqual([]);
    });

    it("stays silent when the roadmap's style overrides header-height", async () => {
        const r = await parse(
            `config\nstyle tall\n  header-height: lg\ndefault roadmap header-height:none timeline-position:both\nroadmap r style:tall\n${body}`,
        );
        expect(w0704(r)).toEqual([]);
    });

    it('stays silent for a style block the roadmap does not reference', async () => {
        const r = await parse(
            `config\nstyle dense\n  header-height: none\n  timeline-position: both\nroadmap r\n${body}`,
        );
        expect(w0704(r)).toEqual([]);
    });

    it('stays silent when the roadmap style is not declared in this file', async () => {
        const r = await parse(
            `config\ndefault roadmap header-height:none timeline-position:both\nroadmap r style:elsewhere\n${body}`,
        );
        expect(w0704(r)).toEqual([]);
    });

    it.each([
        ['is not declared in this file', 'roadmap r labels:elsewhere'],
        ['style is not declared in this file', 'roadmap r labels:flat\nlabel flat style:elsewhere'],
    ])('still warns when a roadmap label %s', async (_case, lines) => {
        const r = await parse(
            `config\ndefault roadmap header-height:none timeline-position:both\n${lines}\n${body}`,
        );
        expect(w0704(r)).toHaveLength(1);
    });

    it("does not read the roadmap line's own keys", async () => {
        // Raw style keys on the roadmap line are an error of their own.
        const r = await parse(
            `config\ndefault roadmap header-height:none\nroadmap r timeline-position:bottom\n${body}`,
        );
        expect(w0704(r)).toEqual([]);
    });

    it('translates the message into French', async () => {
        const r = await parse(
            `nowline v1 locale:fr\nconfig\ndefault roadmap header-height:none timeline-position:bottom\nroadmap r\n${body}`,
        );
        const [diag] = w0704(r);
        const { code, args } = diag.data as { code: 'NL.W0704'; args: [{ position: string }] };
        expect(tr('fr', code, ...args)).toBe(
            `«${NBSP}timeline-position:bottom${NBSP}» n'affiche aucune date${NBSP}: «${NBSP}header-height:none${NBSP}» retire tous les bandeaux de dates de la frise. Donnez à header-height la valeur xs, sm, md, lg ou xl pour les afficher.`,
        );
    });
});

// Rule 16b: a key the entity accepts but neither draws nor exports is kept as
// metadata and warns (NL.W0706) on the key; the file still validates. On an
// entity line that is `labels:` anywhere but an item: only item bars draw
// label chips. On a default line it is any key the default does not apply.
describe('NL.W0706: metadata-only properties', () => {
    const NBSP = ' ';

    type Outcome = Awaited<ReturnType<typeof parse>>;

    const w0706 = (r: Outcome) =>
        r.diagnostics.filter((d) => (d.data as { code?: string } | undefined)?.code === 'NL.W0706');

    // One line per entity; `@L` marks where the case puts `labels:x`.
    const file = (lines: Record<string, string>, defaults = ''): string => {
        const at = (key: string, text: string) => text.replace(' @L', lines[key] ?? '');
        return [
            'nowline v1',
            'config',
            defaults,
            at('roadmap', 'roadmap r "R" start:2026-01-05 @L'),
            at('person', 'person sam "Sam" @L'),
            at('team', 'team web "Web" @L'),
            at('anchor', 'anchor kickoff date:2026-01-05 @L'),
            at('label', 'label x "X" @L'),
            at('size', 'size s effort:1w @L'),
            at('status', 'status review "Review" @L'),
            at('wave', 'wave w1 "One" @L'),
            at('swimlane', 'swimlane lane @L'),
            at('item', '  item a duration:1w wave:w1 @L'),
            at('parallel', '  parallel p @L'),
            at('group', '    group g "G" @L'),
            '      item b duration:1w wave:w1',
            '    item c duration:1w wave:w1',
            at('milestone', 'milestone m "M" after:a @L'),
            at('footnote', 'footnote f "F" on:a @L'),
            '',
        ]
            .filter((line) => line !== '')
            .join('\n');
    };

    it('the base file is clean', async () => {
        const r = await parse(file({}));
        expect(errorMessages(r.diagnostics)).toEqual([]);
        expect(warningMessages(r.diagnostics)).toEqual([]);
    });

    it.each([
        ['roadmap', 'roadmap "r"'],
        ['person', 'person "sam"'],
        ['team', 'team "web"'],
        ['anchor', 'anchor "kickoff"'],
        ['label', 'label "x"'],
        ['size', 'size "s"'],
        ['status', 'status "review"'],
        ['wave', 'wave "w1"'],
        ['swimlane', 'swimlane "lane"'],
        ['parallel', 'parallel "p"'],
        ['group', 'group "g"'],
        ['milestone', 'milestone "m"'],
        ['footnote', 'footnote "f"'],
    ])('warns on labels: on a %s', async (entity, described) => {
        const r = await parse(file({ [entity]: ' labels:x' }));
        expect(errorMessages(r.diagnostics)).toEqual([]);
        expect(warningMessages(r.diagnostics)).toEqual([
            `"labels" on ${described} is not drawn or exported: only items show label chips. It is kept as metadata.`,
        ]);
        const [diag] = w0706(r);
        expect(diag.data).toEqual({
            code: 'NL.W0706',
            args: [{ key: 'labels', entity: described, isDefault: false }],
        });
    });

    it('marks the labels key, once per labels property', async () => {
        const r = await parse(file({ group: ' labels:[x, y]' }));
        const diags = w0706(r);
        expect(diags).toHaveLength(1);
        const line = file({ group: ' labels:[x, y]' }).split('\n')[diags[0].range.start.line];
        expect(line.slice(diags[0].range.start.character, diags[0].range.end.character)).toBe(
            'labels:',
        );
    });

    it('does not warn on an item', async () => {
        const r = await parse(file({ item: ' labels:[x, y]' }));
        expect(errorMessages(r.diagnostics)).toEqual([]);
        expect(warningMessages(r.diagnostics)).toEqual([]);
    });

    it.each([
        'label',
        'swimlane',
        'roadmap',
        'milestone',
        'footnote',
        'anchor',
        'parallel',
        'group',
    ])('warns on default %s labels:', async (entity) => {
        const r = await parse(file({}, `default ${entity} labels:x`));
        expect(errorMessages(r.diagnostics)).toEqual([]);
        expect(warningMessages(r.diagnostics)).toEqual([
            `"labels" on "default ${entity}" is not drawn or exported: only items show label chips. It is kept as metadata.`,
        ]);
        expect(w0706(r)[0].data).toEqual({
            code: 'NL.W0706',
            args: [{ key: 'labels', entity, isDefault: true }],
        });
    });

    it('does not warn on default item labels:', async () => {
        const r = await parse(file({}, 'default item labels:[x]'));
        expect(errorMessages(r.diagnostics)).toEqual([]);
        expect(warningMessages(r.diagnostics)).toEqual([]);
    });

    // specs/dsl.md § Defaults: the keys a default applies validate clean.
    // `review` is declared after the config section, as the roadmap line's
    // status may be.
    it.each([
        ['item', 'status:at-risk labels:[x] capacity:2'],
        ['swimlane', 'owner:web status:review utilization-warn-at:80%'],
        ['parallel', 'owner:web status:blocked'],
        ['group', 'owner:sam status:done'],
        ['milestone', 'owner:sam status:at-risk'],
        ['anchor', 'owner:web status:planned'],
        ['footnote', 'owner:sam'],
    ])('accepts the keys default %s applies', async (entity, keys) => {
        const r = await parse(file({}, `default ${entity} ${keys}`));
        expect(errorMessages(r.diagnostics)).toEqual([]);
        expect(warningMessages(r.diagnostics)).toEqual([]);
    });

    it('checks status: on a default line against rule 15', async () => {
        const r = await parse(file({}, 'default item status:bogus'));
        expect(errorMessages(r.diagnostics)).toEqual([
            'Status "bogus" is not a built-in and has no declaration. Add "status bogus" to the roadmap section.',
        ]);
    });

    it.each([
        ['swimlane', 'link', 'link:https://example.com', 'each swimlane'],
        ['parallel', 'link', 'link:https://example.com', 'each parallel'],
        ['group', 'link', 'link:https://example.com', 'each group'],
        ['roadmap', 'link', 'link:https://example.com', 'the roadmap line'],
        ['roadmap', 'author', 'author:"A"', 'the roadmap line'],
        ['roadmap', 'start', 'start:2026-02-02', 'the roadmap line'],
        ['roadmap', 'owner', 'owner:sam', 'the roadmap line'],
        ['roadmap', 'status', 'status:at-risk', 'the roadmap line'],
    ])('keeps default %s %s as metadata', async (entity, key, prop, where) => {
        const r = await parse(file({}, `default ${entity} ${prop}`));
        expect(errorMessages(r.diagnostics)).toEqual([]);
        expect(warningMessages(r.diagnostics)).toEqual([
            `"${key}" on "default ${entity}" is not applied: set it on ${where}. It is kept as metadata.`,
        ]);
        expect(w0706(r)[0].data).toEqual({
            code: 'NL.W0706',
            args: [{ key, entity, isDefault: true }],
        });
    });

    it.each([
        ['swimlane', 'after'],
        ['swimlane', 'before'],
        ['parallel', 'after'],
        ['parallel', 'before'],
        ['group', 'after'],
        ['group', 'before'],
    ])('bans default %s %s:', async (entity, key) => {
        const r = await parse(file({}, `default ${entity} ${key}:a`));
        expect(errorMessages(r.diagnostics)).toEqual([]);
        expect(warningMessages(r.diagnostics)).toEqual([
            `"${key}" cannot be set on "default ${entity}". Identity-defining, sizing, sequencing, reference, and prose properties must be explicit on each entity.`,
        ]);
    });

    it("leaves a shared config's default status: to the files that include it", async () => {
        // No roadmap section: `review` is declared by each including roadmap.
        const r = await parse('nowline v1\nconfig\ndefault item status:review\n');
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('suggests a style key only for a one-letter slip', async () => {
        const typo = await parse(file({}, 'default item shadw:subtle'));
        expect(warningMessages(typo.diagnostics)).toEqual([
            'Unknown property "shadw" on "default item". The renderer ignores it. Did you mean "shadow"?',
        ]);
        const far = await parse(file({}, 'default milestone foo:1'));
        expect(warningMessages(far.diagnostics)).toEqual([
            'Unknown property "foo" on "default milestone". The renderer ignores it.',
        ]);
    });

    it('warns NL.W0700 on a key the entity does not know', async () => {
        const r = await parse(file({}, 'default milestone ownr:sam'));
        expect(errorMessages(r.diagnostics)).toEqual([]);
        expect(warningMessages(r.diagnostics)).toEqual([
            'Unknown property "ownr" on "default milestone". The renderer ignores it. Did you mean "owner"?',
        ]);
    });

    it('reports utilization-* on default item once, as the error', async () => {
        const r = await parse(file({}, 'default item utilization-warn-at:80%'));
        expect(errorMessages(r.diagnostics)).toEqual([
            '"utilization-warn-at:" is only valid on "swimlane" or "default swimlane".',
        ]);
        expect(warningMessages(r.diagnostics)).toEqual([]);
    });

    it('formats a key a default does not apply in French', () => {
        expect(tr('fr', 'NL.W0706', { key: 'link', entity: 'group', isDefault: true })).toBe(
            `«${NBSP}link${NBSP}» sur «${NBSP}default group${NBSP}» n'est pas appliqué${NBSP}: indiquez-le sur chaque group. La valeur est conservée comme métadonnée.`,
        );
        expect(
            tr('fr', 'NL.W0706', { key: 'author', entity: 'roadmap', isDefault: true }),
        ).toContain('indiquez-le sur la ligne roadmap.');
    });

    it('formats in French', async () => {
        const r = await parse(file({ group: ' labels:x' }));
        const { code, args } = w0706(r)[0].data as {
            code: 'NL.W0706';
            args: [{ key: string; entity: string; isDefault: boolean }];
        };
        expect(tr('fr', code, ...args)).toBe(
            `«${NBSP}labels${NBSP}» sur group "g" n'est ni dessiné ni exporté${NBSP}: seuls les éléments affichent des chips d'étiquette. La valeur est conservée comme métadonnée.`,
        );
        expect(tr('fr', code, { key: 'labels', entity: 'swimlane', isDefault: true })).toContain(
            `sur «${NBSP}default swimlane${NBSP}»`,
        );
        // Another key drops the label-chip clause.
        expect(tr('en', code, { key: 'owner', entity: 'group "g"', isDefault: false })).toBe(
            '"owner" on group "g" is not drawn or exported. It is kept as metadata.',
        );
    });
});

// NL.E0405 checks every date key for a real calendar day, not only the keys of
// calendar declarations (specs/core-ast-utilities.md §7, decision 5): `Date`
// would roll 2026-02-30 over to 2026-03-02, and layout reads it as no date.
describe('NL.E0405: an impossible day on any date key', () => {
    const NBSP = ' ';
    const BODY = 'swimlane s\n  item x duration:1w\n';

    type Coded = { code: 'NL.E0405'; args: [{ key: string; value: string }] };

    async function coded(source: string): Promise<{ code?: string; message: string }[]> {
        const r = await parse(source);
        return r.diagnostics.map((d) => ({
            code: (d.data as Coded | undefined)?.code,
            message: d.message,
        }));
    }

    async function e0405(source: string): Promise<Coded> {
        const r = await parse(source);
        const found = r.diagnostics.filter(
            (d) => (d.data as Coded | undefined)?.code === 'NL.E0405',
        );
        expect(found).toHaveLength(1);
        return found[0].data as Coded;
    }

    it('rejects a milestone date:2026-02-30, in English and French', async (): Promise<void> => {
        const source = `roadmap r start:2026-01-05\nmilestone m date:2026-02-30\n${BODY}`;
        expect(await coded(source)).toEqual([
            {
                code: 'NL.E0405',
                message: 'Invalid date "2026-02-30". Use ISO 8601 format: YYYY-MM-DD.',
            },
        ]);
        const { code, args } = await e0405(source);
        expect(tr('fr', code, ...args)).toBe(
            `date invalide «${NBSP}2026-02-30${NBSP}». Utilisez le format ISO 8601${NBSP}: AAAA-MM-JJ.`,
        );
    });

    it('rejects a roadmap start:2026-02-30, in English and French', async (): Promise<void> => {
        const source = `roadmap r start:2026-02-30\n${BODY}`;
        expect(await coded(source)).toEqual([
            {
                code: 'NL.E0405',
                message: 'Invalid start "2026-02-30". Use ISO 8601 format: YYYY-MM-DD.',
            },
        ]);
        const { code, args } = await e0405(source);
        expect(tr('fr', code, ...args)).toBe(
            `start invalide «${NBSP}2026-02-30${NBSP}». Utilisez le format ISO 8601${NBSP}: AAAA-MM-JJ.`,
        );
    });

    it('rejects an anchor date:2025-12-40', async (): Promise<void> => {
        const source = `roadmap r start:2025-12-01\nanchor a date:2025-12-40\n${BODY}`;
        expect((await coded(source)).map((d) => d.code)).toEqual(['NL.E0405']);
    });

    it('does not compare an impossible milestone date with start:', async (): Promise<void> => {
        // Rolled over, 2026-02-30 would be 2026-03-02, before start: and so NL.E0504 too.
        const source = `roadmap r start:2026-03-05\nmilestone m date:2026-02-30\n${BODY}`;
        expect((await coded(source)).map((d) => d.code)).toEqual(['NL.E0405']);
    });

    it('accepts a leap day in a leap year', async (): Promise<void> => {
        const source = `roadmap r start:2024-01-01\nmilestone m date:2024-02-29\n${BODY}`;
        expect(await coded(source)).toEqual([]);
    });
});

// r1.f5: `link:` is a URL (specs/dsl.md "Links"), and the renderer writes it
// into a live `<a href>`, so anything but an absolute http(s) URL or a
// mailto: URL is an error.
describe('NL.E0414: link must be an http(s) or mailto: URL', () => {
    const NBSP = '\u00A0';
    const HEAD = 'roadmap r\n';
    type Coded = { code: 'NL.E0414'; args: [{ value: string }] };

    async function codes(source: string): Promise<(string | undefined)[]> {
        const r = await parse(source);
        return r.diagnostics.map((d) => (d.data as Coded | undefined)?.code);
    }

    it('rejects a javascript: link on an item, in English and French', async (): Promise<void> => {
        const r = await parse(
            `${HEAD}swimlane s\n  item x duration:1w link:"javascript:alert(document.domain)"\n`,
        );
        const found = r.diagnostics.filter(
            (d) => (d.data as Coded | undefined)?.code === 'NL.E0414',
        );
        expect(found.map((d) => d.message)).toEqual([
            'Invalid link "javascript:alert(document.domain)". Use an absolute http:// or https:// URL, or a quoted "mailto:" URL.',
        ]);
        expect(found[0].severity).toBe(1);
        const { code, args } = found[0].data as Coded;
        expect(tr('fr', code, ...args)).toBe(
            `Lien invalide «${NBSP}javascript:alert(document.domain)${NBSP}». Utilisez une URL absolue en http:// ou https://, ou une URL «${NBSP}mailto:${NBSP}» entre guillemets.`,
        );
    });

    it.each([
        ['a data: URL', 'link:"data:text/html,<b>x</b>"'],
        ['a relative path', 'link:"./docs/spec.md"'],
        ['a bare identifier', 'link:spec'],
        ['a scheme-relative URL', 'link:"//evil.example"'],
    ])('rejects %s', async (_name, prop): Promise<void> => {
        expect(await codes(`${HEAD}swimlane s\n  item x duration:1w ${prop}\n`)).toEqual([
            'NL.E0414',
        ]);
    });

    it('checks link: on every entity, not only items', async (): Promise<void> => {
        const source =
            `roadmap r start:2026-01-05\n` +
            `label l "L" link:"javascript:a()"\n` +
            `person p "P" link:"javascript:b()"\n` +
            `milestone m date:2026-01-05 link:"javascript:c()"\n` +
            `swimlane s link:"javascript:d()"\n  item x duration:1w\n`;
        expect(await codes(source)).toEqual(['NL.E0414', 'NL.E0414', 'NL.E0414', 'NL.E0414']);
    });

    it.each([
        ['a bare https URL', 'link:https://github.com/acme/auth/issues/123'],
        ['a bare http URL', 'link:http://intranet.example/spec'],
        ['a quoted https URL', 'link:"https://linear.app/acme/issue/ENG-1"'],
        ['a quoted mailto: URL', 'link:"mailto:ops@acme.example"'],
    ])('accepts %s', async (_name, prop): Promise<void> => {
        expect(await codes(`${HEAD}swimlane s\n  item x duration:1w ${prop}\n`)).toEqual([]);
    });
});

// `owner:` and `status:` are exported (XLSX, MS Project) on the roadmap line,
// a team, a wave, an anchor, a milestone and a footnote (owner only), so they
// are known keys there: no NL.W0700, no NL.W0706.
describe('owner: and status: on entities that export them', () => {
    const base = (lines: Record<string, string>): string =>
        [
            'nowline v1',
            `roadmap r "R" start:2026-01-05${lines.roadmap ?? ''}`,
            'person sam "Sam"',
            `team web "Web"${lines.team ?? ''}`,
            `anchor kickoff date:2026-01-12${lines.anchor ?? ''}`,
            'status review "Review"',
            `wave w1 "One"${lines.wave ?? ''}`,
            'swimlane lane',
            '  item a duration:1w wave:w1',
            `milestone m "M" date:2026-02-02${lines.milestone ?? ''}`,
            `footnote f "F" on:a${lines.footnote ?? ''}`,
        ].join('\n');

    it.each([
        ['roadmap', ' owner:sam status:at-risk'],
        ['roadmap', ' status:review'],
        ['team', ' owner:sam'],
        ['wave', ' owner:web status:in-progress'],
        ['anchor', ' owner:sam status:done'],
        ['milestone', ' owner:web status:review'],
        ['footnote', ' owner:sam'],
    ])('accepts them on a %s (%s)', async (entity, props) => {
        const r = await parse(base({ [entity]: props }));
        expect(errorMessages(r.diagnostics)).toEqual([]);
        expect(warningMessages(r.diagnostics)).toEqual([]);
    });

    it.each([
        ['team', ' status:done', 'status', 'team "web"'],
        ['footnote', ' status:done', 'status', 'footnote "f"'],
    ])('still warns NL.W0700 on a %s%s', async (entity, props, key, described) => {
        const r = await parse(base({ [entity]: props }));
        expect(warningMessages(r.diagnostics)).toEqual([
            `Unknown property "${key}" on ${described}. The renderer ignores it.`,
        ]);
    });

    it('lets the roadmap name a status declared below it', async () => {
        const r = await parse(base({ roadmap: ' status:review' }));
        expect(errorMessages(r.diagnostics)).toEqual([]);
    });

    it('rejects an undeclared custom status on the roadmap line', async () => {
        const r = await parse(base({ roadmap: ' status:paused' }));
        expect(errorMessages(r.diagnostics)).toEqual([
            'Status "paused" is not a built-in and has no declaration. Add "status paused" to the roadmap section.',
        ]);
    });

    it('checks the list form status:[x] on the roadmap line and on an item', async () => {
        const r = await parse(
            base({ roadmap: ' status:[paused]' }).replace(
                '  item a duration:1w wave:w1',
                '  item a duration:1w wave:w1 status:[stalled]',
            ),
        );
        expect(errorMessages(r.diagnostics)).toEqual([
            'Status "paused" is not a built-in and has no declaration. Add "status paused" to the roadmap section.',
            'Status "stalled" is not a built-in and has no declaration. Add "status stalled" earlier in the roadmap section.',
        ]);
    });

    it('keeps rule 15 for an anchor naming a later status', async () => {
        const r = await parse(
            base({ anchor: ' status:later' }).replace(
                'status review "Review"',
                'status review "Review"\nstatus later',
            ),
        );
        expect(errorMessages(r.diagnostics)).toEqual([
            'Status "later" is referenced before its declaration. Move "status later" above this entity.',
        ]);
    });
});

// `link:` on the roadmap line, a swimlane and a footnote, and `owner:` on the
// roadmap line, a group and a parallel, are drawn (specs/rendering.md), so
// none of them warns: no NL.W0700, no NL.W0706.
describe('drawn link: and owner: beyond items', () => {
    it('accepts them without a warning', async () => {
        const r = await parse(
            [
                'nowline v1',
                'roadmap r "R" start:2026-01-05 owner:sam link:https://example.com/r',
                'person sam "Sam"',
                'team web "Web"',
                'swimlane lane owner:web link:https://github.com/acme/lane',
                '  group g "G" owner:sam',
                '    item a duration:1w',
                '  parallel p "P" owner:web',
                '    item b duration:1w',
                '    item c duration:1w',
                'footnote f "F" on:a link:https://example.com/f',
            ].join('\n'),
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
        expect(warningMessages(r.diagnostics)).toEqual([]);
    });
});
