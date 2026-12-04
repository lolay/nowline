#!/usr/bin/env node
// Launcher. It turns on Node's on-disk compile cache before the CLI loads,
// so a repeat run skips recompiling its modules (the same call TypeScript's
// tsc makes). Static imports are evaluated before a module body runs, which
// is why the CLI itself loads through a dynamic import below this call.
// Node 22.0 and Bun have no enableCompileCache; NODE_DISABLE_COMPILE_CACHE=1
// turns it off.
import nodeModule from 'node:module';

nodeModule.enableCompileCache?.();

await import('./main.js');
