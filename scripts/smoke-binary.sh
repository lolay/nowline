#!/usr/bin/env bash
# Smoke-test a compiled `nowline` binary: render a minimal example to every
# supported output format and assert each artifact is non-empty, then start
# `--mcp --no-local-files` and, over stdio, read the preview resource and call
# the png tools.
#
# Extracted verbatim from .github/workflows/build.yml's inline smoke step so
# `make smoke` and CI run identical checks (the Makefile is the single source
# of truth for the command). Wrapped by `make smoke`.
#
# Inputs (environment variables; the build.yml matrix cell sets both):
#   MATRIX_TARGET  bun compile target     (e.g. bun-darwin-arm64)
#   MATRIX_SUFFIX  binary filename suffix (e.g. macos-arm64)
#   MATRIX_RUNNER  accepted for backward compatibility and ignored
#
# When run by hand (e.g. `make smoke` after `make compile TARGET=local`) the
# MATRIX_* variables are usually unset; in that case they're derived from the
# host so the locally compiled binary is exercised.
#
# Whether the binary can be executed is decided from the host (`uname`), not
# from a runner label: it runs when the target's OS matches the host's OS and
# either the arch matches or it's darwin-x64 on a darwin-arm64 host (Rosetta).
# Anything else (a linux-arm64 binary on an x64 host, etc.) prints a
# cross-target skip and exits 0. In CI every binary cell runs on a runner
# that can execute its target, so under GitHub Actions a skip is an error
# unless SMOKE_ALLOW_CROSS_TARGET=1 (see below).
#
# Runs under Git Bash on Windows: `od` and `head` come from its coreutils, and
# output paths are passed through `cygpath -m` so the Windows-native .exe
# gets a `D:/...` path it understands.

set -euo pipefail

# Host os/arch, normalized to the bun target vocabulary (darwin|linux|windows,
# x64|arm64). Unknown values pass through unchanged and just never match.
UNAME_S="$(uname -s)"
UNAME_M="$(uname -m)"
case "$UNAME_S" in
    Darwin) HOST_OS=darwin ;;
    Linux) HOST_OS=linux ;;
    # Git Bash / MSYS2 report e.g. MINGW64_NT-10.0-26100; CLANGARM64_NT-* and
    # UCRT64_NT-* follow $MSYSTEM.
    MINGW* | MSYS* | CYGWIN* | *_NT-*) HOST_OS=windows ;;
    *) HOST_OS="$UNAME_S" ;;
esac
case "$UNAME_M" in
    x86_64 | amd64) HOST_ARCH=x64 ;;
    arm64 | aarch64) HOST_ARCH=arm64 ;;
    *) HOST_ARCH="$UNAME_M" ;;
esac
# On Windows on Arm the MSYS2 runtime under Git Bash is still an x64 build
# running under emulation, so `uname -m` says x86_64 even on an arm64 host
# (msys2/msys2-runtime#171). The real arch shows up as an `-ARM64` suffix on
# `uname -s`, in $MSYSTEM_CARCH (set by MSYS2's /etc/profile), or in the
# Windows PROCESSOR_ARCHITEW6432 / PROCESSOR_ARCHITECTURE variables.
if [[ "$HOST_OS" == windows && "$HOST_ARCH" == x64 ]]; then
    if [[ "$UNAME_S" == *-ARM64 || "$UNAME_S" == *-arm64 || "${MSYSTEM_CARCH:-}" == aarch64 ||
        "${PROCESSOR_ARCHITEW6432:-${PROCESSOR_ARCHITECTURE:-}}" == ARM64 ]]; then
        HOST_ARCH=arm64
    fi
fi

