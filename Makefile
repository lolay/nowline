# nowline monorepo Makefile
#
# The single source of truth for build / test / lint / package / publish
# command strings. Humans, local agents, cloud agents, and CI all run the
# same verbs — CI workflows call `make <target>` so a green `make ci`
# locally means the same checks CI runs (see Makefile.md for the full
# narrative reference and the workflow -> target map).
#
# Conventions (shared across every nowline-* repo):
#   - `.DEFAULT_GOAL := help`; bare `make` prints the grouped target list.
#   - Self-documenting: a `## comment` after a target shows up in `make help`;
#     a `##@ Section` line renders as a header (section-aware awk, so help
#     can never drift from the targets).
#   - Verb names are the standard set (`format`, not `fmt`).
#   - Remote-mutating targets (publish-*) sit under `##@ Danger` and refuse
#     to run without an action-specific CONFIRM_* variable (see the confirm
#     macro). CI sets that variable inline in the release/deploy workflow.
#
# Recipes are tab-indented (a Make requirement) regardless of the repo's
# space-based editor config. Recipes run under bash (SHELL below) so
# `[[ ... ]]` and `set -o pipefail` behave the same on Linux, macOS, and
# Git Bash on Windows.

SHELL := bash

.DEFAULT_GOAL := help

.PHONY: help init build build-fast test perf lint format typecheck ci ci-platform pre-commit pre-push test-affected bundle-size-affected doctor clean \
        gallery gallery-collect gallery-publish gallery-serve gallery-e2e \
        lint-workflows lint-man bundle-size gh-runs-list gh-runs-watch gh-runs-status \
        determinism determinism-browser determinism-update pptx-preview mcp-app-e2e mcp-inspector-smoke mcp-claude-e2e \
        compile smoke smoke-action deb pack vsix pack-mcpb install-mcp-publisher bump snapshot-version release-changelog release-commit release-notes \
        changelog-check changelog-preview release-check audit \
        publish-npm publish-vscode publish-mcp-registry

# Overridable inputs for the package / guarded targets. The release and
# deploy workflows pass these in; the defaults serve a manual local run:
#   VSIX                  the .vsix to publish (CI passes the downloaded artifact path)
VSIX ?= packages/vscode-extension/dist/nowline-vscode.vsix
NPM_DIST_TAG ?= latest
#   NPM_PROVENANCE        npm publish flag that signs a provenance statement; it needs the CI
#                         OIDC token (`id-token: write`), so a manual run outside CI sets it empty
NPM_PROVENANCE ?= --provenance

# mcp-publisher, the MCP registry's publish CLI, is installed by
# `make install-mcp-publisher` from a pinned release and checked against the
# SHA-256 below (the linux/amd64 tarball; the release's own checksums file
# agrees). To bump: set the version, then copy the new hash from the release's
# registry_<version>_checksums.txt. Renovate does not touch either.
MCP_PUBLISHER_VERSION ?= 1.8.9
MCP_PUBLISHER_SHA256 ?= 4d527ca8f1ced0394c962dc925c2a4a4addef441cbefd62501c875e9481823a8
MCP_PUBLISHER_DIR ?= $(HOME)/.local/bin

# Local review gallery (make gallery). GALLERY_DIR holds the raw build history
# (data/), the latest collected build (raw/) and the generated site (site/).
GALLERY_DIR ?= .gallery
GALLERY_KEEP ?= 100
GALLERY_KEEP_PR ?= 10
GALLERY_PORT ?= 8080
# gallery-publish only (the review gallery workflow passes these):
#   GALLERY_TRUST     --pr <n> or --trusted-main, from the triggering run
#   GALLERY_REPO      owner/name the build must come from
#   GALLERY_SHA       the commit the triggering run built (a PR's head sha)
#   GALLERY_OPEN_PRS  comma-separated open PR numbers; other PR lines are dropped
GALLERY_TRUST ?=
GALLERY_REPO ?=
GALLERY_SHA ?=
GALLERY_OPEN_PRS ?=

