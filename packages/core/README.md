# @nowline/core

Parser, typed AST, and validator for the [Nowline](../../) DSL. Pure TypeScript, built on [Langium](https://langium.org/), no DOM or Node-specific APIs in the hot path. This package is the foundation everything else in the toolchain (`@nowline/layout`, `@nowline/renderer`, `@nowline/cli`, `@nowline/lsp`) is built against.

## Install

```bash
pnpm add @nowline/core
```

## Usage

### Parse and validate from a file

```ts
import { createNowlineServices, resolveIncludes } from '@nowline/core';
import { URI } from 'langium';
import { readFile } from 'node:fs/promises';

const { shared, Nowline } = createNowlineServices();
const text = await readFile('roadmap.nowline', 'utf-8');
const doc = shared.workspace.LangiumDocumentFactory.fromString(
  text,
  URI.file('/absolute/path/to/roadmap.nowline'),
);
await shared.workspace.DocumentBuilder.build([doc], { validation: true });

const ast = doc.parseResult.value;          // typed AST root: NowlineFile
const parserErrors = doc.parseResult.parserErrors;
const diagnostics = doc.diagnostics ?? [];  // validation errors/warnings

const resolved = await resolveIncludes(ast, '/absolute/path/to/roadmap.nowline', {
  services: Nowline,
});

resolved.config.styles;        // Map<string, StyleDeclaration>
resolved.content.swimlanes;    // Map<string, SwimlaneDeclaration>
resolved.content.waves;        // Map<string, WaveDeclaration> | undefined (set when a file declares waves)
resolved.content.isolatedRegions;
resolved.diagnostics;          // Array<ResolveDiagnostic>
```

### Item breaks

An `item` with `break` lines carries them in the AST as `ItemDeclaration.breaks` (`BreakDeclaration[]`), and in the JSON as a `breaks` array that is omitted when empty, so a file without breaks serializes exactly as before. In the schedule (`scheduleRoadmap` from `@nowline/layout`), `ScheduledItem.start`, `end` and `days` stay the first start, last end and total work; an item with a real gap also carries `stretches` (`start`, `end`, `days`, `wave?` for each run of work). An item with breaks carries `breakWindows` whenever some break opens a pause (one entry per break: the pause's `start`, the first working day the item does not work, `end`, `days` and `overStart`, true for a pause that only delays the item's start, or `undefined` for a break that collapses), and, in a roadmap with waves, `waves` (the waves its scheduled work is in). `breaksOf` and `breakStatus` are exported from `@nowline/core`.

### Parse from in-memory text

For embedding in editors or one-shot validation against a string:

```ts
import { createNowlineServices } from '@nowline/core';
import { URI } from 'langium';

const { shared } = createNowlineServices();
const doc = shared.workspace.LangiumDocumentFactory.fromString(
  text,
  URI.parse('memory:///roadmap.nowline'),
);
await shared.workspace.DocumentBuilder.build([doc], { validation: true });

const ast = doc.parseResult.value;
```

## What's included

- **Grammar**: `src/language/nowline.langium` (Langium, indentation-aware).
- **AST**: generated into `src/generated/ast.ts` — use `isItemDeclaration`, `isSwimlaneDeclaration`, etc. as type guards.
- **Validator**: 32 validation rules covering file structure, identifiers, property values, include semantics, parallel/group constraints, and more.
- **Include resolver**: multi-file resolution with merge/ignore/isolate modes, circular-include detection, diamond deduplication.

## `@nowline/core/internal`

The `./internal` subpath holds helpers that the other `@nowline/*` packages share, such as the one walk over a roadmap's declarations (`ast-walk`) and the property and ISO date helpers (`props`). It is **unstable** and meant for other `@nowline/*` packages only: every package versions in lock-step, so a change here ships with its callers. Don't depend on it from outside this repo. Anything you need from it that is missing from the supported API is worth an issue.

```ts
import { declarations, trackNodes } from '@nowline/core/internal';
```

## Regenerate AST

After editing the grammar, regenerate:

```bash
pnpm run langium:generate
```

## Test

```bash
pnpm test           # one-shot
pnpm test:watch     # watch mode
```

## License

Apache 2.0.
