# Native (Rust/Go) Nowline kernel: feasibility

Status: research, 2026-12-04. No decision to build; if resumed, start with m1 below.

## Question

Can we offer a `nowline` built in Go or Rust for macOS, Linux and Windows,
alongside the Bun-compiled one, kept in sync by externalized parity tests, so
the CLI and the Go API get something smaller and faster? And can that native
build also run in the browser (WASM)?

## Short answer

Feasible, and Rust, not Go. But two parallel implementations kept in sync by
tests is the expensive version of this. The kernel is ~42k lines of TS
(core 13.3k, layout 22.7k, renderer 5.6k) and layout is still moving every
milestone, so every DSL or layout change would be built twice, forever. If we
go native, the Rust kernel should become the one kernel: native CLI and API,
WASM for browser, VS Code, embed and MCP, with the TS packages as thin
wrappers. The conformance corpus is the migration harness, not a permanent
sync mechanism.

## Measured today (linux-x64, installed nowline 0.13.0)

| | Bun binary | Notes |
|---|---|---|
| Binary size | 103.5 MB | spec ceilings 80 to 130 MB per target; Bun runtime is ~92% of it |
| `--version` | 0.27 s, 70 MB RSS | pure startup |
| SVG, `examples/minimal` | 0.45 s, 93 MB | |
| SVG, `examples/long` (229 lines) | 0.47 s, 114 MB | startup dominates |
| PNG, `examples/minimal` (7968x827) | 1.61 s, 173 MB | resvg-wasm |
| PNG, `examples/long` (4440x20913) | 14.7 s, 865 MB | resvg-wasm |
| Native resvg 0.50 on the same SVGs | 0.34 s / 5.1 s | no fonts loaded, so text skipped; an upper bound on the speedup |

Expected Rust native: 8 to 15 MB binary (resvg, PDF, XLSX, embedded DejaVu),
single-digit ms startup, SVG render in tens of ms. The win is ~10x on size,
~50x on startup, and 2.9x to 4.7x on PNG as measured. That PNG range
skipped native font loading, so treat it as a ceiling.

## Rust over Go

- PNG: resvg (what we already run, as WASM) is a Rust crate. Go has no
  rasterizer of that quality; the Go route would embed resvg-wasm via wazero
  and keep today's PNG speed.
- PDF: svg2pdf/krilla (Rust, from Typst) covers SVG to PDF. Go has nothing
  equivalent.
- XLSX: rust_xlsxwriter is mature. Go's excelize is too, so a wash.
- WASM: Rust to wasm32 is first-class (wasm-bindgen, no GC, small output).
  Go WASM starts at ~2 MB and TinyGo can't take a codebase this size
  comfortably.
- The Go API still gets it in-process without cgo: compile the Rust kernel
  to WASM and run it in Go with wazero (pure Go). Or keep the subprocess,
  which now costs ms instead of ~300 ms.

## Parity: what can be byte-identical and what can't

Byte-identical across TS and Rust (with care): `json`, `svg`, `html`,
`mermaid`, `msproj`, diagnostics (codes, messages, ranges), printer output.

