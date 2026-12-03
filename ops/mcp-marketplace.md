# nowline (OSS) — MCP marketplace runbook

Operator runbook for `@nowline/mcp` marketplace distribution: the public MCP registry (`io.nowline/nowline`), the Claude Desktop `.mcpb` bundle, and the Gemini CLI extension gallery. Automated steps live in [`.github/workflows/publish-mcp.yml`](../.github/workflows/publish-mcp.yml); this doc covers one-time setup and the channels CI cannot drive.

> Conventions: shell snippets are zsh / bash compatible. Registry publish commands are sourced from the Makefile (`make publish-mcp-registry`) — do not invoke `mcp-publisher` directly except during initial credential verification.

## What CI automates on every release

| Step | Workflow | Notes |
|------|----------|-------|
| npm `@nowline/mcp` | `release.yml` → `publish` (npm cell) | Same loop as all `@nowline/*` packages |
| Build `nowline.mcpb` | `release.yml` → `build` (`pack-mcp-mcpb` cell) | `make pack-mcpb` |
| Attach `.mcpb` to GitHub Release | `publish-mcp.yml` | After npm is live |
| MCP registry `io.nowline/nowline` | `publish-mcp.yml` (last step) | DNS domain auth via `MCP_PRIVATE_KEY` |
| Grok Build Marketplace + VS Code MCP gallery | — | Registry-sourced; no separate action once registry entry is live |
| Agent plugin (`plugins/nowline/`) | `release.yml` → `cut-release` | The version sync in the release commit is the release; the repo is its own marketplace, so there is no publish step |
| Gemini CLI extension gallery | — | Crawler-sourced; no separate action once `gemini-extension.json` is in the repo and the `gemini-cli-extension` GitHub topic is set (one-time, see below) |
| Tracking issue for manual channels | `publish-mcp.yml` | Labels `maintainer-only` + `release-ops` |

Manual-only channels (no public submission API):

- Claude Desktop Extensions directory (`.mcpb` upload)

Each release opens a tracking issue linking here so these steps do not silently fall behind. The issue links the release notes the submissions ask for: `nowline-vX.Y.Z-release-notes.md`, attached to the GitHub Release by the same job.

## One-time: MCP registry credentials

