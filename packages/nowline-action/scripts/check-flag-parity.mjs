#!/usr/bin/env node
// Flag parity between `nowline` and this action (specs/paged-export.md D4).
//
// Every long CLI flag must be an action input with the flag's name verbatim
// (wired through src/flags.ts), or a listed exception with a reason. Every
// `action.yml` input must be in src/flags.ts, and every table entry must be
// an `action.yml` input. A stale exception (the flag is gone, or now has an
// input) fails too.
//
// Runs in `make lint`, with no build: both TypeScript modules are import-free
// and load through Node's built-in type stripping. Not a Vitest test, because
// test-affected would skip it when only packages/cli changes.
//
// Usage: node check-flag-parity.mjs [--argv <argv-options.ts>] [--flags <flags.ts>] [--action <action.yml>]

import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const here = path.dirname(fileURLToPath(import.meta.url));
const { values: opts } = parseArgs({
    options: {
        argv: { type: 'string', default: path.join(here, '../../cli/src/cli/argv-options.ts') },
        flags: { type: 'string', default: path.join(here, '../src/flags.ts') },
        action: { type: 'string', default: path.join(here, '../action.yml') },
    },
});

// Silence Node's one-line notice that type stripping is experimental (Node 22).
const emitWarning = process.emitWarning;
process.emitWarning = (warning, ...rest) => {
    const text = typeof warning === 'string' ? warning : warning?.message;
    if (/type stripping/i.test(text ?? '')) return;
    emitWarning.call(process, warning, ...rest);
};

const { ARGV_OPTIONS } = await import(pathToFileURL(path.resolve(opts.argv)).href);
const { FLAG_INPUTS, FIXED_FLAG_INPUTS, ACTION_ONLY_INPUTS, FLAG_EXCEPTIONS } = await import(
    pathToFileURL(path.resolve(opts.flags)).href
);

/** The input names under `inputs:` in action.yml (4-space keys, as the file is written). */
function actionInputs(file) {
    const lines = readFileSync(file, 'utf-8').split(/\r?\n/);
    const names = [];
    let inInputs = false;
    for (const line of lines) {
        if (/^\S/.test(line)) inInputs = /^inputs:\s*$/.test(line);
        else if (inInputs) {
            const match = /^ {4}([A-Za-z0-9_-]+):\s*$/.exec(line);
            if (match) names.push(match[1]);
        }
    }
    if (names.length === 0) throw new Error(`${file}: no inputs found under "inputs:"`);
    return names;
}

const cliFlags = new Set(Object.keys(ARGV_OPTIONS));
const flagInputs = new Set([
    ...FLAG_INPUTS.map((entry) => entry.input),
    ...Object.keys(FIXED_FLAG_INPUTS),
]);
const tableInputs = new Set([...flagInputs, ...Object.keys(ACTION_ONLY_INPUTS)]);
const ymlInputs = new Set(actionInputs(opts.action));
const errors = [];

for (const flag of cliFlags) {
    if (flagInputs.has(flag) || flag in FLAG_EXCEPTIONS) continue;
    errors.push(
        `--${flag} has no action input. Add a "${flag}" input to action.yml and src/flags.ts, or an exception with a reason to FLAG_EXCEPTIONS.`,
    );
}
for (const [flag, reason] of Object.entries(FLAG_EXCEPTIONS)) {
    if (!cliFlags.has(flag)) errors.push(`exception --${flag} is stale: the CLI has no such flag.`);
    else if (flagInputs.has(flag)) errors.push(`exception --${flag} is stale: it has an input.`);
    if (typeof reason !== 'string' || reason.trim() === '') {
        errors.push(`exception --${flag} needs a one-line reason.`);
    }
}
for (const input of flagInputs) {
    if (!cliFlags.has(input) && !(input in ACTION_ONLY_INPUTS)) {
        errors.push(`input "${input}" is wired as --${input}, which the CLI doesn't accept.`);
    }
}
for (const input of ymlInputs) {
    if (!tableInputs.has(input)) {
        errors.push(
            `action.yml input "${input}" isn't in src/flags.ts, so nothing passes it to the CLI.`,
        );
    }
}
for (const input of tableInputs) {
    if (!ymlInputs.has(input))
        errors.push(`src/flags.ts lists "${input}", but action.yml has no such input.`);
}

if (errors.length > 0) {
    for (const message of errors) console.error(`flag parity: ${message}`);
    process.exit(1);
}
console.log(
    `flag parity: ${cliFlags.size} CLI flags, ${flagInputs.size} as inputs, ${Object.keys(FLAG_EXCEPTIONS).length} exceptions; ${ymlInputs.size} action inputs`,
);
