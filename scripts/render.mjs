#!/usr/bin/env node
// Aggregator: render every example under examples/ and every fixture under
// tests/ to sibling SVG files. Wired into the root `pnpm build` so a fresh
// build always emits a fresh set of inspectable SVGs. Set
// NOWLINE_SKIP_RENDER=1 to short-circuit (handy while iterating on a broken
// renderer). Both lists go through one pool (scripts/lib/render-pool.mjs),
// so the renders run one per CPU across examples/ and tests/ together.

import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXAMPLES, TESTS } from './lib/render-manifest.mjs';
import {
    assertCliBuilt,
    cliPathFor,
    exampleJobs,
    runRenders,
    testJobs,
} from './lib/render-pool.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

async function main() {
    if (process.env.NOWLINE_SKIP_RENDER === '1') {
        console.log('NOWLINE_SKIP_RENDER set — skipping render of examples/ and tests/');
        return;
    }
    const cliPath = cliPathFor(repoRoot);
    assertCliBuilt({ repoRoot, cliPath });
    await runRenders(repoRoot, [...exampleJobs(cliPath, EXAMPLES), ...testJobs(cliPath, TESTS)]);
}

main().catch((err) => {
    console.error(err.stack ?? err.message ?? err);
    process.exit(1);
});
