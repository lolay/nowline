import { describe, expect, it } from 'vitest';
import { locate, parseDocument, services } from '../helpers.js';

const sample = `nowline v1

roadmap demo "Demo" start:2026-01-05 scale:1w

anchor kickoff date:2026-01-05

swimlane backend "Backend"
  item api "API v2" duration:2w after:kickoff status:in-progress
`;

describe('NowlineHoverProvider', () => {
    it('renders title, status, duration on the entity declaration', async () => {
        const doc = await parseDocument(sample);
        const provider = services().Nowline.lsp.HoverProvider!;
        const hover = await provider.getHoverContent(doc, {
            textDocument: { uri: doc.uri.toString() },
            position: locate(sample, 'api', 0),
        });
        expect(hover).toBeDefined();
        const text = (hover!.contents as { value: string }).value;
        expect(text).toContain('item');
        expect(text).toContain('api');
        expect(text).toContain('API v2');
        expect(text).toContain('status');
        expect(text).toContain('in-progress');
        expect(text).toContain('duration');
        expect(text).toContain('2w');
    });

    it('renders the same hover when invoked from a reference value', async () => {
        const doc = await parseDocument(sample);
        const provider = services().Nowline.lsp.HoverProvider!;
        const hover = await provider.getHoverContent(doc, {
            textDocument: { uri: doc.uri.toString() },
            position: locate(sample, 'kickoff', 1),
        });
        expect(hover).toBeDefined();
        const text = (hover!.contents as { value: string }).value;
        expect(text).toContain('anchor');
        expect(text).toContain('kickoff');
    });

    it('surfaces a status alias as written rather than canonicalizing it', async () => {
        const source = `nowline v1

roadmap demo "Demo" start:2026-01-05 scale:1w

swimlane backend "Backend"
  item api "API v2" duration:2w status:active
`;
        const doc = await parseDocument(source);
        const provider = services().Nowline.lsp.HoverProvider!;
        const hover = await provider.getHoverContent(doc, {
            textDocument: { uri: doc.uri.toString() },
            position: locate(source, 'api', 0),
        });
        expect(hover).toBeDefined();
        const text = (hover!.contents as { value: string }).value;
        expect(text).toContain('`status:` active');
        expect(text).not.toContain('in-progress');
    });

    it('hovers a custom status value but not a built-in alias', async () => {
        // Built-ins have no declaration to resolve, so hover stays silent on
        // the value itself; a custom `status` declaration resolves and hovers.
        const source = `nowline v1

roadmap demo "Demo" start:2026-01-05 scale:1w

status review "In review"

swimlane backend "Backend"
  item api "API" duration:2w status:review
  item web "Web" duration:2w status:completed
`;
        const doc = await parseDocument(source);
        const provider = services().Nowline.lsp.HoverProvider!;
        // Cursor one character into the value of `status:<value>`.
        const hoverOnStatus = (value: string) => {
            const at = locate(source, `status:${value}`);
            return provider.getHoverContent(doc, {
                textDocument: { uri: doc.uri.toString() },
                position: { line: at.line, character: at.character + 'status:'.length + 1 },
            });
        };

        const custom = await hoverOnStatus('review');
        expect(custom).toBeDefined();
        expect((custom!.contents as { value: string }).value).toContain('In review');

        expect(await hoverOnStatus('completed')).toBeUndefined();
    });
});

describe('NowlineHoverProvider: color declarations', () => {
    it('shows the value per theme on the declaration', async () => {
        const source = `nowline v1

config

color brand "Customer brand" light:#2f855a dark:#48bb78

roadmap r "R"

swimlane s
  item x duration:1w
`;
        const doc = await parseDocument(source);
        const hover = await services().Nowline.lsp.HoverProvider!.getHoverContent(doc, {
            textDocument: { uri: doc.uri.toString() },
            position: locate(source, 'brand', 0),
        });
        const text = (hover?.contents as { value: string } | undefined)?.value ?? '';
        expect(text).toContain('**color `brand`**');
        expect(text).toContain('_Customer brand_');
        expect(text).toContain('- `light:` #2f855a');
        expect(text).toContain('- `dark:` #48bb78');
        expect(text).not.toContain('grayscale');
    });
});

describe('NowlineHoverProvider: break', () => {
    const head = `nowline v1

roadmap demo "Demo" start:2026-01-05 scale:1w

anchor kickoff date:2026-01-05

wave build "Build"
wave launch "Launch"

swimlane backend "Backend"
  item base "Base" duration:1w wave:build
`;

    async function hoverText(breakLine: string, at = 'break'): Promise<string | undefined> {
        const source = `${head}  item api "API" duration:6w\n    ${breakLine}\n`;
        const doc = await parseDocument(source);
        // The cursor goes on `at` within the break line, not an earlier mention.
        const lineAt = source.indexOf(`    ${breakLine}`);
        const position = doc.textDocument.positionAt(lineAt + 4 + breakLine.indexOf(at));
        const hover = await services().Nowline.lsp.HoverProvider!.getHoverContent(doc, {
            textDocument: { uri: doc.uri.toString() },
            position,
        });
        return (hover?.contents as { value: string } | undefined)?.value;
    }

    it('states an offset and a wave in words, from syntax alone', async () => {
        const text = await hoverText('break after:2w before:launch');
        expect(text).toContain('Pause: starts after 2w of work, ends when wave launch opens');
    });

    it('reads every valid pair', async () => {
        const cases: [string, string][] = [
            ['break after:2w duration:1w', 'Pause: starts after 2w of work, lasts 1w'],
            ['break after:50% duration:1w', 'Pause: starts after 50% of the work, lasts 1w'],
            ['break before:1w duration:2w', 'Pause: starts with 1w of work left, lasts 2w'],
            ['break after:base duration:1w', 'Pause: starts when item base finishes, lasts 1w'],
            [
                'break after:build before:launch',
                'Pause: starts when wave build closes, ends when wave launch opens',
            ],
            [
                'break duration:1w before:kickoff',
                'Pause: lasts 1w, ends when anchor kickoff is reached',
            ],
            [
                'break after:2026-03-02 duration:1w',
                'Pause: starts when 2026-03-02 is reached, lasts 1w',
            ],
            [
                'break after:[base, build] duration:1w',
                'Pause: starts when the last of: item base finishes; wave build closes, lasts 1w',
            ],
        ];
        for (const [line, expected] of cases) {
            expect(await hoverText(line), line).toContain(expected);
        }
    });

    it('reads a value the validator does not take as an offset as a reference', async () => {
        // A quoted `"2h"` is one value that is not a duration literal, so core's
        // isBreakOffset (the validator's rule) reads it as a reference; the hover
        // must not call it an offset.
        const text = await hoverText('break after:"2h" duration:1w');
        expect(text).toContain('Pause: starts when item 2h finishes, lasts 1w');
        expect(text).not.toContain('of work');
    });

    it('answers on the keys and values of the line too', async () => {
        const text = await hoverText('break after:2w duration:1w', 'duration');
        expect(text).toContain('Pause: starts after 2w of work, lasts 1w');
    });

    it('still describes a referenced id when the cursor is on it', async () => {
        const text = await hoverText('break after:2w before:launch', 'launch');
        expect(text).toContain('**wave `launch`**');
    });

    it('describes an incomplete or invalid break as written, without throwing', async () => {
        expect(await hoverText('break')).toContain('Pause');
        expect(await hoverText('break duration:1w')).toContain('Pause: lasts 1w');
    });
});
