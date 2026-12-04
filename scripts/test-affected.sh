#!/usr/bin/env bash
# Run the Vitest suites of the packages a branch changed, plus every package
# that depends on them, and the script tests. `make pre-push` calls this; CI
# still runs every suite (`make ci`, `make ci-platform`).
#
# The change set is everything since the merge base with BASE (default
# origin/main): commits, staged and unstaged edits, and untracked files.
#
#   packages/<pkg>/**       that package and its dependents (pnpm `...{dir}`)
#   *.md outside packages/, nothing (docs; specs/dsl.md and plugins/ excepted:
#     .github/ and plugins/   tests read them)
#   .changelog/**, specs/** nothing (release-note fragments, specs, review images)
#   .github/**              nothing (CI lints workflows)
#   anything else           every suite: examples/, tests/, scripts/, grammars/,
#                           the lockfile and root configs all feed some test
#
# With no merge base (no origin/main even after a fetch), every suite runs.
set -euo pipefail

base_ref=${BASE:-origin/main}
cd "$(git rev-parse --show-toplevel)"

run_all() {
    echo "test-affected: $1: running every suite"
    pnpm -r test
}

# A runner's checkout often has no origin/main. Fetch it (offline, this
# fails quietly and every suite runs).
if [[ "$base_ref" == origin/main ]] && ! git rev-parse --verify --quiet origin/main >/dev/null; then
    git fetch --quiet origin main:refs/remotes/origin/main 2>/dev/null || true
fi

if ! base=$(git merge-base HEAD "$base_ref" 2>/dev/null); then
    run_all "no merge base with $base_ref"
    exit
fi

# --no-renames: with rename detection a moved file is listed under its new
# path only, so moving packages/foo/a.ts to docs/a.md would look docs-only.
changed=$({
    git diff --name-only --no-renames "$base"
    git ls-files --others --exclude-standard
} | sort -u)

filters=()
dirs=" "  # space-delimited; macOS bash 3.2 has no associative arrays
while IFS= read -r f; do
    [[ -z "$f" ]] && continue
    case "$f" in
        packages/*/*)
            dir=${f#packages/}
            dir="packages/${dir%%/*}"
            if [[ "$dirs" != *" $dir "* ]]; then
                dirs+="$dir "
                filters+=(--filter "...{$dir}")
            fi
            ;;
        specs/dsl.md | plugins/*)
            run_all "$f changed"
            exit
            ;;
        .github/* | .changelog/* | specs/*) ;;
        *.md) ;;
        *)
            run_all "$f changed"
            exit
            ;;
    esac
done <<<"$changed"

if [[ ${#filters[@]} -eq 0 ]]; then
    echo "test-affected: no package changed since $base_ref: no Vitest suite to run"
    exit 0
fi

echo "test-affected:$dirs(and their dependents)"
pnpm -r "${filters[@]}" test