# The review gallery's scripts are plain Node, outside the pnpm workspace,
# so their node:test specs run beside the Vitest suites.
SCRIPT_TESTS := node --test "scripts/gallery/test/*.test.mjs" "scripts/test/*.test.mjs"

# $(call confirm,VAR,what-this-touches)
#
# Friction guard for any target that pushes to a remote. Refuses to run
# unless $(VAR) is set, printing what the target would touch and how to
# proceed. CI sets the variable inline in the release/deploy workflow; a
# human or agent reaching for `make publish-*` by hand hits the guard.
confirm = @if [ -z "$($(1))" ]; then \
  printf 'Refusing to run "make %s": %s\nThis pushes to a remote. Re-run with %s=1 (CI sets this in the release/deploy workflow).\n' "$@" "$(2)" "$(1)"; \
  exit 1; \
fi

# MODE selects triage.yaml profile (default | release | ci | lint).
MODE ?= default

# STRICT=1 makes triage warnings fail (triage --strict). CI's triage job runs
# that way on the .nvmrc pin; local runs stay lenient so the Node 22 floor passes.
STRICT ?=

# Maximum recent runs to fetch for gh-runs-list / gh-runs-watch / gh-runs-status.
GH_LIMIT ?= 50

##@ Develop

help: ## Show this help
	@awk 'BEGIN {FS = ":.*##"} /^[a-zA-Z0-9_.-]+:.*?##/ {printf "  \033[36m%-14s\033[0m %s\n", $$1, $$2} /^##@/ {printf "\n\033[1m%s\033[0m\n", substr($$0,5)}' $(MAKEFILE_LIST)

init: ## Install workspace dependencies from the frozen lockfile
	pnpm install --frozen-lockfile

build: ## Build every package and render examples/ + tests/ to SVG
	pnpm build

build-fast: ## Build every package but skip rendering examples/ + tests/ (inner dev loop)
	NOWLINE_SKIP_RENDER=1 pnpm build

lint: ## Static check: biome lint + format-drift + import organization (no writes), then action flag parity
	pnpm check
	node packages/nowline-action/scripts/check-flag-parity.mjs

format: ## Auto-fix formatting, lint, and import order (biome check --write)
	pnpm check:fix

typecheck: ## Type-check packages that opt in (needs a prior build: resolves sibling dist/ types)
	pnpm typecheck

test: build ## Run every package's Vitest suite and the script tests (build first: CLI integration tests spawn dist/)
	pnpm -r test
	$(SCRIPT_TESTS)

# The wall-clock budget for layout and render, run on its own: under `pnpm -r
# test` the packages' suites share the cores, and every sample of a 12 ms
# layout has taken over 100 ms on a CI runner. Run after the suites, nothing
# else competes. It catches a gross constant-factor slowdown; the deterministic
# work-count gate in the layout suite (layout-work.test.ts) catches repeated
# work on every cell. Needs a prior build.
perf: ## Wall-clock layout and render budget, run alone (needs a prior build)
	pnpm --filter @nowline/integration-tests exec vitest run --config vitest.perf.config.ts

# Prerequisite order matters (make runs them left to right). `typecheck` must
# follow `build`: packages like @nowline/browser resolve sibling @nowline/*
# types from built dist/ and fail with TS2307 on a fresh clone. `lint` stays
# first so the cheapest failure surfaces fastest. `typecheck` doesn't
# hard-depend on `build` so a standalone run on a built tree skips the rebuild;
# within one `make ci`, `build` still runs once even though `test` needs it too.
# `perf` comes last so its timings run with the suites finished.
ci: lint build typecheck test perf ## Run the full gate (what CI's canonical cell runs)

pre-commit: ci ## Run the full local gate (alias of ci)

