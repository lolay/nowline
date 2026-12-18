#!/usr/bin/env bun
// Bun-only entry point for `bun build --compile`.
//
// `import ... with { type: 'file' }` is the ONLY pattern Bun's static
// analyzer recognises for embedding binary assets in a standalone binary.
// `Bun.file(new URL(..., import.meta.url))` is NOT tracked by the bundler
// and leaves the asset out of the embedded VFS.
//
// This shim:
//   1. Imports resvg.wasm via the recognised pattern, yielding a VFS path.
//   2. Stashes that path in globalThis so `loadResvgWasm` (packages/export/src/node.ts,
//      bundled into dist/index.js) can read it with Bun.file() at runtime.
//   3. Delegates immediately to dist/index.js (the normal Node entry).
//
// bun-compile.mjs passes this file to `Bun.build({ compile })` as the entry
// instead of dist/index.js directly. That script also registers the resolve
// plugin that lets unicode-properties (pdfkit's font stack) carry its own data,
// the other asset a compiled binary can't read from disk.

// @ts-expect-error — Bun-specific import assertion; not valid Node.js/TypeScript.
import resvgWasmPath from '../dist/resvg.wasm' with { type: 'file' };

// Make the VFS path available to `loadResvgWasm` (packages/export/src/node.ts).
globalThis.__RESVG_WASM_PATH__ = resvgWasmPath;

// Run the CLI.
await import('../dist/index.js');
