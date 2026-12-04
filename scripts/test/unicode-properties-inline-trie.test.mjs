import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { unicodePropertiesInlineTrie } from '../lib/unicode-properties-inline-trie.mjs';

// scripts/lib/unicode-properties-inline-trie.mjs redirects unicode-properties'
// `#binary-trie` import to the variant that inlines its data, so a CJS esbuild
// bundle (the VS Code extension) and `bun build --compile` (the CLI binary) can
// both load it. lolay/nowline#371. Without the plugin the `node` variant runs
// `new URL('./data.trie', import.meta.url)` and `import.meta` is `{}` in a CJS
// bundle, so the module throws when it loads. These tests bundle the real
// package the way those two surfaces do and run the result away from the
// package's directory, so a file left on disk can't mask a regression.

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

// pnpm's strict layout hides both packages from the repo root: esbuild is a
// devDependency of the extension, and unicode-properties a transitive of
// export-pdf -> pdfkit -> fontkit. Walk the same chain the bundles do; if one
// link of it moves, update the three lookups below rather than the plugin.
const fromExtension = createRequire(join(repoRoot, 'packages', 'vscode-extension', 'package.json'));
const { build } = fromExtension('esbuild');
const fromExportPdf = createRequire(join(repoRoot, 'packages', 'export-pdf', 'package.json'));
const fromPdfkit = createRequire(fromExportPdf.resolve('pdfkit'));
const fontkitEntry = fromPdfkit.resolve('fontkit');
const unicodePropertiesEntry = createRequire(fontkitEntry).resolve('unicode-properties');

const workDir = mkdtempSync(join(tmpdir(), 'unicode-properties-inline-trie-'));
after(() => rmSync(workDir, { recursive: true, force: true }));

async function bundle(name, plugins) {
    const outfile = join(workDir, `${name}.cjs`);
    await build({
        stdin: {
            contents:
                "const { getScript, getCategory } = require('unicode-properties');" +
                'console.log(getScript(0x41), getCategory(0x41));',
            resolveDir: dirname(fontkitEntry),
            loader: 'js',
        },
        bundle: true,
        platform: 'node',
        format: 'cjs',
        target: 'node18',
        outfile,
        plugins,
        logLevel: 'silent',
    });
    return outfile;
}

function run(file) {
    return spawnSync(process.execPath, [file], { cwd: workDir, encoding: 'utf8' });
}

test('the package is the 2.x layout this plugin exists for', () => {
    assert.match(
        unicodePropertiesEntry,
        /unicode-properties[\\/]index\.js$/,
        'unicode-properties resolved somewhere unexpected',
    );
});

test('without the plugin a CJS bundle fails when the module loads', async () => {
    const result = run(await bundle('plain', []));
    assert.notEqual(result.status, 0, 'expected the bundle to throw');
    assert.match(result.stderr, /Invalid URL|ENOENT/);
});

test('with the plugin the bundle loads and answers from the inlined trie', async () => {
    const result = run(await bundle('plugged', [unicodePropertiesInlineTrie]));
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), 'Latin Lu');
});

test('the plugin leaves other packages alone', async () => {
    const result = await build({
        stdin: {
            contents: "import '#binary-trie';",
            resolveDir: workDir,
            loader: 'js',
        },
        bundle: true,
        write: false,
        platform: 'node',
        format: 'esm',
        plugins: [unicodePropertiesInlineTrie],
        logLevel: 'silent',
    }).then(
        () => 'resolved',
        (err) => String(err.message),
    );
    // Not unicode-properties' own import, so the plugin declines and esbuild
    // fails to resolve it as it would have without the plugin.
    assert.match(result, /Could not resolve/);
});