# The gate an agent (or anyone) runs before each push. CI runs the full `ci`
# and `ci-platform` on every push anyway, so this keeps only what fails a
# push cheaply: lint (the formatting drift CI used to catch after the fact),
# the build, typecheck, and the Vitest suites of the packages the branch
# changed plus their dependents. It skips the examples/ + tests/ render and
# the suites of untouched packages; scripts/test-affected.sh falls back to
# every suite when a change outside packages/ could feed a test. The embed
# bundle-size gate runs only when a package the embed bundles (or the
# lockfile) changed: it escaped to CI once (m4.21) when pre-push skipped it.
pre-push: lint build-fast typecheck test-affected bundle-size-affected ## Fast gate before each push: lint, build-fast, typecheck, tests of changed packages + dependents, embed bundle size if it could change
	$(SCRIPT_TESTS)

test-affected: build-fast ## Vitest suites of packages changed since origin/main (BASE=<ref>) and their dependents
	bash scripts/test-affected.sh

bundle-size-affected: build-fast ## Embed bundle-size gate, when a package the embed bundles changed since origin/main (BASE=<ref>)
	EMBED_PACKAGES="$(EMBED_PACKAGES)" bash scripts/bundle-size-affected.sh

# Slim gate for the non-canonical CI cells (ubuntu/node 22, macOS, Windows).
# Only the ubuntu/node 26 cell runs the full `ci`. Lint (Biome, native),
# typecheck (TypeScript 7, native), and the SVG render have never behaved
# differently by OS or Node version; every platform bug so far was a Windows
# path bug that Vitest caught. So these cells build (no render) and run
# Vitest. The recipe calls `pnpm -r test` itself instead of depending on
# `test`, whose `build` prerequisite would re-run the full build + render.
ci-platform: build-fast ## Slim CI gate for the OS/Node cells: build-fast + Vitest (no lint, typecheck, or render)
	pnpm -r test
	$(SCRIPT_TESTS)

# Needs the registry, so it stays out of `ci` (and `pre-commit`, which must
# work offline): CI runs it as its own step in the canonical Linux cell.
# Advisories accepted with a reason live under `audit:` in pnpm-workspace.yaml.
audit: ## Fail on a high or critical advisory in the production dependency tree (needs network)
	pnpm audit --prod --audit-level high

gallery: build ## Add this tree's renders to the local review gallery (.gallery/site): compare each example and test against its baseline build
	@$(MAKE) --no-print-directory gallery-collect
	node scripts/gallery/publish.mjs --trusted-local --data $(GALLERY_DIR)/data --raw $(GALLERY_DIR)/raw --site $(GALLERY_DIR)/site --keep $(GALLERY_KEEP) --keep-pr $(GALLERY_KEEP_PR)

gallery-collect: ## Snapshot the already-rendered examples and tests into .gallery/raw (no build first; reads GALLERY_* PR facts in CI)
	node scripts/gallery/collect.mjs $(GALLERY_DIR)/raw

gallery-publish: ## CI: add $(GALLERY_DIR)/raw to the history in $(GALLERY_DIR)/data and regenerate $(GALLERY_DIR)/site (GALLERY_TRUST, GALLERY_REPO, GALLERY_SHA, GALLERY_OPEN_PRS)
	@[ -n "$(GALLERY_TRUST)" ] || { echo 'gallery-publish: set GALLERY_TRUST to --pr <n> or --trusted-main' >&2; exit 2; }
	node scripts/gallery/publish.mjs $(GALLERY_TRUST) $(if $(GALLERY_REPO),--repo "$(GALLERY_REPO)") $(if $(GALLERY_SHA),--sha "$(GALLERY_SHA)") --open-prs "$(GALLERY_OPEN_PRS)" --data $(GALLERY_DIR)/data --raw $(GALLERY_DIR)/raw --site $(GALLERY_DIR)/site --keep $(GALLERY_KEEP) --keep-pr $(GALLERY_KEEP_PR)

gallery-serve: ## Serve the local review gallery over http on every interface (phone/iPad on the same network)
	node scripts/gallery/serve.mjs $(GALLERY_DIR)/site $(GALLERY_PORT)

# pptx-preview: the deck as LibreOffice draws it, for a reviewer. soffice gets
# its own profile directory so it neither waits on nor disturbs a LibreOffice
# that is already open, and `--now` pins the date line like the review images.
PPTX_PREVIEW_DIR ?= .scratch/pptx-preview
NOW ?= 2026-01-05

