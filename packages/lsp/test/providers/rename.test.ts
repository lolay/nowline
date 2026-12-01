import { describe, expect, it } from 'vitest';
import { locate, parseDocument, services } from '../helpers.js';

const sample = `nowline v1

roadmap demo "Demo" start:2026-01-05 scale:1w

anchor kickoff date:2026-01-05

swimlane backend "Backend"
  item api "API" duration:2w after:kickoff
  item deploy "Deploy" duration:1w after:api
`;

describe('NowlineRenameProvider', () => {
    it('renames a declaration and its references', async () => {
        const doc = await parseDocument(sample);
        const provider = services().Nowline.lsp.RenameProvider!;
        const edit = await provider.rename(doc, {
            textDocument: { uri: doc.uri.toString() },
            position: locate(sample, 'api', 0),
            newName: 'api-v2',
        });
        const fileEdits = edit?.changes?.[doc.uri.toString()];
        expect(fileEdits).toBeDefined();
        // Declaration + one reference.
        expect(fileEdits!).toHaveLength(2);
        expect(fileEdits!.every((e) => e.newText === 'api-v2')).toBe(true);
    });

    it('rejects an invalid identifier', async () => {
        const doc = await parseDocument(sample);
        const provider = services().Nowline.lsp.RenameProvider!;
        await expect(
            provider.rename(doc, {
                textDocument: { uri: doc.uri.toString() },
                position: locate(sample, 'api', 0),
                newName: '1bad',
            }),
        ).rejects.toThrow(/not a valid Nowline identifier/);
    });

    // `none` unsets a key (specs/dsl.md § Defaults, "Unsetting a key").
    it('does not rename from an unset owner:none', async () => {
        const src = `${sample}swimlane ops "Ops" owner:none\n  item x "X" duration:1w status:none\n`;
        const doc = await parseDocument(src);
        const provider = services().Nowline.lsp.RenameProvider!;
        const edit = await provider.rename(doc, {
            textDocument: { uri: doc.uri.toString() },
            position: locate(src, 'none', 0),
            newName: 'sam',
        });
        expect(edit).toBeUndefined();
    });

    it('rejects none as a new id', async () => {
        const doc = await parseDocument(sample);
        const provider = services().Nowline.lsp.RenameProvider!;
        await expect(
            provider.rename(doc, {
                textDocument: { uri: doc.uri.toString() },
                position: locate(sample, 'api', 0),
                newName: 'none',
            }),
        ).rejects.toThrow(/reserved/);
    });

    it('returns the rename range for prepareRename on a declaration', async () => {
        const doc = await parseDocument(sample);
        const provider = services().Nowline.lsp.RenameProvider!;
        const range = await provider.prepareRename(doc, {
            textDocument: { uri: doc.uri.toString() },
            position: locate(sample, 'api', 0),
        });
        expect(range).toBeDefined();
        expect(range!.start.line).toBeGreaterThan(0);
    });

    it('renames a config-section style declaration and every reference', async () => {
        // Verifies that lifting findDeclarationRange into ast-utils picks up
        // declarations that live in `configEntries` (style / symbol) rather
        // than `roadmapEntries`.
        const styleSample = `nowline v1

config

style flagged "Flagged"
  bg: red

roadmap demo "Demo" start:2026-01-05 scale:1w

label danger "Danger" style:flagged

swimlane backend "Backend"
  item api "API" duration:2w style:flagged
`;
        const doc = await parseDocument(styleSample);
        const provider = services().Nowline.lsp.RenameProvider!;
        const edit = await provider.rename(doc, {
            textDocument: { uri: doc.uri.toString() },
            position: locate(styleSample, 'flagged', 0), // declaration site
            newName: 'priority',
        });
        const fileEdits = edit?.changes?.[doc.uri.toString()];
        expect(fileEdits).toBeDefined();
        // Declaration + two references (label and item).
        expect(fileEdits!).toHaveLength(3);
        expect(fileEdits!.every((e) => e.newText === 'priority')).toBe(true);
    });
});

describe('NowlineRenameProvider: break references', () => {
    const source = `nowline v1

roadmap demo "Demo" start:2026-01-05 scale:1w

wave build "Build"
wave launch "Launch"

swimlane backend "Backend"
  item base "Base" duration:1w wave:build
  item api "API" duration:6w
    break after:base before:launch
`;

    it('renames an id used in a break along with its declaration', async () => {
        const doc = await parseDocument(source);
        const provider = services().Nowline.lsp.RenameProvider!;
        const edit = await provider.rename(doc, {
            textDocument: { uri: doc.uri.toString() },
            position: locate(source, 'launch', 0),
            newName: 'go-live',
        });
        const edits = edit?.changes?.[doc.uri.toString()] ?? [];
        // The wave declaration and the break's `before:launch`.
        expect(edits).toHaveLength(2);
        expect(edits.every((e) => e.newText === 'go-live')).toBe(true);
    });

    it('renames from the reference inside the break', async () => {
        const doc = await parseDocument(source);
        const edit = await services().Nowline.lsp.RenameProvider!.rename(doc, {
            textDocument: { uri: doc.uri.toString() },
            position: locate(source, 'base', 1),
            newName: 'foundation',
        });
        expect(edit?.changes?.[doc.uri.toString()]).toHaveLength(2);
    });
});
