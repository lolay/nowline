// Which export option problems an export reports, and how often. A bad value
// is replaced by the default and the export still runs, so the warning only
// matters to an export that reads that option: a bad `pptx: margin` is silent
// on Save SVG, Save PNG and Copy SVG and shows on a PowerPoint export. Kept
// free of the `vscode` module so it is unit tested (specs/ide.md
// § Configuration).

import type { ExportOptionProblem } from './export-options.js';

/** What is about to read the options: an export to `format`, or the Export… command's picker. */
export type ExportRead = { format: string } | 'picker';

/** The problems among `problems` that `read` reads, in their order. */
export function problemsFor(
    problems: readonly ExportOptionProblem[],
    read: ExportRead,
): ExportOptionProblem[] {
    return problems.filter(({ readBy }) => {
        if (readBy === 'all') return read !== 'picker';
        if (readBy === 'picker') return read === 'picker';
        return read !== 'picker' && readBy.includes(read.format);
    });
}

/**
 * Shows each problem once per config file version, however many exports read
 * it and in whatever format: {@link reset} when the config file changes lets
 * one that is still wrong show again. A problem that is no longer among the
 * resolved ones (the user fixed the value) is forgotten, so breaking it again,
 * in a setting too, shows it again.
 */
export class ExportProblemReporter {
    private readonly shown = new Set<string>();

    constructor(private readonly show: (problem: ExportOptionProblem) => void) {}

    /**
     * Show the not yet shown problems among `problems` (all of the resolved
     * ones, not only the ones `read` reads) that `read` reads.
     */
    report(problems: readonly ExportOptionProblem[], read: ExportRead): void {
        const current = new Set(problems.map(keyOf));
        for (const key of this.shown) if (!current.has(key)) this.shown.delete(key);
        for (const problem of problemsFor(problems, read)) {
            const key = keyOf(problem);
            if (this.shown.has(key)) continue;
            this.shown.add(key);
            this.show(problem);
        }
    }

    /** The config file changed: a problem still there is a new one. */
    reset(): void {
        this.shown.clear();
    }
}

function keyOf(problem: ExportOptionProblem): string {
    return `${problem.file ?? ''}\u0000${problem.message}`;
}