pptx-preview: ## [dev] Render a .nowline file to pptx, then to PNG with soffice --headless (FILE=<path>, optional NOW=<date>, PPTX_PREVIEW_DIR=<dir>; needs a prior build and LibreOffice)
	@[ -n "$(FILE)" ] || { printf 'pptx-preview: set FILE=<path to a .nowline file>\n' >&2; exit 2; }
	@command -v soffice >/dev/null 2>&1 || { printf 'soffice not found - install LibreOffice (apt-get install libreoffice-impress, brew install --cask libreoffice)\n' >&2; exit 1; }
	@[ -f packages/cli/dist/index.js ] || { printf 'pptx-preview: packages/cli/dist/index.js is missing - run make build-fast first\n' >&2; exit 1; }
	mkdir -p "$(PPTX_PREVIEW_DIR)"
	node packages/cli/dist/index.js "$(FILE)" -f pptx --now "$(NOW)" -o "$(PPTX_PREVIEW_DIR)/$(basename $(notdir $(FILE))).pptx"
	soffice -env:UserInstallation="file://$(abspath $(PPTX_PREVIEW_DIR))/.profile" --headless --convert-to png --outdir "$(PPTX_PREVIEW_DIR)" "$(PPTX_PREVIEW_DIR)/$(basename $(notdir $(FILE))).pptx"
	@printf 'pptx-preview: %s/%s.pptx and %s/%s.png\n' "$(PPTX_PREVIEW_DIR)" "$(basename $(notdir $(FILE)))" "$(PPTX_PREVIEW_DIR)" "$(basename $(notdir $(FILE)))"

doctor: ## Check required tools for this repo (read-only). MODE=default|release|ci|lint STRICT=1
	@command -v triage >/dev/null 2>&1 || { printf 'triage not found - install: brew install lolay/tap/triage\n' >&2; exit 1; }
	@triage --profile $(MODE)$(if $(filter 1,$(STRICT)), --strict)

clean: ## Remove build, binary, and package artifacts (keeps node_modules)
	rm -rf dist-bin dist-deb dist-pack dist-action dist-mcpb packages/*/dist packages/*/dist-* packages/*/tsconfig.tsbuildinfo

# actionlint runs shellcheck over every `run:` script only when shellcheck is
# on PATH, and skips that silently otherwise. CI's ubuntu runners have it, so
# without it a local run passes what CI rejects. Require it here.
lint-workflows: ## actionlint the GitHub Actions workflows (needs actionlint + shellcheck on PATH)
	@command -v shellcheck >/dev/null 2>&1 || { printf 'shellcheck not found: actionlint would skip the run: script checks CI does. Install: brew install shellcheck (or apt-get install shellcheck)\n' >&2; exit 1; }
	pnpm lint:workflows

# mandoc's lint has no per-message suppression, so filter the two warnings
# every translated page raises by design: its first section is the localized
# NOM, not NAME. Kept out of `ci` like lint-workflows: Windows has no mandoc,
# and lint output depends only on the page text, so one Linux job covers it.
MAN_PAGES := $(wildcard packages/cli/man/nowline.[1-9] packages/cli/man/*/nowline.[1-9])
MAN_LINT_EXPECTED := /man/[^/]+/nowline\.[1-9]:[0-9]+:[0-9]+: WARNING: (first section is not "NAME"|description line outside NAME section)

lint-man: ## mandoc -T lint every man page, warnings included (needs mandoc on PATH)
	@command -v mandoc >/dev/null 2>&1 || { printf 'mandoc not found - install: apt-get install mandoc (ships with macOS)\n' >&2; exit 1; }
	@out=$$(mandoc -T lint -W warning $(MAN_PAGES) 2>&1 | grep -vE '$(MAN_LINT_EXPECTED)'); \
	if [ -n "$$out" ]; then printf '%s\n' "$$out" >&2; exit 1; fi; \
	printf 'mandoc lint clean: %s\n' "$(MAN_PAGES)"

# The packages the embed bundles: what `bundle-size` builds, and what
# `bundle-size-affected` (part of pre-push) watches for changes.
EMBED_PACKAGES := core share-link layout renderer browser embed

