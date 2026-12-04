#!/usr/bin/env node
// Render every example listed below to a sibling SVG file, then to a sibling
// PNG when @nowline/cli supports it. Written for the m2d..m2h sample-fidelity
// iteration loop: pair `examples/<slug>.{nowline,svg}` with the hand-built
// reference at `specs/samples/<slug>.svg` and eyeball the diff via
// `scripts/compare-samples.html`.
//
// Usage: node scripts/render-samples.mjs [slug ...]
//
// With no positional arguments, renders every entry in MANIFEST. With one or
// more slug arguments, renders only matching entries (useful while iterating
// on a single milestone).

import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXAMPLES } from './lib/render-manifest.mjs';
import {
    assertCliBuilt,
    cliPathFor,
    exampleJobs,
    runRenders,
    selectEntries,
} from './lib/render-pool.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cliPath = cliPathFor(repoRoot);

assertCliBuilt({ repoRoot, cliPath });
const entries = selectEntries(EXAMPLES, process.argv.slice(2));
runRenders(repoRoot, exampleJobs(cliPath, entries)).catch((err) => {
    console.error(err.stack ?? err.message ?? err);
    process.exit(1);
});
