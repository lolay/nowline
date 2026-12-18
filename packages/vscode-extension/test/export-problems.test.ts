import { describe, expect, it, vi } from 'vitest';
import { type ExportSettings, resolveExportOptions } from '../src/export/export-options.js';
import { ExportProblemReporter, problemsFor } from '../src/export/export-problems.js';

const UNSET: ExportSettings = { cliPath: 'nowline', width: 0 };
const RC_PATH = '/work/.config/nowline.yaml';

function problemsOf(rc: Parameters<typeof resolveExportOptions>[0]['rc']) {
    return resolveExportOptions({ settings: UNSET, rc, rcPath: RC_PATH }).problems;
}

describe('which formats read an option problem', () => {
    it('tags a page option with its own format, and split with the split formats', () => {
        const [margin] = problemsOf({ pptx: { margin: 'wide' } });
        expect(margin?.readBy).toEqual(['pptx']);
        const [orientation] = problemsOf({ pdf: { orientation: 'sideways' } });
        expect(orientation?.readBy).toEqual(['pdf']);
        const [split] = problemsOf({ split: 'later' });
        expect(split?.readBy).toEqual(['pdf', 'pptx']);
    });

    it('reads `all` as every export and `picker` as the Export… picker alone', () => {
        // The font and `format` options parse leniently today, so no real value
        // fails them; these are built by hand.
        const fonts = { message: 'bad font', readBy: 'all' } as const;
        const format = { message: 'bad format', readBy: 'picker' } as const;
        for (const f of ['svg', 'png', 'pdf', 'pptx', 'mermaid']) {
            expect(problemsFor([fonts, format], { format: f })).toEqual([fonts]);
        }
        expect(problemsFor([fonts, format], 'picker')).toEqual([format]);
    });

    it('is silent on every format but the one that reads the bad value', () => {
        const problems = problemsOf({ pptx: { margin: 'wide' } });
        expect(problems).toHaveLength(1);
        for (const format of ['svg', 'png', 'pdf', 'html', 'mermaid', 'xlsx', 'msproj', 'json']) {
            expect(problemsFor(problems, { format })).toEqual([]);
        }
        expect(problemsFor(problems, 'picker')).toEqual([]);
        expect(problemsFor(problems, { format: 'pptx' })).toEqual(problems);
    });

    it('holds a bad split back from SVG and shows it on PDF and PowerPoint', () => {
        const problems = problemsOf({ split: 'later' });
        expect(problemsFor(problems, { format: 'svg' })).toEqual([]);
        expect(problemsFor(problems, { format: 'pdf' })).toHaveLength(1);
        expect(problemsFor(problems, { format: 'pptx' })).toHaveLength(1);
    });
});

describe('ExportProblemReporter', () => {
    it('reports a bad pptx margin on a pptx export only, and once', () => {
        const show = vi.fn();
        const reporter = new ExportProblemReporter(show);
        const problems = problemsOf({ pptx: { margin: 'wide' } });

        // Save SVG, Save PNG and Copy SVG read no pptx option.
        reporter.report(problems, { format: 'svg' });
        reporter.report(problems, { format: 'png' });
        reporter.report(problems, { format: 'svg' });
        reporter.report(problems, 'picker');
        expect(show).not.toHaveBeenCalled();

        reporter.report(problems, { format: 'pptx' });
        reporter.report(problems, { format: 'pptx' });
        expect(show).toHaveBeenCalledTimes(1);
        expect(show.mock.calls[0]?.[0].message).toMatch(/^Invalid config pptx\.margin "wide"/);
    });

    it('reports a problem more than one format reads once, not once per format', () => {
        const show = vi.fn();
        const reporter = new ExportProblemReporter(show);
        const problems = problemsOf({ split: 'later' });
        reporter.report(problems, { format: 'pdf' });
        reporter.report(problems, { format: 'pptx' });
        expect(show).toHaveBeenCalledTimes(1);
    });

    it('reports a picker problem when the picker opens, not on a Save', () => {
        const show = vi.fn();
        const reporter = new ExportProblemReporter(show);
        const problems = [{ message: 'bad format', readBy: 'picker' } as const];
        reporter.report(problems, { format: 'svg' });
        expect(show).not.toHaveBeenCalled();
        reporter.report(problems, 'picker');
        reporter.report(problems, 'picker');
        expect(show).toHaveBeenCalledTimes(1);
    });

    it('shows a value still wrong again after the config file changes', () => {
        const show = vi.fn();
        const reporter = new ExportProblemReporter(show);
        const problems = problemsOf({ pdf: { margin: 'wide' } });
        reporter.report(problems, { format: 'pdf' });
        reporter.reset();
        reporter.report(problems, { format: 'pdf' });
        expect(show).toHaveBeenCalledTimes(2);
    });

    it('shows a value again once it was fixed and then broken again', () => {
        const show = vi.fn();
        const reporter = new ExportProblemReporter(show);
        const bad = resolveExportOptions({
            settings: { ...UNSET, pdfPageSize: 'a7' },
            rc: {},
        }).problems;
        reporter.report(bad, { format: 'pdf' });
        reporter.report([], { format: 'svg' });
        reporter.report(bad, { format: 'pdf' });
        expect(show).toHaveBeenCalledTimes(2);
    });

    it('shows each distinct problem, and a problem of a setting beside one of the file', () => {
        const show = vi.fn();
        const reporter = new ExportProblemReporter(show);
        const { problems } = resolveExportOptions({
            settings: { ...UNSET, pdfPageSize: 'a7' },
            rc: { pdf: { margin: 'wide' } },
            rcPath: RC_PATH,
        });
        reporter.report(problems, { format: 'pdf' });
        expect(show).toHaveBeenCalledTimes(2);
    });
});
