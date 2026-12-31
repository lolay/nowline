import { describe, expect, it } from 'vitest';
import {
    isItemDeclaration,
    isParallelBlock,
    isSwimlaneDeclaration,
} from '../../src/generated/ast.js';
import { errorMessages, parse } from '../helpers.js';

describe('indentation', () => {
    it('rejects mixed tabs and spaces (spaces then tab on different lines)', async () => {
        const r = await parse(`roadmap r\nswimlane s\n  item a duration:1w\n\tparallel\n`, {
            validate: false,
        });
        expect(r.lexerErrors.length + r.parserErrors.length).toBeGreaterThan(0);
    });

    it('rejects mixed tabs and spaces within a single indent line', async () => {
        const r = await parse(`roadmap r\nswimlane s\n \titem x duration:1w\n`);
        expect(errorMessages(r.diagnostics).some((m) => /mixed tabs and spaces/i.test(m))).toBe(
            true,
        );
    });

    it('accepts tab-only indentation consistently', async () => {
        const r = await parse(`roadmap r\nswimlane s\n\titem x duration:1w\n`, { validate: false });
        expect(r.parserErrors).toEqual([]);
        expect(r.lexerErrors).toEqual([]);
    });

    it('ignores blank lines between indented blocks', async () => {
        const r = await parse(
            `roadmap r\nswimlane s\n  item a duration:1w\n\n  item b duration:2w\n`,
            { validate: false },
        );
        expect(r.parserErrors).toEqual([]);
    });

    it('handles multiple DEDENTs at once (deeply nested to top-level)', async () => {
        const r = await parse(
            `roadmap r\nswimlane s\n  parallel p\n    group g\n      item a duration:1w\n      item b duration:1w\nmilestone m "M" after:a\n`,
            { validate: false },
        );
        expect(r.parserErrors).toEqual([]);
    });

    it('handles implicit DEDENT at end of file', async () => {
        const r = await parse(
            `roadmap r\nswimlane s\n  parallel p\n    item a duration:1w\n    item b duration:1w`,
            { validate: false },
        );
        expect(r.parserErrors).toEqual([]);
    });

    it('handles comment-only lines inside an indented block', async () => {
        const r = await parse(`roadmap r\nswimlane s\n  // a note\n  item a duration:1w\n`, {
            validate: false,
        });
        expect(r.parserErrors).toEqual([]);
    });

    // Before Langium 4.5, the dedented comment closed the block and the next
    // item failed with "Expecting token of type 'EOF'".
    it.each([
        ['a // comment at column 0', '// note\n'],
        ['a block comment at column 0', '/* one\n two */\n'],
        ['a comment one level out', '  // note\n'],
    ])('keeps the block open across %s', async (_name, comment) => {
        const r = await parse(
            `roadmap r\nswimlane s\n  parallel p\n    item a duration:1w\n${comment}    item b duration:1w\n`,
            { validate: false },
        );
        expect(r.lexerErrors).toEqual([]);
        expect(r.parserErrors).toEqual([]);
        const parallel = r.ast.roadmapEntries
            .find(isSwimlaneDeclaration)
            ?.content.find(isParallelBlock);
        expect(parallel?.content.filter(isItemDeclaration).map((i) => i.name)).toEqual(['a', 'b']);
    });
});
