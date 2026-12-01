import * as path from 'node:path';
import {
    createNowlineServices,
    type NowlineFile,
    type NowlineServices,
    type ResolveResult,
    resolveIncludes,
} from '@nowline/core';
import { URI } from 'langium';

let cached:
    | { shared: ReturnType<typeof createNowlineServices>['shared']; Nowline: NowlineServices }
    | undefined;

export function getServices() {
    if (!cached) {
        cached = createNowlineServices();
    }
    return cached;
}

let counter = 0;

export async function parseAndResolve(
    input: string,
    filePath = '/virtual/test.nowline',
    readFile?: (abs: string) => Promise<string>,
): Promise<{ file: NowlineFile; resolved: ResolveResult }> {
    const { shared, Nowline } = getServices();
    const uri = URI.parse(`memory:///test-${++counter}.nowline`);
    const docFactory = shared.workspace.LangiumDocumentFactory;
    const doc = docFactory.fromString<NowlineFile>(input, uri);
    await shared.workspace.DocumentBuilder.build([doc], { validation: true });
    const file = doc.parseResult.value;
    const resolved = await resolveIncludes(file, filePath, {
        services: Nowline,
        readFile,
    });
    return { file, resolved };
}

/**
 * Resolve `main` out of an in-memory file set, includes and all. Keys use `/`
 * and sit under `/root`, so the same fixtures work on Windows.
 */
export async function parseAndResolveFiles(
    files: Record<string, string>,
    main = 'main.nowline',
): Promise<{ file: NowlineFile; resolved: ResolveResult }> {
    const readFile = async (abs: string): Promise<string> => {
        const rel = path.relative('/root', abs).split(path.sep).join('/');
        if (!(rel in files)) throw new Error(`File not found: ${rel}`);
        return files[rel];
    };
    return parseAndResolve(files[main], path.resolve('/root', main), readFile);
}

/**
 * Two waves on a business calendar drawn with `non-working:show`, where the
 * first closes on a Friday: A chains `S_b` to the wave's exclusive end (the
 * Saturday), while C's `S_b` is a point, the Monday after the weekend. No
 * breaks involved (found with tests/break-stress.nowline's pause at a whole
 * number of weeks).
 */
export const WEEKEND_BOUNDARY = `nowline v1

config

default roadmap non-working:show

roadmap wk "wk" start:2026-01-05 scale:1w calendar:business

wave a "A"
wave b "B"

swimlane s "S"
  item x "X" duration:10w wave:a
  item y "Y" duration:2w wave:b
`;

/** `WEEKEND_BOUNDARY` with a third wave that has no member, after the Friday close. */
export const WEEKEND_BOUNDARY_EMPTY_WAVE = WEEKEND_BOUNDARY.replace(
    'wave b "B"\n',
    'wave b "B"\nwave c "C"\n',
).replace('wave:b', 'wave:a');

/** An empty first wave on a roadmap that starts on a Saturday, business calendar, `show`. */
export const NON_WORKING_START_EMPTY_FIRST_WAVE = `nowline v1

config

default roadmap non-working:show

roadmap wk "wk" start:2026-01-03 scale:1w calendar:business

wave a "A"
wave b "B"

swimlane s "S"
  item y "Y" duration:2w wave:b
`;

/** `WEEKEND_BOUNDARY` where the second wave's only member has zero duration. */
export const WEEKEND_BOUNDARY_ZERO_DURATION = WEEKEND_BOUNDARY.replace(
    'duration:2w wave:b',
    'duration:0d wave:b',
);
