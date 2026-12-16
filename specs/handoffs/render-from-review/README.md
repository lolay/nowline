# --from review images (mockups)

Mockups for the visual gate of [`specs/render-from.md`](../../render-from.md) D6 and D10. The left cut is a throwaway SVG post-process of real renders (clip at the start bound, shift left, captions moved into the visible part); `--until` pieces are the real build. Deleted in the PR's last commit.

- `1-item-cut.png`: one bar, uncut, cut on the left, cut on the right (as built), cut on both. Fixture: a one-lane roadmap, `item build "Build the platform and its release tooling" duration:8w status:in-progress remaining:30%`.
- `2-crossings-pair.png`: `tests/cutoff-crossings.nowline`, before and `--from 2026-02-16`.
- `3-three-views.png`: the same file as three pieces: `--until 2026-02-15`, `--from 2026-02-16 --until 2026-03-15`, `--from 2026-03-16`.
- `4-showcase-pair.png`: `examples/showcase.nowline`, before and `--from 2026-02-15`.
- `5-ui-mock.png`: the preview's More menu with From and Until rows (VS Code preview and the MCP in-chat app share it).
