# Handoff: config `color` declarations (issue #281)

Branch: `claude/exciting-pascal-n5tv56` (assigned by the runner). Remove this file before the PR is marked ready.

## Done

- Design written into `specs/dsl.md` (keyword table, Design Rule 1 count 24 -> 25, Config Section "Colors", style table, include collision and isolate scoping, Validation Rules 17l-17r, rule 19) and `specs/rendering.md` § Custom Colors.

## Pending

Waiting on the maintainer's yes on the spec diff before any grammar work. Question asked verbatim:

1. Must a `color` have both `light:` and `dark:`? Recommended: both required (NL.E0815); alternative: `dark:` optional, falling back to `light:`.
2. Values: hex only (recommended), or hex plus built-in named colors.
3. Cross-file use: a file may name a color from a `config:merge` include, checked by `resolveIncludes` (recommended), or match `symbol` exactly (file-local; a parent naming a child's color is NL.E0801).
4. The rest of the spec diff (codes NL.E0813-E0819, id required, `grayscale:` falls back to `light:`, include semantics).

## After the yes

Grammar (`ColorDeclaration` in `ConfigEntry`, `color` added to `EntityName`, `BlockPropertyValue`, `StylePropertyValue`, `PropertyAtom`), `make` regen, validator (`validator/colors.ts`), i18n en + fr, codes.ts, man pages (`packages/cli/man/nowline.5`, `man/fr`), include resolver (`ResolvedConfig.colors`, merge warning, deferred NL.E0801), layout (`StyleContext.colors`, `resolveColor(token, theme, colors)`, wave-node), printer + round-trip, LSP completion/definition/hover, TextMate grammar, MCP schema vocab, fixture `tests/custom-colors.nowline`, changelog fragments.

## Gotchas

- Symbols from includes are E0811 in the parent today (validator is file-local). Colors deliberately do better (rule 17r) if the maintainer agrees.
- `resolveColor` has 3 callers: `style-resolution.ts` (x2 paths) and `nodes/wave-node.ts`.
