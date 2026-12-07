import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// `make publish-npm` passes --provenance, and npm rejects a provenance
// statement (E422) when a package's repository.url is missing or doesn't match
// the repository that signed it. Nothing ran a publish before a release did,
// so this checks every published @nowline/* package's metadata instead.

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const packagesDir = join(repoRoot, 'packages');

const published = readdirSync(packagesDir)
    .map((dir) => ({
        dir,
        manifest: JSON.parse(readFileSync(join(packagesDir, dir, 'package.json'), 'utf8')),
    }))
    .filter(({ manifest }) => manifest.name?.startsWith('@nowline/') && !manifest.private);

test('the npm packages are found', () => {
    assert.ok(published.length >= 20, `only ${published.length} published packages found`);
});

for (const { dir, manifest } of published) {
    test(`${manifest.name} names this repository for npm provenance`, () => {
        assert.equal(manifest.repository?.url, 'https://github.com/lolay/nowline.git');
        assert.equal(manifest.repository?.directory, `packages/${dir}`);
    });
}