The registry is in **preview** ([MCP Registry](https://modelcontextprotocol.io/registry)). There is no web portal account — domain control is the identity. Nowline uses **DNS TXT-record domain auth** on `nowline.io` so the branded id stays `io.nowline/nowline` (OIDC `io.github.lolay/*` is rejected for this estate).

### 1. Generate an Ed25519 keypair

```bash
openssl genpkey -algorithm Ed25519 -out mcp-registry-key.pem
chmod 600 mcp-registry-key.pem
```

Extract the **public** key for DNS (base64, 32 raw bytes):

```bash
openssl pkey -in mcp-registry-key.pem -pubout -outform DER | tail -c 32 | base64
```

Extract the **private** key as 64-character hex for CI:

```bash
openssl pkey -in mcp-registry-key.pem -noout -text \
  | grep -A3 'priv:' | tail -n +2 | tr -d ' :\n'
```

Store `mcp-registry-key.pem` in your password manager. The hex private key goes into GitHub Actions only.

### 2. Publish the DNS TXT record

Add a TXT record on the `nowline.io` zone (exact host depends on your DNS provider — typically `@` or `nowline.io`):

```text
v=MCPv1; k=ed25519; p=<PUBLIC_KEY_BASE64>
```

This is **not** a repo file — it respects the OSS boundary (no `nowline-site` PR). DNS auth grants `io.nowline/*` subdomains. The live record is Terraform-managed in [`lolay/nowline-infra`](https://github.com/lolay/nowline-infra): `stacks/platform/variables.tf` (`nowline_io_mcp_registry_ed25519_pubkey`) → apex TXT via `stacks/site/prod/dns.tf`. See [`nowline-infra/ops/dns.md`](https://github.com/lolay/nowline-infra/blob/main/ops/dns.md).

Allow DNS propagation (minutes to hours) before verifying.

### 3. Add the GitHub Actions secret

On `lolay/nowline` → **Settings → Secrets and variables → Actions**:

| Secret | Value |
|--------|-------|
| `MCP_PRIVATE_KEY` | 64-character hex private key from step 1 |

Also ensure the **`release-ops`** label exists on the repo (used by `publish-mcp.yml` tracking issues alongside `maintainer-only`). Create once if missing:

```bash
gh label create release-ops -R lolay/nowline \
  --description "Release-time maintainer checklist (MCP marketplace, etc.)" \
  --color "C5DEF5"
```

### 4. Verify login locally (optional)

```bash
brew install mcp-publisher   # or see registry CLI docs
export MCP_PRIVATE_KEY='<hex-private-key>'
cd packages/mcp
mcp-publisher login dns --domain nowline.io --private-key "$MCP_PRIVATE_KEY"
mcp-publisher validate
```

Ensure `package.json` includes `"mcpName": "io.nowline/nowline"` and `server.json` `name` matches.

## First registry publish

Once DNS + `MCP_PRIVATE_KEY` exist, the **first** publish is not special — it uses the same automation as every release:

1. **Preferred:** cut a release via the `Release` workflow (tag push runs `publish-mcp` automatically after `build` + `publish` are green).
2. **Re-run / credential test:** dispatch [Publish MCP (standalone)](../.github/workflows/publish-mcp-standalone.yml) with the semver version (no `v` prefix).

Standalone re-runs are safe: npm attach and registry publish are idempotent for the same version.

## Claude Desktop Extensions (manual)

No public submission API — maintainers submit each release by hand until Anthropic offers automation.

1. Open the GitHub Release for the tag (e.g. `v0.6.0`).
2. Download **`nowline.mcpb`** (attached by `publish-mcp.yml`, or built locally with `make pack-mcpb`).
3. Submit to the [Claude Desktop Extensions directory](https://claude.com/docs/connectors/building/mcpb) per their current process.
4. First publish may require review (hours to days); updates to the same publisher id are usually faster.

Manifest id: `name: nowline` (bare — see [`specs/releasing.md`](../specs/releasing.md) § MCP publishing artifacts).

## Gemini CLI extension gallery (automated after one-time setup)

The [Gemini CLI extension gallery](https://geminicli.com/extensions/browse/) auto-crawls GitHub daily — no form submission, no email. The manifest [`gemini-extension.json`](../gemini-extension.json) at the repo root is already committed. The only one-time step is tagging the repository so the crawler can find it.

### One-time: add the GitHub topic

On `lolay/nowline` → **About** (gear icon on the repo homepage) → **Topics** → add `gemini-cli-extension`.

That's all. The crawler indexes tagged repos daily; the extension will appear in the gallery once it passes validation (usually within 24 hours of the topic being added). Updates are picked up automatically from GitHub Releases — no manual action per release.

### Keeping the manifest in sync

`gemini-extension.json` uses `@nowline/mcp@latest`, so the server it launches tracks npm on its own. Its `version` field is synced at the release cut with the other MCP metadata (`scripts/sync-mcp-metadata.mjs`). If the package name or invocation ever changes, update the manifest in the same PR, along with the plugin's `.mcp.json` and `mcp.json` under `plugins/nowline/`.

## Re-running MCP publish only

When a non-MCP publish cell failed but the release is otherwise green:

1. Go to **Actions → Publish MCP (standalone) → Run workflow**.
2. Enter the semver version (e.g. `0.6.0`).
3. Confirm the run: npm live check → `.mcpb` attach → registry publish → release-notes attach and tracking issue.

Dispatching from `main` is fine for any version: the reusable workflow checks out the `v<version>` tag, so the registry entry is stamped from that release's `packages/mcp/package.json`, not main's.

The reusable workflow downloads `nowline.mcpb` from the build artifact when present, otherwise from the GitHub Release asset. There is no rebuild fallback: if both are missing, re-run the `pack-mcp-mcpb` cell of the tag's `Release` run first.

## Related docs

- Release pipeline: [`specs/releasing.md`](../specs/releasing.md) § MCP publishing artifacts
- Harness matrix: [`specs/mcp.md`](../specs/mcp.md) § Harness coverage
- Per-channel ids: [`specs/cli-distribution.md`](../specs/cli-distribution.md) § MCP server distribution
- Milestone: [`specs/milestones.md`](../specs/milestones.md) § m4.9
