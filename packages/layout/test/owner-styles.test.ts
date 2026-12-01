// A person's or team's `style:` where `owner:` draws it beyond an item's
// meta line and a lane tab (specs/dsl.md "Styles on vocabulary and
// markers"): group and parallel headers, the roadmap header and footnote
// entries. Layout carries the owner's authored style, measures the name as
// wide as it draws (bold, mono, no glyph slot), and an unstyled owner lays
// out exactly as before.

import type { NowlineFile, PersonDeclaration, TeamDeclaration } from '@nowline/core';
import { describe, expect, it } from 'vitest';
import { containerHeaderLabelRightX } from '../src/container-header-geometry.js';
import { headerOwnerIndent } from '../src/header-card-geometry.js';
import { layoutRoadmap } from '../src/layout.js';
import { resolveOwnerDisplay } from '../src/owner-display.js';
import type {
    PositionedFootnoteEntry,
    PositionedGroup,
    PositionedParallel,
    PositionedRoadmap,
    PositionedSwimlane,
} from '../src/types.js';
import { parseAndResolve } from './helpers.js';

function errorsOf(file: NowlineFile): string[] {
    return (file.$document?.diagnostics ?? [])
        .filter((d) => d.severity === 1)
        .map((d) => d.message);
}

async function lay(source: string): Promise<PositionedRoadmap> {
    const { file, resolved } = await parseAndResolve(source);
    expect(errorsOf(file)).toEqual([]);
    return layoutRoadmap(file, resolved, {});
}

const STYLES = `config

style bold-ink
  text: purple
  weight: bold

style mono-ink
  text: green
  font: mono
  icon: time

style bare
  icon: none

style hidden
  text: none

`;

/** A roadmap whose `declarations` and `body` the test picks; styles are always declared. */
function roadmap(declarations: string, body: string, roadmapProps = ''): string {
    return `nowline v1
${STYLES}
roadmap r "Owners" start:2026-01-05 length:12w ${roadmapProps}

${declarations}

swimlane s
${body}
`;
}

const GROUP = '  group g "Group" owner:sam\n    item a duration:2w\n';
const PARALLEL = '  parallel p "Par" owner:sam\n    item a duration:2w\n    item b duration:2w\n';

function container(model: PositionedRoadmap): PositionedGroup | PositionedParallel {
    const lane = model.swimlanes[0] as PositionedSwimlane;
    const found = lane.children.find((c) => c.kind === 'group' || c.kind === 'parallel');
    if (found?.kind !== 'group' && found?.kind !== 'parallel') throw new Error('no container');
    return found;
}

describe('owner style on group and parallel headers', () => {
    it.each([
        ['group', GROUP],
        ['parallel', PARALLEL],
    ])('carries the owner style and icon on a %s', async (_kind, body) => {
        const c = container(await lay(roadmap('person sam "Sam Chen" style:mono-ink', body)));
        expect(c.owner).toBe('Sam Chen');
        expect(c.ownerStyle).toEqual({ text: '#43a047', font: 'mono', icon: 'time' });
        expect(c.ownerIcon).toEqual({ kind: 'svg', name: 'time' });
    });

    it.each([
        ['group', GROUP],
        ['parallel', PARALLEL],
    ])('leaves an unstyled owner of a %s as it was', async (_kind, body) => {
        const c = container(await lay(roadmap('person sam "Sam Chen"', body)));
        expect(c.owner).toBe('Sam Chen');
        expect('ownerStyle' in c).toBe(false);
        expect('ownerIcon' in c).toBe(false);
    });

    it('styles a team the same way', async () => {
        const c = container(
            await lay(
                roadmap('team core "Core Team" style:mono-ink', GROUP.replace('sam', 'core')),
            ),
        );
        expect(c.owner).toBe('Core Team');
        expect(c.ownerKind).toBe('team');
        expect(c.ownerStyle?.font).toBe('mono');
    });

    it('lets a team win over a person with the same id, as for an item', () => {
        const team = { title: 'Sam Team' } as TeamDeclaration;
        const person = { title: 'Sam Chen' } as PersonDeclaration;
        const owner = resolveOwnerDisplay('sam', {
            teams: new Map([['sam', team]]),
            persons: new Map([['sam', person]]),
            vocabularyStyles: {
                teams: new Map([['sam', { font: 'mono' }]]),
                persons: new Map([['sam', { weight: 'bold' }]]),
            },
            symbols: new Map(),
        });
        expect(owner).toEqual({
            text: 'Sam Team',
            kind: 'team',
            style: { font: 'mono' },
        });
    });

    it('hides an owner whose style sets text:none', async () => {
        const c = container(await lay(roadmap('person sam "Sam Chen" style:hidden', GROUP)));
        expect(c.owner).toBeUndefined();
        expect(c.ownerKind).toBeUndefined();
        expect(c.title).toBe('Group');
    });

    it('applies a styled owner from default group owner:', async () => {
        const c = container(
            await lay(
                roadmap(
                    'person sam "Sam Chen" style:bold-ink',
                    '  group g "Group"\n    item a duration:2w\n',
                ).replace('config\n', 'config\n\ndefault group owner:sam\n'),
            ),
        );
        expect(c.ownerStyle?.weight).toBe('bold');
    });
});

