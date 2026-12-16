import { defineConfig } from 'vitest/config';

// The wall-clock perf budget, run alone via `make perf` (the last step of
// `make ci`). Kept out of the default config because a timing taken while
// every package's suite shares the cores measures the runner, not the code.
export default defineConfig({
    test: {
        include: ['test/perf.test.ts'],
    },
});