# Local default: when not running under the build.yml matrix, derive the
# MATRIX_* pair from the host so `make smoke` exercises the binary that
# `make compile TARGET=local` just produced for this platform.
if [[ -z "${MATRIX_SUFFIX:-}" ]]; then
    case "$HOST_OS-$HOST_ARCH" in
        darwin-arm64)  MATRIX_TARGET=bun-darwin-arm64;  MATRIX_SUFFIX=macos-arm64 ;;
        darwin-x64)    MATRIX_TARGET=bun-darwin-x64;    MATRIX_SUFFIX=macos-x64 ;;
        linux-x64)     MATRIX_TARGET=bun-linux-x64;     MATRIX_SUFFIX=linux-x64 ;;
        linux-arm64)   MATRIX_TARGET=bun-linux-arm64;   MATRIX_SUFFIX=linux-arm64 ;;
        windows-x64)   MATRIX_TARGET=bun-windows-x64;   MATRIX_SUFFIX=windows-x64.exe ;;
        windows-arm64) MATRIX_TARGET=bun-windows-arm64; MATRIX_SUFFIX=windows-arm64.exe ;;
        *) echo "smoke: cannot derive host target for $(uname -s)-$(uname -m); set MATRIX_TARGET/MATRIX_SUFFIX" >&2; exit 2 ;;
    esac
fi
: "${MATRIX_TARGET:?set MATRIX_TARGET}" "${MATRIX_SUFFIX:?set MATRIX_SUFFIX}"

# bun-<os>-<arch>[-<variant>] -> os, arch (variant such as -baseline ignored).
target="${MATRIX_TARGET#bun-}"
TARGET_OS="${target%%-*}"
target="${target#*-}"
TARGET_ARCH="${target%%-*}"

if [[ "$TARGET_OS" == "$HOST_OS" && "$TARGET_ARCH" == "$HOST_ARCH" ]]; then
    : # native
elif [[ "$TARGET_OS" == darwin && "$TARGET_ARCH" == x64 && "$HOST_OS-$HOST_ARCH" == darwin-arm64 ]]; then
    : # Rosetta 2 runs darwin-x64 on Apple Silicon
else
    msg="cross-target binary ($TARGET_OS-$TARGET_ARCH on a $HOST_OS-$HOST_ARCH host; uname: $UNAME_S $UNAME_M)"
    # Every build.yml binary cell runs on a runner that can execute its own
    # target, so a skip under GitHub Actions means host detection or the
    # matrix is wrong, and a shipped binary would go unexecuted. Fail loudly
    # instead. Set SMOKE_ALLOW_CROSS_TARGET=1 on a cell that deliberately
    # cross-compiles.
    if [[ "${GITHUB_ACTIONS:-}" == true && "${SMOKE_ALLOW_CROSS_TARGET:-}" != 1 ]]; then
        echo "smoke: $msg under GitHub Actions; every binary cell must run on a host that can execute it (set SMOKE_ALLOW_CROSS_TARGET=1 to allow)" >&2
        exit 1
    fi
    echo "$msg; skipping execution smoke"
    exit 0
fi

BIN="packages/cli/dist-bin/nowline-${MATRIX_SUFFIX}"
EXAMPLE=examples/minimal.nowline
OUT_DIR="${RUNNER_TEMP:-${TMPDIR:-/tmp}}"
# Git Bash: turn `D:\a\_temp` or `/tmp` into `D:/a/_temp` / `C:/...`, which
# both bash and the Windows-native binary accept.
if command -v cygpath >/dev/null 2>&1; then
    OUT_DIR="$(cygpath -m "$OUT_DIR")"
fi
OUT="${OUT_DIR%/}/minimal"

echo "smoke: executing $BIN ($TARGET_OS-$TARGET_ARCH on a $HOST_OS-$HOST_ARCH host)"
chmod +x "$BIN"
"$BIN" --version
"$BIN" "$EXAMPLE" -o - > "$OUT.svg"
head -c 4 "$OUT.svg" | grep -q "<svg"
"$BIN" "$EXAMPLE" -f png --headless -o "$OUT.png"
head -c 4 "$OUT.png" | od -An -c | grep -q 'P   N   G'
"$BIN" "$EXAMPLE" -f pdf --headless -o "$OUT.pdf"
"$BIN" "$EXAMPLE" -f html -o "$OUT.html"
"$BIN" "$EXAMPLE" -f mermaid -o "$OUT.md"
"$BIN" "$EXAMPLE" -f xlsx -o "$OUT.xlsx"
"$BIN" "$EXAMPLE" -f pptx -o "$OUT.pptx"
"$BIN" "$EXAMPLE" -f msproj -o "$OUT.xml"
for ext in svg png pdf html md xlsx pptx xml; do
    test -s "$OUT.$ext" || { echo "empty: $OUT.$ext" >&2; exit 1; }
