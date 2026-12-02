import { afterEach, describe, expect, it, vi } from 'vitest';
import { exportMsProjXml } from '../src/index.js';
import { buildExportInputs } from './helpers.js';

// With no `onLossy`, the lossy summary used to go straight to
// `process.stderr.write`, which throws a ReferenceError where there is no
// `process` (a browser), so a lossy roadmap could not be exported there
// (r1.f23). It now falls back to the console.

const LOSSY = `nowline v1

roadmap plan "Plan" start:2026-03-02

person sam "Sam"

swimlane s "S"
  item a "A" duration:1w
  item b "B" duration:1w after:[a, sam]
`;

describe('exportMsProjXml: default lossy sink', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('writes the summary to stderr under Node', async () => {
        const inputs = await buildExportInputs(LOSSY);
        const write = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
        exportMsProjXml(inputs);
        expect(write).toHaveBeenCalledTimes(1);
        expect(String(write.mock.calls[0]?.[0])).toContain('after-non-target');
    });

    it('falls back to console.warn where there is no process', async () => {
        const inputs = await buildExportInputs(LOSSY);
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.stubGlobal('process', undefined);
        expect(() => exportMsProjXml(inputs)).not.toThrow();
        vi.unstubAllGlobals();
        expect(warn).toHaveBeenCalledTimes(1);
        expect(String(warn.mock.calls[0]?.[0])).toContain('after-non-target');
    });
});
