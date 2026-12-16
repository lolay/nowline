#!/usr/bin/env bash
# Run the embed bundle-size gate (packages/embed/scripts/check-size.mjs) when
# a branch changed what goes into the embed bundle: a package the embed
# bundles, or the lockfile (a dependency bump such as Langium's). `make
# pre-push` calls this after `build-fast`, which already built the bundle;
# otherwise it skips, and CI runs `make bundle-size` on every PR.
#
# EMBED_PACKAGES (set by the Makefile from the list `make bundle-size` builds)
# names the directories under packages/. The change set is the one
# scripts/test-affected.sh reads (lib/changed-files.sh); with no merge base,
# the gate runs.
set -euo pipefail

base_ref=${BASE:-origin/main}
embed_packages=${EMBED_PACKAGES:?set EMBED_PACKAGES to the packages the embed bundles}
# shellcheck source=lib/changed-files.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib/changed-files.sh"
cd "$(git rev-parse --show-toplevel)"

run_gate() {
    echo "bundle-size-affected: $1: running the embed bundle-size gate"
    pnpm --filter @nowline/embed check-size
}

if ! changed=$(changed_files); then
    run_gate "no merge base with $base_ref"
    exit
fi

while IFS= read -r f; do
    case "$f" in
        pnpm-lock.yaml)
            run_gate "$f changed"
            exit
            ;;
        packages/*/*)
            dir=${f#packages/}
            dir=${dir%%/*}
            for pkg in $embed_packages; do
                if [[ "$dir" == "$pkg" ]]; then
                    run_gate "packages/$dir changed"
                    exit
                fi
            done
            ;;
    esac
done <<<"$changed"

echo "bundle-size-affected: no package the embed bundles changed since $base_ref: skipping the bundle-size gate"