done
# MCP over stdio, as the hosted server runs it (`--mcp --no-local-files`): the
# handshake, a read of the in-chat preview resource (stored brotli-compressed
# and decoded on first read, lolay/nowline#363), then the three calls that
# rasterize with resvg's wasm: `render_roadmap` and `export_roadmap` as png,
# and `render_roadmap` with `review:true`. Vitest runs on Node, so only this
# sees Bun's zlib and a wasm that lives in the binary's virtual filesystem.
MCP_SOURCE="$(sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' "$EXAMPLE" | awk '{printf "%s\\n", $0}')"
printf '%s\n' \
    '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"smoke","version":"0"}}}' \
    '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
    '{"jsonrpc":"2.0","id":2,"method":"resources/read","params":{"uri":"ui://nowline/preview-v2"}}' \
    "{\"jsonrpc\":\"2.0\",\"id\":3,\"method\":\"tools/call\",\"params\":{\"name\":\"render_roadmap\",\"arguments\":{\"source\":\"$MCP_SOURCE\",\"format\":\"png\",\"preview\":false}}}" \
    "{\"jsonrpc\":\"2.0\",\"id\":4,\"method\":\"tools/call\",\"params\":{\"name\":\"export_roadmap\",\"arguments\":{\"source\":\"$MCP_SOURCE\",\"format\":\"png\"}}}" \
    "{\"jsonrpc\":\"2.0\",\"id\":5,\"method\":\"tools/call\",\"params\":{\"name\":\"render_roadmap\",\"arguments\":{\"source\":\"$MCP_SOURCE\",\"review\":true,\"preview\":false}}}" \
    > "$OUT.mcp.in"
# The server exits when stdin closes, abandoning calls still in flight, so
# stdin stays open until the three tool answers are in (or 30 s pass). Then it
# closes and the server must exit on its own. Bound that too (macOS has no
# `timeout`), so a server that hangs fails this step instead of the job.
: > "$OUT.mcp.jsonl"
{
    cat "$OUT.mcp.in"
    for _ in $(seq 1 60); do
        [[ "$(grep -cE '"jsonrpc":"2.0","id":[345]}$' "$OUT.mcp.jsonl" || true)" -ge 3 ]] && break
        sleep 0.5
    done
} | "$BIN" --mcp --no-local-files > "$OUT.mcp.jsonl" &
mcp_pid=$!
for _ in $(seq 1 60); do
    kill -0 "$mcp_pid" 2>/dev/null || break
    sleep 0.5
done
if kill -0 "$mcp_pid" 2>/dev/null; then
    kill "$mcp_pid"
    echo "mcp: server still running 30 s after stdin closed" >&2
    exit 1
fi
wait "$mcp_pid"
grep -q '"id":1' "$OUT.mcp.jsonl" || { echo "mcp: no initialize response" >&2; cat "$OUT.mcp.jsonl" >&2; exit 1; }
grep -q '<!doctype html>' "$OUT.mcp.jsonl" || { echo "mcp: preview resource missing" >&2; head -c 2000 "$OUT.mcp.jsonl" >&2; exit 1; }
# A tool answer counts when it is not an error and carries a PNG image block:
# `iVBORw0KGgo` is the base64 of the PNG signature, so an empty or mislabelled
# image fails too.
mcp_png_ok() {
    local id="$1" label="$2" line
    line="$(grep -m1 -E "\"jsonrpc\":\"2.0\",\"id\":$id}\$" "$OUT.mcp.jsonl" || true)"
    if [[ -z "$line" ]] || [[ "$line" == *'"isError":true'* ]] || [[ "$line" == *'"error":{'* ]] ||
        [[ "$line" != *'"mimeType":"image/png"'* ]] || [[ "$line" != *'"data":"iVBORw0KGgo'* ]]; then
        echo "mcp: $label did not return a png image" >&2
        printf '%s\n' "$line" | head -c 2000 >&2
        echo >&2
        exit 1
    fi
}
mcp_png_ok 3 "render_roadmap format:png"
mcp_png_ok 4 "export_roadmap format:png"
mcp_png_ok 5 "render_roadmap review:true"
echo "smoke: ok ($BIN)"