describe('owner width in a container header', () => {
    const label = (style?: Parameters<typeof containerHeaderLabelRightX>[5]): number =>
        containerHeaderLabelRightX(0, false, 'Title', 'Sam Chen', 'sans', style) ?? 0;

    it('leaves an unstyled owner at its old estimate', () => {
        expect(label(undefined)).toBe(label({}));
    });

    it('reserves more for a bold name, and for a mono one', () => {
        expect(label({ weight: 'bold' })).toBeGreaterThanOrEqual(label());
        const long = (style?: Parameters<typeof containerHeaderLabelRightX>[5]): number =>
            containerHeaderLabelRightX(0, false, 'T', 'iiiiiiiiiiiiiiii', 'sans', style) ?? 0;
        expect(long({ font: 'mono' })).toBeGreaterThan(long());
    });

    it('drops the glyph slot under icon:none', () => {
        expect(label({ icon: 'none' })).toBeLessThan(label());
    });
});

describe('owner style on the roadmap header', () => {
    const header = (owner: string, style: string, extra = ''): Promise<PositionedRoadmap> =>
        lay(
            roadmap(
                `person sam "${owner}" ${style}`,
                '  item a duration:2w\n',
                `author:"Office" owner:sam ${extra}`,
            ),
        );

    it('carries the owner style and icon', async () => {
        const { header: h } = await header('Sam Chen', 'style:mono-ink');
        expect(h.ownerLines).toEqual(['Sam Chen']);
        expect(h.ownerStyle?.font).toBe('mono');
        expect(h.ownerIcon).toEqual({ kind: 'svg', name: 'time' });
    });

    it('hides the owner under text:none', async () => {
        const { header: h } = await header('Sam Chen', 'style:hidden');
        expect(h.ownerLines).toEqual([]);
        expect(h.ownerKind).toBeUndefined();
    });

    it('leaves an unstyled owner with no style keys', async () => {
        const { header: h } = await header('Sam Chen', '');
        expect(h.ownerLines).toEqual(['Sam Chen']);
        expect('ownerStyle' in h).toBe(false);
        expect('ownerIcon' in h).toBe(false);
    });

    it('widens the card for a bold name and indents lines by the glyph slot only when it draws', async () => {
        const name = 'Chen Sam Chen Sam Chen Sam';
        const plain = await header(name, '');
        const bold = await header(name, 'style:bold-ink');
        expect(bold.header.cardBox.width).toBeGreaterThanOrEqual(plain.header.cardBox.width);
        expect(headerOwnerIndent()).toBe(14);
        expect(headerOwnerIndent({ icon: 'none' })).toBe(0);
        expect(headerOwnerIndent({ icon: 'time' })).toBe(14);
    });

    it('wraps a long owner name under its first line', async () => {
        const long = 'Alexandria Montgomery-Featherstonehaugh Wellington Worthington III';
        const { header: h } = await header(long, 'style:bold-ink');
        expect(h.ownerLines.length).toBeGreaterThan(1);
        expect(h.ownerLines.join(' ')).toBe(long);
    });
});