bundle-size: ## Build the embed graph and run the CDN bundle-size + node:* leak gate
	pnpm -r $(addprefix --filter @nowline/,$(EMBED_PACKAGES)) run build
	pnpm --filter @nowline/embed check-size --print-attribution

##@ Determinism

# Cross-surface export-determinism gate (specs/export-determinism.md § Enforcement).
# Asserts byte-identity across the compiled CLI binary, the kernel in Node, and
# the kernel in a headless browser. Run by the dedicated `determinism` CI job,
# NOT by `make ci` — it needs a compiled binary (Bun) and a browser (Playwright),
# which the multi-OS unit-test matrix deliberately does not provision.

determinism: ## Determinism gate: compiled-CLI + kernel-in-Node legs (needs `make compile TARGET=local`)
	pnpm --filter @nowline/integration-tests exec vitest run --config vitest.determinism.config.ts

determinism-browser: ## Determinism gate: kernel-in-headless-browser leg (needs `playwright install chromium`)
	pnpm --filter @nowline/integration-tests exec playwright install chromium
	pnpm --filter @nowline/integration-tests exec vitest run --config vitest.browser.config.ts

determinism-update: ## [danger] Regenerate determinism goldens (Node then browser) — deliberate, on a toolchain bump
	UPDATE_DETERMINISM_GOLDENS=1 pnpm --filter @nowline/integration-tests exec vitest run --config vitest.determinism.config.ts
	pnpm --filter @nowline/integration-tests exec playwright install chromium
	UPDATE_DETERMINISM_GOLDENS=1 pnpm --filter @nowline/integration-tests exec vitest run --config vitest.browser.config.ts

mcp-app-e2e: ## MCP Apps preview leg: render the widget in a Claude-like sandboxed iframe (needs a browser; not in `make ci`)
	pnpm --filter @nowline/mcp build
	pnpm --filter @nowline/integration-tests exec playwright install chromium
	pnpm --filter @nowline/integration-tests exec vitest run --config vitest.mcp-app.config.ts

gallery-e2e: ## Review gallery browser leg: drive gallery.js over a fixture site (needs a browser, or NOWLINE_E2E_CHROMIUM; not in `make ci`)
	if [ -z "$$NOWLINE_E2E_CHROMIUM" ]; then pnpm --filter @nowline/integration-tests exec playwright install chromium; fi
	pnpm --filter @nowline/integration-tests exec vitest run --config vitest.review-gallery.config.ts

mcp-inspector-smoke: ## MCP Inspector CLI smoke: cross-process stdio tools/list + validate + render + skills/list --verify (not in `make ci`)
	pnpm --filter @nowline/mcp build
	node packages/mcp/scripts/inspector-smoke.mjs

mcp-claude-e2e: ## Gated real-Claude headless leg (needs ANTHROPIC_API_KEY + `claude` on PATH; skips when unset)
	pnpm --filter @nowline/mcp build
	node packages/mcp/scripts/mcp-claude-e2e.mjs

##@ GitHub

gh-runs-list: ## List this repo's in-flight Actions runs (status != completed)
	@out=$$(gh run list --limit $(GH_LIMIT) \
	  --json status,workflowName,headBranch,event,url \
	  --jq '.[] | select(.status != "completed") | "  \(.status)\t\(.workflowName)\t\(.headBranch)\t\(.event)\t\(.url)"' 2>&1) \
	  || { printf '  \033[33m⚠\033[0m gh run list failed (auth? run `gh auth login`)\n'; exit 0; }; \
	if [ -z "$$out" ]; then printf '  \033[2mno active runs\033[0m\n'; \
	else printf '%s\n' "$$out" | column -t -s "$$(printf '\t')"; fi

gh-runs-watch: ## Watch this repo's in-flight Actions runs until each completes
	@ids=$$(gh run list --limit $(GH_LIMIT) --json status,databaseId \
	  --jq '.[] | select(.status != "completed") | .databaseId' 2>/dev/null); \
	if [ -z "$$ids" ]; then printf '  \033[2mno active runs\033[0m\n'; exit 0; fi; \
	for id in $$ids; do \
	  gh run watch "$$id" --compact || printf '  \033[33m⚠\033[0m watch failed for run %s\n' "$$id"; \
	done