Not byte-identical, only per-implementation deterministic: `pdf` (pdfkit vs
svg2pdf), `xlsx` (exceljs vs rust_xlsxwriter), `png` if Rust uses native
resvg instead of the WASM build. These need structural or pixel-tolerance
comparison. This collides with `specs/export-determinism.md` ("same bytes on
every surface"): if the API moves to the Rust binary while the web app stays
on TS, a PDF from the API and one from the web app differ. A single Rust
kernel (native plus WASM) avoids this; a parallel one doesn't.

Traps already visible in the code, each a byte-diff waiting to happen:

- `estimateTextWidth` uses `text.length` (UTF-16 code units). Rust must count
  `encode_utf16()`, not bytes or chars, or emoji titles wrap differently.
- `fmt()` in `renderer/src/svg/xml.ts` uses `Math.round`, which rounds half
  toward +infinity. Rust `f64::round` rounds half away from zero, so
  `-2.5` gives `-2` in JS and `-3` in Rust. Number-to-string must match JS's
  shortest round-trip, including exponent thresholds.
- Axis month labels use `Intl` `toLocaleString`; timezone validation uses
  `Intl.DateTimeFormat`. Rust needs ICU4X (size) or a hand table for the four
  shipped locales, plus jiff or chrono-tz.
- JS `Map`/object insertion order: use `IndexMap`, never `HashMap`.
- `\s` and other regex classes: check Unicode semantics per call site.

## Externalizing the tests

Of ~4,000 Vitest cases, most test TS internals and don't carry over. What
does carry over is anything driven by `.nowline` source with an observable
output:

- 26 integration snapshots and ~80 `examples/` and `tests/` fixtures.
- 78 of 105 layout test files build from DSL source, so they can be mined
  into corpus cases.
- The JSON AST (`core/src/convert/schema.ts`) and the `NL.E####` diagnostic
  codes are already public contracts.

Proposed shape: `conformance/<case>/input.nowline` plus expected
`ast.json`, `diagnostics.json`, `layout.json` (geometry, so layout diffs are
caught before SVG), and the text-format outputs. TS generates the goldens;
both implementations run the corpus in CI. Target 1,000+ cases before the
Rust kernel ships anywhere.

## The LSP is the hard part

The editor surface is Langium (parser, scoping, references, completion,
hover). A Rust kernel either keeps Langium for the editor, which means two
parsers and validators that must agree on every diagnostic, or ports the LSP
too (tower-lsp natively, or the kernel as WASM in the extension host with a
TS LSP shell on top). The grammar is small (278 lines); the validation and
include resolution around it is ~10k lines.

## Browser via WASM

Yes. But in the browser WASM is bigger, not smaller: the embed IIFE is
~195 KB gzipped under a 200 KB budget, and a Rust kernel (parser, layout,
SVG) would likely land at 300 to 700 KB gzipped. Faster on large files,
heavier on first load. Where it pays off is one kernel everywhere.

## Options

1. Parallel Rust kernel kept in sync by the corpus (as asked). Fastest to a
   first native binary. Permanent 1.5 to 2x tax on DSL and layout work, and
   surfaces disagree whenever the corpus misses a case.
2. Rust becomes the single kernel, migrated behind the corpus: native CLI
   and API first, then WASM for browser, embed, MCP and VS Code, then the LSP,
   then retire the TS kernel. Most up-front work; the only option with one
   implementation at the end. Recommended if we go native.
3. Stay TS and take the cheap wins: the API runs `nowline` as a long-lived
   process (MCP or a serve mode) instead of a subprocess per call, which
   removes the 300 ms startup; size stays at ~100 MB.

## Rough effort for option 2

Mostly agent-driven, with the corpus as the oracle and a human reviewing:

| Milestone | Scope |
|---|---|
| m1 | Conformance corpus and harness, goldens from TS, CI job (needs no Rust) |
| m2 | Rust parser, AST, JSON, printer, diagnostics to corpus parity |
| m3 | Layout to geometry parity (the long pole: 22.7k lines) |
| m4 | SVG renderer and text exporters to byte parity; PNG, PDF, XLSX |
| m5 | Native CLI, release matrix (6 targets), Homebrew/.deb switch |
| m6 | WASM build; browser, embed, MCP and VS Code on it |
| m7 | LSP on the Rust kernel; retire the TS kernel |

m1 is worth doing regardless: it hardens the current byte-stable gate.

## Decisions (2026-12-04, Owner)

These scope a future native implementation only. Until one ships,
[`export-determinism.md`](./export-determinism.md) stays the contract for
today's surfaces, byte-identity included; shipping a native build would
amend it in the same change.

- The API runs on Cloud Run with scale to zero. Fast startup is desirable,
  not required. In-process rendering is not needed.
- Parity between a native implementation and the TS one would mean visually
  the same output and the same errors and warnings. PDF, PNG and XLSX bytes
  could differ between the two implementations.

Parity contract this implies for the corpus:

| Output | Check |
|---|---|
| Diagnostics | identical: code, severity, range, message, per locale |
| AST JSON, printer | byte-identical |
| Layout geometry | identical within a small epsilon (this is "visually the same") |
| SVG, HTML, Mermaid, MS Project XML | byte-identical, no normalization |
| PNG | pixel diff under a threshold |
| PDF, XLSX | structural compare (pages, text runs, cells, styles) |

## Recommendation after the decisions

The relaxed contract removes the export-determinism conflict, so a parallel
Rust build is no longer blocked by PDF/XLSX/PNG. It doesn't remove the
double maintenance of parsing, validation and layout, which is where the
cost is. And with startup not a hard requirement, the API alone doesn't
justify the port.

1. Now: m1, the conformance corpus with the contract above. Useful whether
   or not we go native.
2. Now, if the API's cold start bothers anyone: keep the Bun binary and
   measure first. On a warm instance a long-lived `nowline` process removes
   the ~300 ms per call; the cold start pays it once.
3. Then: a time-boxed m2 spike (Rust parser, AST JSON and diagnostics to
   corpus parity). It measures the real porting rate and the conformance
   friction on the smallest piece, and decides between options 1 and 2, or
   stopping, on evidence.

Still open: freeze or slow layout feature work during m3? Porting a moving
target is where either native option slips.
