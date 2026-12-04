#!/usr/bin/env node
// Render every renderer-validation fixture under tests/ to a sibling SVG.
// Mirrors scripts/render-samples.mjs but scoped to the tests/ harness — the
// fixtures here exist to make a single layout / rendering axis visible at a
// glance, not to mirror a hand-built reference.
//
// Usage: node scripts/render-tests.mjs [slug ...]
//
// With no positional arguments, renders every entry in MANIFEST. With one or
// more slug arguments, renders only matching entries (useful while iterating
// on a single fixture).

import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TESTS } from './lib/render-manifest.mjs';
import {
    assertCliBuilt,
    cliPathFor,
    runRenders,
    selectEntries,
    testJobs,
} from './lib/render-pool.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cliPath = cliPathFor(repoRoot);

assertCliBuilt({ repoRoot, cliPath });
const entries = selectEntries(TESTS, process.argv.slice(2));
runRenders(repoRoot, testJobs(cliPath, entries)).catch((err) => {
    console.error(err.stack ?? err.message ?? err);
    process.exit(1);
});
