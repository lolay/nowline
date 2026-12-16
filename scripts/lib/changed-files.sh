# shellcheck shell=bash
# Sourced by scripts/test-affected.sh and scripts/bundle-size-affected.sh,
# the two halves of `make pre-push` that pick work by what a branch changed.
#
# changed_files prints the files changed since the merge base with
# $base_ref: commits, staged and unstaged edits, and untracked files, one per
# line. With no merge base (no origin/main even after a fetch) it prints
# nothing and fails, and the caller falls back to running everything.
changed_files() {
    # A runner's checkout often has no origin/main. Fetch it (offline, this
    # fails quietly and the caller falls back).
    if [[ "$base_ref" == origin/main ]] && ! git rev-parse --verify --quiet origin/main >/dev/null; then
        git fetch --quiet origin main:refs/remotes/origin/main 2>/dev/null || true
    fi
    local base
    base=$(git merge-base HEAD "$base_ref" 2>/dev/null) || return 1
    # --no-renames: with rename detection a moved file is listed under its new
    # path only, so moving packages/foo/a.ts to docs/a.md would look docs-only.
    {
        git diff --name-only --no-renames "$base"
        git ls-files --others --exclude-standard
    } | sort -u
}