describe('owner on a footnote entry', () => {
    const entry = async (
        decls: string,
        footnote: string,
        entryId = 0,
    ): Promise<PositionedFootnoteEntry> => {
        const model = await lay(roadmap(decls, `  item a duration:2w\n${footnote}`));
        return model.footnotes.entries[entryId];
    };
    const NOTE = '\nfootnote "Vendor" on:a owner:sam\n  description "Waiting on the vendor."\n';

    it('draws the owner after the title, on its row, and moves the description past it', async () => {
        const plain = await entry(
            'person sam "Sam Chen"',
            '\nfootnote "Vendor" on:a\n  description "Waiting."\n',
        );
        const withOwner = await entry('person sam "Sam Chen"', NOTE);
        const owner = withOwner.owner;
        expect(owner?.kind).toBe('person');
        expect(owner?.lines).toHaveLength(1);
        expect(owner?.lines[0].y).toBe(withOwner.titleLines[0].y);
        // Glyph first, then the name, after the title and before the description.
        expect(owner?.glyph?.x).toBeGreaterThan(withOwner.titleLines[0].x);
        expect(owner?.lines[0].x).toBeGreaterThan(owner?.glyph?.x ?? 0);
        const desc = withOwner.descriptionLines?.[0];
        expect(desc?.y).toBe(withOwner.titleLines[0].y);
        expect(desc?.x).toBeGreaterThan(owner?.lines[0].x ?? 0);
        // An entry without an owner has none, and keeps its column.
        expect('owner' in plain).toBe(false);
        expect(plain.descriptionLines?.[0].x).toBeLessThanOrEqual(desc?.x ?? 0);
    });

    it('follows a link tile', async () => {
        const e = await entry(
            'person sam "Sam Chen"',
            '\nfootnote "Vendor" on:a owner:sam link:https://example.com/x\n',
        );
        expect(e.link).toBeDefined();
        expect(e.owner?.glyph?.x).toBeGreaterThan((e.link?.x ?? 0) + 14);
    });

    it('moves the whole owner, glyph first, to a row of its own when it does not fit beside the title', async () => {
        const title = 'PLATFORM RELIABILITY WORKSTREAM, PRODUCTION CUTOVER PROGRAM, Q3 2026 AUDIT';
        const e = await entry(
            'person sam "Sam Chen"',
            `\nfootnote "${title}" on:a owner:sam\n  description "Then the description."\n`,
        );
        expect(e.titleLines).toHaveLength(1);
        const owner = e.owner;
        expect(owner?.glyph?.x).toBe(e.titleLines[0].x);
        expect(owner?.glyph?.y).toBe(
            e.titleLines[0].y + (owner?.lines[0].y ?? 0) - e.titleLines[0].y,
        );
        expect(owner?.lines[0].y).toBeGreaterThan(e.titleLines[0].y);
        expect(owner?.glyph?.y).toBe(owner?.lines[0].y);
        // The description starts below the owner, at the title's x.
        expect(e.descriptionLines?.[0].y).toBeGreaterThan(owner?.lines[0].y ?? 0);
        expect(e.descriptionLines?.[0].x).toBe(e.titleLines[0].x);
    });

    it('wraps a name wider than the panel under its first line, past the glyph', async () => {
        const name =
            'Alexandria Montgomery Featherstonehaugh Wellington Worthington Thistlethwaite Cholmondeley Marjoribanks Beauchamp Ruthven Strachan Mainwaring';
        const e = await entry(`person sam "${name}"`, '\nfootnote "Vendor" on:a owner:sam\n');
        const lines = e.owner?.lines ?? [];
        expect(lines.length).toBeGreaterThan(1);
        expect(lines.every((l) => l.x === lines[0].x)).toBe(true);
        expect(lines[0].x).toBeGreaterThan(e.owner?.glyph?.x ?? 0);
        expect(lines.map((l) => l.text).join(' ')).toBe(name);
    });

    it('carries the owner style and drops the glyph slot under icon:none', async () => {
        const styled = await entry('person sam "Sam Chen" style:bold-ink', NOTE);
        expect(styled.owner?.style).toEqual({ text: '#8e24aa', weight: 'bold' });
        const bare = await entry('person sam "Sam Chen" style:bare', NOTE);
        expect(bare.owner?.glyph).toBeUndefined();
        expect(bare.owner?.icon).toEqual({ kind: 'none' });
        const plain = await entry('person sam "Sam Chen"', NOTE);
        expect(bare.owner?.lines[0].x).toBeLessThan(plain.owner?.lines[0].x ?? 0);
    });

    it('hides the owner under text:none', async () => {
        const e = await entry('person sam "Sam Chen" style:hidden', NOTE);
        expect('owner' in e).toBe(false);
    });

    it('takes default footnote owner:', async () => {
        const model = await lay(
            roadmap(
                'person sam "Sam Chen" style:bold-ink',
                '  item a duration:2w\n\nfootnote "Vendor" on:a\n',
            ).replace('config\n', 'config\n\ndefault footnote owner:sam\n'),
        );
        expect(model.footnotes.entries[0].owner?.style?.weight).toBe('bold');
    });

    // specs/dsl.md § Defaults, "Unsetting a key".
    it('draws no owner for owner:none under default footnote owner:', async () => {
        const model = await lay(
            roadmap(
                'person sam "Sam Chen" style:bold-ink',
                '  item a duration:2w\n\nfootnote "Vendor" on:a owner:none\n',
            ).replace('config\n', 'config\n\ndefault footnote owner:sam\n'),
        );
        expect('owner' in model.footnotes.entries[0]).toBe(false);
    });
});