gh-runs-status: ## Show pass/fail of the last completed run per workflow
	@out=$$(gh run list --limit $(GH_LIMIT) \
	  --json conclusion,workflowName,headBranch,url,status,updatedAt \
	  --jq '[.[] | select(.status == "completed")] | group_by(.workflowName) | map(sort_by(.updatedAt) | last) | sort_by(.updatedAt) | .[] | (now - (.updatedAt | fromdateiso8601)) as $$age | "\(.conclusion)\t\(.workflowName)\t\(.headBranch)\t\(.url)\t\($$age | floor)"' \
	  2>&1) \
	  || { printf '  \033[33m⚠\033[0m gh run list failed (auth? run `gh auth login`)\n'; exit 0; }; \
	if [ -z "$$out" ]; then printf '  \033[2mno completed runs\033[0m\n'; exit 0; fi; \
	esc=$$(printf '\033'); \
	printf '%s\n' "$$out" | while IFS=$$'\t' read -r conclusion name branch url age_secs; do \
	  if [ "$$conclusion" = "success" ]; then mark="ok"; \
	  elif [ "$$conclusion" = "skipped" ] || [ "$$conclusion" = "neutral" ]; then mark="skip"; \
	  else mark="fail"; fi; \
	  if [ "$$age_secs" -lt 60 ]; then age="$${age_secs}s"; \
	  elif [ "$$age_secs" -lt 3600 ]; then age="$$((age_secs / 60))m"; \
	  elif [ "$$age_secs" -lt 86400 ]; then age="$$((age_secs / 3600))h"; \
	  else age="$$((age_secs / 86400))d"; fi; \
	  printf '%s\t%s\t%s\t%s\t%s\n' "$$mark" "$$name" "$$branch" "$$age" "$$url"; \
	done | column -t -s "$$(printf '\t')" \
	| sed -e "s/^ok  /$${esc}[32m✓$${esc}[0m   /" \
	      -e "s/^skip/$${esc}[2m-$${esc}[0m   /" \
	      -e "s/^fail/$${esc}[31m✗$${esc}[0m   /" \
	      -e 's/^/  /'

##@ Release

compile: ## [pkg] Compile standalone CLI binaries (TARGET=bun-<os>-<arch>|local, omit for all; needs Bun + a prior build)
	cd packages/cli && node scripts/compile.mjs $(if $(TARGET),--target=$(TARGET))

smoke: ## [pkg] Smoke-test a compiled binary across every export format (MATRIX_* env or host-derived)
	bash scripts/smoke-binary.sh

smoke-action: ## [pkg] Run the bundled GitHub Action (node dist/index.cjs) in file and markdown mode against the built CLI (needs a prior build)
	node packages/nowline-action/scripts/smoke-action.mjs

deb: ## [pkg] Build a .deb wrapping the compiled binary (ARCH=amd64|arm64)
	@set -euo pipefail; \
	arch="$(ARCH)"; \
	case "$$arch" in \
	  amd64) suffix=linux-x64 ;; \
	  arm64) suffix=linux-arm64 ;; \
	  *) echo "make deb: ARCH must be amd64 or arm64 (got '$$arch')" >&2; exit 2 ;; \
	esac; \
	version=$$(node -p "require('./packages/cli/package.json').version"); \
	bash scripts/build-deb.sh "$$arch" "packages/cli/dist-bin/nowline-$$suffix" "$$version"

pack: ## [pkg] Pack the publishable @nowline/* npm tarballs into dist-pack/ (dependency order)
	@set -euo pipefail; \
	mkdir -p dist-pack; \
	dest="$(CURDIR)/dist-pack"; \
	for pkg in \
	    packages/core packages/share-link packages/layout packages/renderer packages/browser \
	    packages/embed packages/preview-shell packages/preview packages/lsp packages/lsp-worker \
	    packages/export-core packages/export-png packages/export-pdf \
	    packages/export-html packages/export-mermaid packages/export-xlsx \
	    packages/export-msproj packages/export-pptx packages/export packages/config packages/mcp packages/cli; do \
	  (cd "$$pkg" && pnpm pack --pack-destination "$$dest"); \
	done; \
	ls -la dist-pack

