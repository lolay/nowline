import { describe, expect, it } from 'vitest';
import { parseDocument, services } from '../helpers.js';

// specs/break.md §8: folding covers an item's break lines. The item's block
// (description and breaks) is one folding range, so a break line folds with it.
describe('folding ranges on an item with breaks', () => {
    async function ranges(source: string) {
        const doc = await parseDocument(source);
        return await services().Nowline.lsp.FoldingRangeProvider!.getFoldingRanges(doc);
    }

    it('folds the item block through its last break line', async () => {
        const source = `nowline v1

roadmap demo "Demo" start:2026-01-05 scale:1w

swimlane s
  item api duration:6w
    description "Why"
    break after:2w duration:1w
    break after:1w duration:1w
  item web duration:2w
`;
        const lines = source.split('\n');
        const itemLine = lines.findIndex((l) => l.includes('item api'));
        const lastBreak = lines.findLastIndex((l) => l.includes('break'));
        const folds = await ranges(source);
        const fold = folds.find((f) => f.startLine === itemLine);
        expect(fold, JSON.stringify(folds)).toBeDefined();
        expect(fold!.endLine).toBeGreaterThanOrEqual(lastBreak);
    });

    it('folds an item whose block holds only breaks', async () => {
        const source = `nowline v1

roadmap demo "Demo" start:2026-01-05 scale:1w

swimlane s
  item api duration:6w
    break after:2w duration:1w
  item web duration:2w
`;
        const lines = source.split('\n');
        const itemLine = lines.findIndex((l) => l.includes('item api'));
        const lastBreak = lines.findLastIndex((l) => l.includes('break'));
        const fold = (await ranges(source)).find((f) => f.startLine === itemLine);
        expect(fold).toBeDefined();
        expect(fold!.endLine).toBeGreaterThanOrEqual(lastBreak);
    });
});
