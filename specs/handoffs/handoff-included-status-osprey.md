# Handoff: rule 15 statuses in included files (osprey)

Branch: `claude/quirky-sagan-ra9mpe` (harness-assigned), restarted from `main` at
`fe1bee2` after lolay/nowline#296 merged. Follow-up to Copilot's declined finding on
lolay/nowline#296 (discussion_r4757030816). The Owner chose to run it in this session.

Status: nothing implemented; waiting on the Owner's code-allocation answer.

## Facts

- Rule 15 (`specs/dsl.md`) is checked only by the Langium validator
  (`core/src/language/validator/references.ts` `checkForwardReferences`), uncoded
  (plain `accept('error', ...)`), on the root file alone.
- The include resolver never validates included files: an included roadmap's
  `item b status:alsobogus` and a `config:merge` include's `default item status:bogus`
  (now applied, since #296) pass `nowline main.nowline --dry-run --strict` silently.
- A file with no roadmap section skips rule 15 on its default lines (#296).
- Routed resolver diagnostics need a `code` (`isRoutedResolveDiagnostic`); the
  pattern is `include-config-references.ts` `checkMergedReferences` (colors, NL.E0801)
  and `checkIncludedReferences` (NL.E0302 in included files).
- NL.E03xx is identifier/reference; NL.E0303 onward are free.

## Pending question (asked 2026-12-01)

Proposed: NL.E0303 undeclared status, NL.E0304 status used before its declaration,
shared by the validator (rule 15, in-file) and the resolver (included files: each
included file's entity lines against its own declarations; a merged default line's
`status:` against the root's merged statuses). `size:` references stay uncoded.