vsix: ## [pkg] Package the VS Code / Cursor extension into a .vsix
	cd packages/vscode-extension && pnpm package

pack-mcpb: ## [pkg] Pack the @nowline/mcp Claude Desktop bundle into dist-mcpb/nowline.mcpb
	@set -euo pipefail; \
	node scripts/sync-mcp-metadata.mjs --check >/dev/null; \
	rm -rf dist-mcpb/staging dist-mcpb/nowline.mcpb; \
	pnpm --filter "@nowline/mcp..." build; \
	node packages/mcp/scripts/bundle-server.mjs; \
	node packages/mcp/scripts/verify-mcpb-staging.mjs; \
	cd "$(CURDIR)/dist-mcpb/staging" && node dist/index.js --version >/dev/null && \
	"$(CURDIR)/node_modules/.bin/mcpb" pack . ../nowline.mcpb; \
	test -s "$(CURDIR)/dist-mcpb/nowline.mcpb"; \
	test "$$(stat -f%z "$(CURDIR)/dist-mcpb/nowline.mcpb" 2>/dev/null || stat -c%s "$(CURDIR)/dist-mcpb/nowline.mcpb")" -le 31457280; \
	rm -rf "$(CURDIR)/dist-mcpb/staging"; \
	ls -la "$(CURDIR)/dist-mcpb/nowline.mcpb"

install-mcp-publisher: ## [pkg] Install the pinned mcp-publisher (linux/amd64) into MCP_PUBLISHER_DIR, SHA-256 checked
	@set -euo pipefail; \
	test "$$(uname -s)-$$(uname -m)" = "Linux-x86_64" || { echo "install-mcp-publisher is pinned for linux/amd64; install mcp-publisher $(MCP_PUBLISHER_VERSION) yourself on this platform" >&2; exit 1; }; \
	tmp=$$(mktemp -d); trap 'rm -rf "$$tmp"' EXIT; \
	curl -fsSL --retry 3 -o "$$tmp/mcp-publisher.tar.gz" "https://github.com/modelcontextprotocol/registry/releases/download/v$(MCP_PUBLISHER_VERSION)/mcp-publisher_linux_amd64.tar.gz"; \
	echo "$(MCP_PUBLISHER_SHA256)  $$tmp/mcp-publisher.tar.gz" | sha256sum --check --status || { echo "mcp-publisher $(MCP_PUBLISHER_VERSION) does not match MCP_PUBLISHER_SHA256" >&2; exit 1; }; \
	tar -xzf "$$tmp/mcp-publisher.tar.gz" -C "$$tmp" mcp-publisher; \
	mkdir -p "$(MCP_PUBLISHER_DIR)"; \
	install -m 0755 "$$tmp/mcp-publisher" "$(MCP_PUBLISHER_DIR)/mcp-publisher"; \
	"$(MCP_PUBLISHER_DIR)/mcp-publisher" --help >/dev/null; \
	echo "installed mcp-publisher $(MCP_PUBLISHER_VERSION) to $(MCP_PUBLISHER_DIR)"

bump: ## [pkg] Bump every package version (LEVEL=patch|minor|major); prints the new version
	@node .github/scripts/bump-version.mjs $(LEVEL)

snapshot-version: ## [pkg] Compute and write 0.0.0-dev.<ts>.g<sha> to every package.json; prints the version
	@node .github/scripts/snapshot-version.mjs

release-changelog: ## [pkg] Fold .changelog/ fragments into a dated [X.Y.Z] section in both CHANGELOGs (VERSION=X.Y.Z)
	@python3 scripts/changelog.py release $(VERSION)

