// The two regression gates must not pass silently when their baseline or
// subject is missing (r1.f30). Both guards take an env so they are testable
// without spawning the gates; the determinism suite itself is excluded from the
// default config.

import { describe, expect, it } from 'vitest';
import { binaryRequired } from '../determinism/cli-surface.js';
import { mayWriteMissingBaseline } from './snapshot.helpers.js';

describe('snapshot gate', () => {
    it('writes a missing baseline only outside CI', () => {
        expect(mayWriteMissingBaseline({})).toBe(true);
        expect(mayWriteMissingBaseline({ CI: 'true' })).toBe(false);
    });
});

describe('determinism binary leg', () => {
    it('is required in CI or with REQUIRE_CLI_BINARY=1, optional otherwise', () => {
        expect(binaryRequired({})).toBe(false);
        expect(binaryRequired({ CI: 'true' })).toBe(true);
        expect(binaryRequired({ REQUIRE_CLI_BINARY: '1' })).toBe(true);
    });
});
