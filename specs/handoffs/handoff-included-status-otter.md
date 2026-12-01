# Handoff: rule 15 for included content (included-status-otter)

Branch: `claude/magical-dijkstra-4ph5ui` (runner-assigned). Nothing implemented yet.

## Blocked on

1. lolay/nowline#296 (Apply bulk state on default lines) must merge first. Open, not merged, as of this handoff.
2. ~~Owner confirmation~~ answered 2026-12-01 (see Decisions).

## Findings

- Reproduced on `main`: an included roadmap file's `item b status:alsobogus` passes `--dry-run --strict` (exit 0).
- Status references never cross a file in the validator: a root item naming a child's status is already an error.
- Layout never resolves custom statuses (neutral fallback, `packages/layout/src/themes/shape.ts`), so the
  status set is a validation policy only.

## Decisions (Owner, 2026-12-01)

- One code, `NL.E0303`, for every rule 15 status message: undeclared and referenced-before-declaration share it; the wording comes from an arg. (Owner picked this over a separate `NL.E0304` for the forward reference.)
- A merged default's `status:` is checked against built-ins plus the root file's own `status` declarations.

## Original proposal (superseded where Decisions differ)

- `NL.E0303` status-undeclared `{ value, scope }`, used by the validator and the resolver:
  - entry: `Status "X" is not a built-in and has no declaration. Add "status X" earlier in the roadmap section.`
  - line (roadmap / default line): `... Add "status X" to the roadmap section.`
  - merged default from an include: `Status "X" on "default item" is not a built-in and main.nowline, the roadmap it applies to, does not declare it. Add "status X" to that roadmap section.`
- `NL.E0304` status-before-declaration `{ value }`: `Status "X" is referenced before its declaration. Move "status X" above this entity.`
- Included roadmap files (merge/isolate edges, parsed OK): run the file-local rule 15 status check, reported in that file, like `checkIncludedReferences`.
- Merged defaults that win in the root's config and came from an include: check `status:` against the root file's own status declarations (as if written on the root's own default line), not `ResolvedContent.statuses`. Silent when the merged config is incomplete. One diagnostic per property.
- Size references stay uncoded; an included file's `size:` gap is a follow-up card.

## Resume

Once #296 merges and the Owner answers: merge `origin/main` into the branch, extract a pure
`statusReferenceProblems(file)` from `checkForwardReferences`, wire it into the validator (coded) and the
resolver, then spec rule 15, both man pages (French per `.claude/skills/steward/SKILL.md`), `.changelog/`
fragment, tests, `make pre-commit`, draft PR.