# Runs after `bump` and `release-changelog`; fails if the commit leaves any
# tracked file dirty. scripts/test/release-cut.test.mjs dry-runs all three.
release-commit: ## [pkg] Commit the bump and changelog promotion as `release vX.Y.Z` (VERSION=X.Y.Z)
	@bash .github/scripts/release-commit.sh $(VERSION)

# LINK_BASE turns the section's relative links into absolute ones; release.yml
# passes the tag's blob URL so ./specs/ links work on the release page.
release-notes: ## [pkg] Print the root CHANGELOG's [X.Y.Z] section body for a release page (VERSION=X.Y.Z, LINK_BASE=<url>)
	@python3 scripts/changelog.py notes $(VERSION) $(if $(LINK_BASE),--link-base $(LINK_BASE))

# BASE is the ref the branch is diffed against (CI passes the PR base SHA);
# REQUIRE=1 also fails when the branch adds no fragment. Without BASE it only
# validates the fragment files.
changelog-check: ## [pkg] Validate .changelog/ fragments (BASE=<ref> to diff a branch, REQUIRE=1 to demand one)
	@python3 scripts/changelog.py check $(if $(BASE),--base $(BASE)) $(if $(REQUIRE),--require)

changelog-preview: ## [pkg] Print the section each CHANGELOG would gain at the next release
	@python3 scripts/changelog.py preview

# Read-only: run on main (or a release/v* line branch) before dispatching the
# Release workflow. Prints PASS/FAIL/SKIP per check, then facts and the
# dispatch command as text; it dispatches nothing. LEVEL only fills in that
# command. Logic lives in the script so Makefile.md and releasing.md share one
# source; scripts/test/release-check.test.mjs covers it.
release-check: ## [pkg] Pre-flight a release, read-only: branch, doctor, changelog, CI, secrets, then the notes (LEVEL=patch|minor|major fills in the dispatch command)
	@node scripts/release-check.mjs $(if $(LEVEL),--level $(LEVEL))

##@ Danger

publish-npm: ## [danger] Publish the @nowline/* tarballs in dist-pack/ to npmjs.com
	$(call confirm,CONFIRM_PUBLISH,Publishes @nowline/* to npmjs.com)
	@set -euo pipefail; \
	for pkg in nowline-core nowline-share-link nowline-layout nowline-renderer nowline-browser nowline-embed nowline-preview-shell nowline-preview nowline-lsp nowline-lsp-worker nowline-export-core nowline-export-png nowline-export-pdf nowline-export-html nowline-export-mermaid nowline-export-xlsx nowline-export-msproj nowline-export-pptx nowline-export nowline-config nowline-mcp nowline-cli; do \
	  tarball=$$(find dist-pack -maxdepth 1 -name "$${pkg}-[0-9]*.tgz" -print -quit); \
	  test -n "$$tarball" || { echo "missing tarball for $${pkg}" >&2; exit 1; }; \
	  echo "publishing $$tarball"; \
	  npm publish "./$$tarball" --access public --tag $(NPM_DIST_TAG) $(NPM_PROVENANCE); \
	done

publish-vscode: ## [danger] Publish the VS Code extension to the VS Code Marketplace + Open VSX
	$(call confirm,CONFIRM_PUBLISH,Publishes nowline-vscode to the VS Code Marketplace and Open VSX)
	pnpm --filter vscode-nowline exec vsce publish --packagePath "$(abspath $(VSIX))"
	pnpm --filter vscode-nowline exec ovsx publish "$(abspath $(VSIX))"

publish-mcp-registry: ## [danger] Publish io.nowline/nowline to the public MCP registry (needs MCP_PRIVATE_KEY)
	$(call confirm,CONFIRM_PUBLISH,Publishes io.nowline/nowline to the MCP registry)
	@set -euo pipefail; \
	test -n "$${MCP_PRIVATE_KEY:-}" || { echo "MCP_PRIVATE_KEY is required" >&2; exit 1; }; \
	node scripts/sync-mcp-metadata.mjs >/dev/null; \
	cd packages/mcp && mcp-publisher login dns --domain nowline.io --private-key "$$MCP_PRIVATE_KEY" && mcp-publisher publish
