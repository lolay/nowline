import { describe, expect, it } from 'vitest';
import { errorMessages, parse, warningMessages } from '../helpers.js';

// `hide:` (specs/dsl.md style table and rule 20): a list of properties whose
// text an item, swimlane, group or parallel leaves out, set in a style block,
// on that entity's `default` line, or on its own line.

const roadmap = (item = 'item x duration:1w') => `roadmap r\nswimlane s\n  ${item}\n`;

describe('hide:', () => {
    it('accepts every hideable part in a style block, a default line and an item line', async () => {
        const r = await parse(
            `config\ndefault item hide:remaining\nstyle quiet\n  hide: [owner, duration, size, capacity, status]\n${roadmap(
                'item x duration:1w style:quiet hide:[remaining, owner, status]',
            )}`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
        expect(warningMessages(r.diagnostics)).toEqual([]);
    });

    it('accepts hide:none on its own', async () => {
        const r = await parse(
            `config\ndefault item hide:remaining\n${roadmap('item x duration:1w hide:none')}`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([]);
        expect(warningMessages(r.diagnostics)).toEqual([]);
    });

    it('rejects a name that is not a hideable part, keywords included', async () => {
        const r = await parse(
            `config\nstyle quiet\n  hide: [remaining, bogus]\n${roadmap('item x duration:1w hide:link')}`,
        );
        expect(errorMessages(r.diagnostics)).toEqual([
            'Invalid value "bogus" for "hide". Allowed: none, remaining, duration, size, owner, capacity, status.',
            'Invalid value "link" for "hide". Allowed: none, remaining, duration, size, owner, capacity, status.',
        ]);
    });

    it('rejects none inside a list', async () => {
        const r = await parse(`config\ndefault item hide:[remaining, none]\n${roadmap()}`);
        expect(errorMessages(r.diagnostics)).toEqual([
            '"none" unsets hide: and can\'t share a list. Write hide:none on its own.',
        ]);
    });

    it('warns on an empty list in a style block', async () => {
        const r = await parse(`config\nstyle quiet\n  hide: []\n${roadmap()}`);
        expect(warningMessages(r.diagnostics)).toEqual([
            'Property "hide" has an empty list, which sets nothing. It is ignored.',
        ]);
    });

    it('is not a raw-style warning on an item line', async () => {
        const r = await parse(roadmap('item x duration:1w hide:owner'));
        expect(warningMessages(r.diagnostics)).toEqual([]);
    });

    it('is not a raw-style warning on a swimlane, group or parallel line', async () => {
        const r = await parse(
            `roadmap r\nswimlane s owner:sam capacity:2 hide:[owner, capacity]\n  group g owner:kim hide:owner\n    item x duration:1w\n  parallel p owner:lee hide:owner\n    item y duration:1w\n    item z duration:1w\n`,
        );
        expect(warningMessages(r.diagnostics)).toEqual([]);
    });

    it('accepts the parts each container draws on its default line', async () => {
        const r = await parse(
            `config\ndefault swimlane hide:[owner, capacity]\ndefault group hide:owner\ndefault parallel hide:owner\n${roadmap()}`,
        );
        expect(warningMessages(r.diagnostics)).toEqual([]);
    });

    it('warns on a part the entity does not draw, on its line or its default', async () => {
        const r = await parse(
            `config\ndefault group hide:[owner, duration]\nroadmap r\nswimlane s hide:size\n  parallel p hide:remaining\n    item y duration:1w\n    item z duration:1w\n`,
        );
        expect(warningMessages(r.diagnostics)).toEqual([
            '"duration" in "hide:" on "default group" is ignored: groups draw no duration. They can hide owner.',
            '"size" in "hide:" on swimlane "s" is ignored: swimlanes draw no size. They can hide owner and capacity.',
            '"remaining" in "hide:" on parallel "p" is ignored: parallels draw no remaining. They can hide owner.',
        ]);
    });

    it('warns on hide:status on a container, which draws no status dot', async () => {
        const r = await parse(
            `config\nroadmap r\nswimlane s hide:status\n  group g hide:status\n    item y duration:1w\n`,
        );
        expect(warningMessages(r.diagnostics)).toEqual([
            '"status" in "hide:" on swimlane "s" is ignored: swimlanes draw no status. They can hide owner and capacity.',
            '"status" in "hide:" on group "g" is ignored: groups draw no status. They can hide owner.',
        ]);
    });

    it('does not check parts in a style block, which entities share', async () => {
        const r = await parse(
            `config\nstyle quiet\n  hide: [owner, duration]\nroadmap r\nswimlane s style:quiet\n  item x duration:1w style:quiet\n`,
        );
        expect(warningMessages(r.diagnostics)).toEqual([]);
    });

    it('is a raw-style warning on an entity with no hidable parts (rule 20)', async () => {
        const r = await parse(
            `roadmap r\nswimlane s\n  item x duration:1w\nmilestone m date:2026-02-02 hide:owner\n`,
        );
        expect(warningMessages(r.diagnostics)).toEqual([
            'Raw style property "hide" is not allowed on milestone "m". Declare a named style in config and reference it via "style:id".',
        ]);
    });

    it('warns once on a default line for an entity with no hidable parts', async () => {
        const r = await parse(
            `config\ndefault milestone hide:owner\ndefault label hide:owner\n${roadmap()}`,
        );
        expect(warningMessages(r.diagnostics)).toEqual([
            '"hide" on "default milestone" is ignored: milestones do not draw it.',
            '"hide" on "default label" is ignored: labels do not draw it.',
        ]);
    });

    it('takes a list only on hide: in a style block', async () => {
        const r = await parse(`config\nstyle loud\n  border: [solid, dashed]\n${roadmap()}`);
        expect(errorMessages(r.diagnostics)).toEqual([
            'Invalid value "[solid, dashed]" for "border". Allowed: solid, dashed, dotted.',
        ]);
    });
});
