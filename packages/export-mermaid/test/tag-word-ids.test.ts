import { describe, expect, it } from 'vitest';
import { exportMermaid } from '../src/index.js';
import { buildExportInputs } from './helpers.js';

const HEAD = `nowline v1

roadmap r "R" start:2026-01-05

`;

async function lines(body: string): Promise<string[]> {
    const md = exportMermaid(await buildExportInputs(HEAD + body));
    return md.split('\n').filter((l) => /^ {4}\S.* :/.test(l));
}

describe('exportMermaid: ids that are gantt tag words', () => {
    it('aliases `item done` and keeps the after chain', async () => {
        const out = await lines(`swimlane s "S"
  item done "First" duration:1w
  item next "Next" duration:1w after:done
`);
        expect(out.some((l) => /^ {4}First :done-2, /.test(l))).toBe(true);
        expect(out.some((l) => /^ {4}Next :next, after done-2, /.test(l))).toBe(true);
    });

    it('aliases a milestone named `done` and `after:` reaching it', async () => {
        const out = await lines(`swimlane s "S"
  item a "A" duration:1w
  item b "B" duration:1w after:done
milestone done "M" date:2026-02-02
`);
        expect(out.some((l) => /^ {4}M :milestone, done-2, /.test(l))).toBe(true);
        expect(out.some((l) => /^ {4}B :b, after done-2 a, /.test(l))).toBe(true);
    });

    it('keeps `item active` then `item crit after:active` chained', async () => {
        const out = await lines(`swimlane s "S"
  item active "A" duration:1w
  item crit "C" duration:1w after:active
`);
        expect(out.some((l) => /^ {4}A :active-2, /.test(l))).toBe(true);
        expect(out.some((l) => /^ {4}C :crit-2, after active-2, /.test(l))).toBe(true);
    });

    it('aliases a wave named `done` in its end milestone and the barrier', async () => {
        const out = await lines(`wave done "Done"
wave ship "Ship"

swimlane s "S"
  item a "A" duration:1w wave:done
  item b "B" duration:1w wave:ship
  item c "C" duration:1w after:done
`);
        expect(out.some((l) => /^ {4}Done \(wave end\) :milestone, done-2, /.test(l))).toBe(true);
        expect(out.some((l) => /^ {4}B :b, after .*\bdone-2\b/.test(l))).toBe(true);
        expect(out.some((l) => /^ {4}C :c, after .*\bdone-2\b/.test(l))).toBe(true);
        expect(out.some((l) => /[:,] done[,\s]/.test(l))).toBe(false);
    });

    it('matches tag words case-sensitively: `Done` is not a tag', async () => {
        const out = await lines(`swimlane s "S"
  item Done "A" duration:1w
`);
        expect(out.some((l) => /^ {4}A :Done, /.test(l))).toBe(true);
    });

    it('skips an explicit id when picking the alias', async () => {
        const out = await lines(`swimlane s "S"
  item done "A" duration:1w
  item done-2 "B" duration:1w
`);
        expect(out.some((l) => /^ {4}A :done-3, /.test(l))).toBe(true);
        expect(out.some((l) => /^ {4}B :done-2, /.test(l))).toBe(true);
    });

    it('slugs a title-only "Milestone" away from the tag word', async () => {
        const out = await lines(`swimlane s "S"
  item "Milestone" duration:1w
`);
        expect(out.some((l) => /^ {4}Milestone :milestone-2, /.test(l))).toBe(true);
    });
});

describe('exportMermaid: task names vs the gantt lexer', () => {
    it('entity-escapes a leading statement keyword, date or comment', async () => {
        const out = (
            await lines(`swimlane s "S"
  item a "Section 508 audit" duration:1w
  item b "Title IX training" duration:1w
  item c "5% canary" duration:1w
  item d "Call center migration" duration:1w
  item e "2026-01-05 kickoff" duration:1w
  item f "%% note" duration:1w
  item g "Callback plan" duration:1w
  item h "Sectional work" duration:1w
  item i "Fix #123 regression" duration:1w
  item j "#1 priority" duration:1w
  item k "Plan: ship, then watch" duration:1w
  item l "Config %%{init} note" duration:1w
`)
        ).join('\n');
        expect(out).toContain('#83;ection 508 audit :a,');
        expect(out).toContain('#84;itle IX training :b,');
        expect(out).toContain('#67;all center migration :d,');
        expect(out).toContain('#50;026-01-05 kickoff :e,');
        expect(out).toContain('#53;% canary :c,');
        expect(out).toContain('Callback plan :g,');
        expect(out).toContain('Sectional work :h,');
        expect(out).toContain('Fix #35;123 regression :i,');
        expect(out).toContain('#35;1 priority :j,');
        expect(out).toContain('Plan#58; ship#44; then watch :k,');
        expect(out).toContain('Config #37;#37;{init} note :l,');
        expect(out).not.toMatch(/#(?!\d+;)/);
        expect(out).not.toMatch(/^ {4}(Section|Title|Call) /m);
    });
});
