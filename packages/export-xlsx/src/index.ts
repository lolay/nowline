// XLSX exporter — multi-sheet workbook via ExcelJS.
//
// Spec: specs/handoffs/m2c.md § 7 + specs/rendering.md § XLSX Export.
// Decisions:
//   - Resolution 5 (working-day duration): the "Duration" cell is a NUMBER
//     of working days; an extra "Duration (text)" column preserves the
//     original DSL literal. Excel can SUM and filter the numeric column
//     without a custom formatter. The number is engine C's `days` under the
//     file's calendar (sizes, `capacity:`, `q` included), so it matches the
//     chart; the Roadmap sheet's "Calendar" row names that calendar.
//   - Resolution 8 (deterministic ExcelJS): pin a single ExcelJS version in
//     `package.json`. Any zip-level non-determinism is patched at write time
//     by re-emitting the package's content streams in deterministic order.
//
// Determinism contract:
//   - workbook.created = `inputs.today` (UTC midnight) — never `new Date()`
//     in default code path.
//   - Sheet 1 ("Roadmap") "Generated" cell takes the same `today`.
//   - Style ids and column orders are explicit so ExcelJS's id allocator
//     emits the same numbers across runs.
//   - JSZip (used by ExcelJS to pack the .xlsx archive) stamps every entry
//     with `new Date()` by default; we rewrite all per-entry `last mod
//     time/date` fields to `generated` after `writeBuffer()` so two
//     consecutive calls with identical inputs produce byte-identical
//     output. See `zip-normalize.ts` for the patcher.

import type {
    AnchorDeclaration,
    FootnoteDeclaration,
    GroupBlock,
    GroupContent,
    ItemDeclaration,
    LabelDeclaration,
    MilestoneDeclaration,
    NowlineFile,
    ParallelBlock,
    PersonDeclaration,
    SizeDeclaration,
    StatusDeclaration,
    SwimlaneContent,
    SwimlaneDeclaration,
    TeamDeclaration,
    WaveDeclaration,
    WavePlan,
} from '@nowline/core';
import { breaksOf } from '@nowline/core';
import type { DefaultLines, ExportInputs, PropertyHost } from '@nowline/export-core';
import {
    descriptionText,
    displayLabel,
    getProp,
    getProps,
    roadmapTitle,
    withDefaults,
} from '@nowline/export-core';
import { type ResolvedCalendar, type RoadmapSchedule, scheduleRoadmap } from '@nowline/layout';
import ExcelJS from 'exceljs';

import { durationLiteralToText } from './duration.js';
import { normalizeZipTimestamps } from './zip-normalize.js';

export interface XlsxOptions {
    /** Override the workbook author / Roadmap-sheet "Author" cell. */
    author?: string;
    /** Override the "Generated" timestamp; defaults to `inputs.today`. */
    generated?: Date;
}

export async function exportXlsx(
    inputs: ExportInputs,
    options: XlsxOptions = {},
): Promise<Uint8Array> {
    const wb = new ExcelJS.Workbook();
    const today = options.generated ?? inputs.today ?? new Date(Date.UTC(2026, 0, 5));
    const generated = new Date(
        Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()),
    );
    wb.creator = options.author ?? inferAuthor(inputs.ast) ?? 'nowline';
    wb.lastModifiedBy = wb.creator;
    wb.created = generated;
    wb.modified = generated;
    wb.title = roadmapTitle(inputs.ast.roadmapDecl ?? undefined);

    const schedule =
        inputs.schedule ?? scheduleRoadmap(inputs.ast, inputs.resolved, { today: inputs.today });
    // Undefined when the roadmap declares no waves: the Wave column and the
    // Waves sheet are then omitted (specs/waves.md §10).
    const wavePlan = schedule.plan;
    // The `default <entity>` lines apply to the rows of the entities that
    // don't set the key themselves (specs/dsl.md § Defaults).
    const defaults = inputs.resolved.config.defaults;

    buildRoadmapSheet(wb, inputs, schedule.calendar, generated);
    const itemNodes = buildItemsSheet(wb, inputs.ast, schedule, wavePlan, defaults);

    const hasMilestones = inputs.ast.roadmapEntries.some((e) => e.$type === 'MilestoneDeclaration');
    if (hasMilestones) {
        buildMilestonesSheet(wb, inputs.ast, schedule, defaults);
    }

    const hasAnchors = inputs.ast.roadmapEntries.some((e) => e.$type === 'AnchorDeclaration');
    if (hasAnchors) {
        buildAnchorsSheet(wb, inputs.ast, schedule, defaults);
    }

    const hasPeopleOrTeams = inputs.ast.roadmapEntries.some(
        (e) => e.$type === 'PersonDeclaration' || e.$type === 'TeamDeclaration',
    );
    if (hasPeopleOrTeams) {
        buildPeopleAndTeamsSheet(wb, inputs.ast);
    }

    if (wavePlan) {
        buildWavesSheet(wb, wavePlan, schedule);
    }

    // Sheets added after Waves go after it, so the indices of the earlier
    // sheets never change. Each appears only when its entities exist.
    const lanes = inputs.ast.roadmapEntries.filter(
        (e): e is SwimlaneDeclaration => e.$type === 'SwimlaneDeclaration',
    );
    if (lanes.length > 0) {
        buildContainersSheet(wb, lanes, defaults);
    }

    const footnotes = inputs.ast.roadmapEntries.filter(
        (e): e is FootnoteDeclaration => e.$type === 'FootnoteDeclaration',
    );
    if (footnotes.length > 0) {
        buildFootnotesSheet(wb, footnotes, defaults);
    }

    const vocabulary = inputs.ast.roadmapEntries.filter(
        (e): e is LabelDeclaration | SizeDeclaration | StatusDeclaration =>
            e.$type === 'LabelDeclaration' ||
            e.$type === 'SizeDeclaration' ||
            e.$type === 'StatusDeclaration',
    );
    if (vocabulary.length > 0) {
        buildVocabularySheet(wb, vocabulary);
    }

    // Last of all, so every other sheet keeps its index; only with a break.
    const broken = itemNodes.filter((item) => breaksOf(item).length > 0);
    if (broken.length > 0) {
        buildBreaksSheet(wb, broken, schedule);
    }

    const buf = (await wb.xlsx.writeBuffer()) as ArrayBuffer | Buffer;
    const bytes = Buffer.isBuffer(buf)
        ? new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
        : new Uint8Array(buf);
    return normalizeZipTimestamps(bytes, generated);
}

function inferAuthor(ast: NowlineFile): string | undefined {
    const decl = ast.roadmapDecl;
    if (!decl) return undefined;
    return decl.properties.find((p) => p.key === 'author')?.value;
}

// ---------- Sheet 1: Roadmap ----------

function buildRoadmapSheet(
    wb: ExcelJS.Workbook,
    inputs: ExportInputs,
    calendar: ResolvedCalendar,
    generated: Date,
): void {
    const sheet = wb.addWorksheet('Roadmap');
    const decl = inputs.ast.roadmapDecl;
    const scale = decl ? getProp(decl, 'scale') : undefined;
    const start = decl ? getProp(decl, 'start') : undefined;

    const rows: [string, string | number | Date | undefined][] = [
        ['Roadmap', roadmapTitle(decl ?? undefined)],
        ['Author', inputs.ast.roadmapDecl ? (getProp(inputs.ast.roadmapDecl, 'author') ?? '') : ''],
        ['Scale', scale ?? ''],
        ['Start', start ?? ''],
        ['Calendar', calendarLabel(calendar)],
        ['Generated', generated],
        // Rows below Generated are appended so earlier row numbers hold.
        // `withDefaults` drops an `owner:none` or `status:none`.
        ['Owner', decl ? (getProp(withDefaults('roadmap', decl, undefined), 'owner') ?? '') : ''],
        ['Status', decl ? (getProp(withDefaults('roadmap', decl, undefined), 'status') ?? '') : ''],
        ['Link', decl ? (getProp(decl, 'link') ?? '') : ''],
        ['Description', decl ? (descriptionText(decl) ?? '') : ''],
    ];
    for (const row of rows) {
        const r = sheet.addRow(row);
        r.getCell(1).font = { bold: true };
        if (row[0] === 'Generated') r.getCell(2).numFmt = 'yyyy-mm-dd';
    }
    sheet.columns = [
        { key: 'field', width: 16 },
        { key: 'value', width: 36 },
    ];
}

/** Monday first, so a Saturday and Sunday weekend reads in week order. */
const WEEKDAY_NAMES_MONDAY_FIRST: ReadonlyArray<[number, string]> = [
    [1, 'Monday'],
    [2, 'Tuesday'],
    [3, 'Wednesday'],
    [4, 'Thursday'],
    [5, 'Friday'],
    [6, 'Saturday'],
    [0, 'Sunday'],
];

/**
 * The Calendar row: the mode, the open week's days off and the unit day
 * counts, e.g. `business (Saturday and Sunday off; 5/22/65/260 days per
 * week/month/quarter/year)`. It explains the Duration column's numbers.
 */
function calendarLabel({ config, working }: ResolvedCalendar): string {
    const off = WEEKDAY_NAMES_MONDAY_FIRST.filter(
        ([weekday]) => !working.workingWeekdays.has(weekday),
    ).map(([, name]) => name);
    const daysOff = off.length === 0 ? 'no days off' : `${joinWithAnd(off)} off`;
    const counts = [
        config.daysPerWeek,
        config.daysPerMonth,
        config.daysPerQuarter,
        config.daysPerYear,
    ].join('/');
    return `${config.mode} (${daysOff}; ${counts} days per week/month/quarter/year)`;
}

/** `a`, `a and b`, `a, b and c`. */
function joinWithAnd(words: readonly string[]): string {
    if (words.length <= 1) return words.join('');
    return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

// ---------- Sheet 2: Items ----------

const ITEM_HEADERS: ReadonlyArray<{ header: string; key: string; width: number }> = [
    { header: 'ID', key: 'id', width: 18 },
    { header: 'Title', key: 'title', width: 28 },
    { header: 'Swimlane', key: 'swimlane', width: 22 },
    { header: 'Group', key: 'group', width: 18 },
    { header: 'Parallel', key: 'parallel', width: 18 },
    { header: 'Duration', key: 'duration', width: 12 },
    { header: 'Duration (text)', key: 'durationText', width: 16 },
    { header: 'Start', key: 'start', width: 14 },
    { header: 'End (exclusive)', key: 'end', width: 16 },
    { header: 'Status', key: 'status', width: 14 },
    { header: 'Remaining', key: 'remaining', width: 12 },
    { header: 'Owner', key: 'owner', width: 14 },
    { header: 'After', key: 'after', width: 24 },
    { header: 'Before', key: 'before', width: 24 },
    { header: 'Labels', key: 'labels', width: 18 },
    { header: 'Link', key: 'link', width: 24 },
    { header: 'Description', key: 'description', width: 36 },
];

/** The Items sheet's `Wave` column, inserted after `Parallel` only when waves exist. */
const WAVE_HEADER = { header: 'Wave', key: 'wave', width: 16 } as const;

/** The item columns: `ITEM_HEADERS`, plus `Wave` after `Parallel` when the roadmap has waves. */
function itemHeaders(
    plan: WavePlan | undefined,
): Array<{ header: string; key: string; width: number }> {
    const headers = [...ITEM_HEADERS];
    if (plan) {
        const at = headers.findIndex((h) => h.key === 'parallel') + 1;
        headers.splice(at, 0, { ...WAVE_HEADER });
    }
    return headers;
}

const STATUS_FILLS: Readonly<Record<string, string>> = {
    done: 'FFC8E6C9', // green
    'in-progress': 'FFBBDEFB', // blue
    'at-risk': 'FFFFF59D', // yellow
    blocked: 'FFFFCDD2', // red
    planned: 'FFE0E0E0', // grey
};

interface ItemRow {
    /** The source item; not a column (stripped before the row is added). */
    node: ItemDeclaration;
    id: string;
    title: string;
    swimlane: string;
    group: string;
    parallel: string;
    /** The effective wave id; present only when the roadmap has waves. */
    wave?: string;
    duration: number;
    durationText: string;
    start: Date | undefined;
    end: Date | undefined;
    status: string;
    remaining: string;
    owner: string;
    after: string;
    before: string;
    labels: string;
    link: string;
    description: string;
}

function buildItemsSheet(
    wb: ExcelJS.Workbook,
    ast: NowlineFile,
    schedule: RoadmapSchedule,
    plan: WavePlan | undefined,
    defaults: DefaultLines,
): ItemDeclaration[] {
    const sheet = wb.addWorksheet('Items', {
        views: [{ state: 'frozen', xSplit: 0, ySplit: 1 }],
    });
    const headers = itemHeaders(plan);
    sheet.columns = headers;

    // Format the Start/End date columns as ISO dates.
    const startCol = sheet.getColumn('start');
    const endCol = sheet.getColumn('end');
    startCol.numFmt = 'yyyy-mm-dd';
    endCol.numFmt = 'yyyy-mm-dd';

    const rows: ItemRow[] = [];
    for (const entry of ast.roadmapEntries) {
        if (entry.$type === 'SwimlaneDeclaration') {
            collectFromSwimlane(
                entry as SwimlaneDeclaration,
                [swimlaneLabel(entry as SwimlaneDeclaration)],
                rows,
                '',
                '',
                schedule,
                defaults,
            );
        }
    }
    if (plan) {
        for (const r of rows) r.wave = waveIdOf(r.node, plan, schedule);
    }
    for (const { node: _node, ...r } of rows) sheet.addRow(r);

    // Status conditional formatting via per-row fill; ExcelJS ConditionalFormat
    // is supported but the per-row fill is simpler and equally deterministic.
    sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
        if (rowNumber === 1) return;
        const status = String(row.getCell('status').value ?? '');
        const fill = STATUS_FILLS[status];
        if (fill) {
            row.getCell('status').fill = {
                type: 'pattern',
                pattern: 'solid',
                fgColor: { argb: fill },
            };
        }
    });

    sheet.getRow(1).font = { bold: true };
    sheet.autoFilter = {
        from: { row: 1, column: 1 },
        to: { row: Math.max(rows.length + 1, 1), column: headers.length },
    };
    return rows.map((r) => r.node);
}

/**
 * Resolve the swimlane's display label for the Swimlane column.
 * Prefers the DSL id (name) for stable cross-sheet joins; falls back to
 * the title when the lane has no id.
 */
function swimlaneLabel(lane: SwimlaneDeclaration): string {
    return lane.name ?? lane.title ?? '';
}

function collectFromSwimlane(
    lane: SwimlaneDeclaration,
    breadcrumb: readonly string[],
    rows: ItemRow[],
    group: string,
    parallel: string,
    schedule: RoadmapSchedule,
    defaults: DefaultLines,
): void {
    const breadcrumbStr = breadcrumb.filter((s) => s.length > 0).join('.');
    for (const child of lane.content) {
        addSwimlaneChild(child, breadcrumbStr, group, parallel, rows, schedule, defaults);
    }
}

function addSwimlaneChild(
    child: SwimlaneContent,
    swimlane: string,
    group: string,
    parallel: string,
    rows: ItemRow[],
    schedule: RoadmapSchedule,
    defaults: DefaultLines,
): void {
    if (child.$type === 'ItemDeclaration') {
        rows.push(itemRow(child, swimlane, group, parallel, schedule, defaults));
        return;
    }
    if (child.$type === 'GroupBlock') {
        const g = child.name ?? displayLabel(child);
        for (const grandchild of (child as GroupBlock).content as GroupContent[]) {
            addGroupChild(grandchild, swimlane, g, parallel, rows, schedule, defaults);
        }
        return;
    }
    if (child.$type === 'ParallelBlock') {
        const p = child.name ?? displayLabel(child);
        for (const grandchild of (child as ParallelBlock).content) {
            if (grandchild.$type === 'ItemDeclaration') {
                rows.push(itemRow(grandchild, swimlane, group, p, schedule, defaults));
            } else if (grandchild.$type === 'GroupBlock') {
                const g = grandchild.name ?? displayLabel(grandchild);
                for (const inner of (grandchild as GroupBlock).content as GroupContent[]) {
                    addGroupChild(inner, swimlane, g, p, rows, schedule, defaults);
                }
            }
        }
    }
}

function addGroupChild(
    child: GroupContent,
    swimlane: string,
    group: string,
    parallel: string,
    rows: ItemRow[],
    schedule: RoadmapSchedule,
    defaults: DefaultLines,
): void {
    if (child.$type === 'ItemDeclaration') {
        rows.push(itemRow(child, swimlane, group, parallel, schedule, defaults));
    } else if (child.$type === 'GroupBlock') {
        const sub = child.name ?? displayLabel(child);
        const nested = group ? `${group}.${sub}` : sub;
        for (const grandchild of (child as GroupBlock).content as GroupContent[]) {
            addGroupChild(grandchild, swimlane, nested, parallel, rows, schedule, defaults);
        }
    } else if (child.$type === 'ParallelBlock') {
        const p = child.name ?? displayLabel(child);
        for (const grandchild of (child as ParallelBlock).content) {
            if (grandchild.$type === 'ItemDeclaration') {
                rows.push(itemRow(grandchild, swimlane, group, p, schedule, defaults));
            }
        }
    }
}

function itemRow(
    item: ItemDeclaration,
    swimlane: string,
    group: string,
    parallel: string,
    schedule: RoadmapSchedule,
    defaults: DefaultLines,
): ItemRow {
    const durationLiteral = getProp(item, 'duration') ?? getProp(item, 'size');
    // byNode covers anonymous items; fall back to the id map (same object, just
    // belt-and-suspenders) for named items in case the node reference differs.
    const scheduled =
        schedule.byNode.get(item) ?? (item.name ? schedule.items.get(item.name) : undefined);
    const applied = withDefaults('item', item, defaults);
    return {
        node: item,
        id: item.name ?? '',
        title: item.title ?? '',
        swimlane,
        group,
        parallel,
        duration: scheduled?.days ?? 0,
        durationText: durationLiteralToText(durationLiteral),
        start: scheduled?.start,
        end: scheduled?.end,
        status: getProp(applied, 'status') ?? '',
        remaining: getProp(item, 'remaining') ?? '',
        owner: getProp(applied, 'owner') ?? '',
        after: getProps(item, 'after').join('; '),
        before: getProps(item, 'before').join('; '),
        labels: getProps(applied, 'labels').join('; '),
        link: getProp(item, 'link') ?? '',
        description: item.description?.text ?? '',
    };
}

/**
 * The item's wave id (specs/waves.md §4.4); blank for background work. An item
 * with breaks lists the distinct waves its scheduled work is in, in order,
 * `; `-joined (specs/break.md §8): a break whose wave comes after all the work
 * adds none.
 */
function waveIdOf(item: ItemDeclaration, plan: WavePlan, schedule: RoadmapSchedule): string {
    if (breaksOf(item).length > 0) {
        const scheduled =
            schedule.byNode.get(item) ?? (item.name ? schedule.items.get(item.name) : undefined);
        return (scheduled?.waves ?? []).join('; ');
    }
    const k = plan.memberWave(item);
    return k === undefined ? '' : (plan.waves[k - 1]?.name ?? '');
}

// ---------- Sheet 3: Milestones ----------

function buildMilestonesSheet(
    wb: ExcelJS.Workbook,
    ast: NowlineFile,
    schedule: RoadmapSchedule,
    defaults: DefaultLines,
): void {
    const sheet = wb.addWorksheet('Milestones', {
        views: [{ state: 'frozen', xSplit: 0, ySplit: 1 }],
    });
    sheet.columns = [
        { header: 'ID', key: 'id', width: 18 },
        { header: 'Title', key: 'title', width: 28 },
        { header: 'Date', key: 'date', width: 14 },
        { header: 'After', key: 'after', width: 28 },
        ...METADATA_COLUMNS,
    ];
    sheet.getColumn('date').numFmt = 'yyyy-mm-dd';

    for (const entry of ast.roadmapEntries) {
        if (entry.$type === 'MilestoneDeclaration') {
            const m = entry as MilestoneDeclaration;
            // Prefer the explicit date:; fall back to the schedule-computed date.
            // milestoneByNode covers anonymous milestones; milestones map covers named ones.
            const explicitDate = getProp(m, 'date');
            const computedDate =
                schedule.milestoneByNode.get(m) ??
                (m.name ? schedule.milestones.get(m.name) : undefined);
            sheet.addRow({
                id: m.name ?? '',
                title: m.title ?? '',
                date: explicitDate ? new Date(explicitDate) : (computedDate ?? ''),
                after: getProps(m, 'after').join('; '),
                ...metadataCells(m, withDefaults('milestone', m, defaults)),
            });
        }
    }
    sheet.getRow(1).font = { bold: true };
}

// ---------- Sheet 4: Anchors ----------

function buildAnchorsSheet(
    wb: ExcelJS.Workbook,
    ast: NowlineFile,
    schedule: RoadmapSchedule,
    defaults: DefaultLines,
): void {
    const sheet = wb.addWorksheet('Anchors', {
        views: [{ state: 'frozen', xSplit: 0, ySplit: 1 }],
    });
    sheet.columns = [
        { header: 'ID', key: 'id', width: 18 },
        { header: 'Title', key: 'title', width: 28 },
        { header: 'Date', key: 'date', width: 14 },
        ...METADATA_COLUMNS,
    ];
    sheet.getColumn('date').numFmt = 'yyyy-mm-dd';

    for (const entry of ast.roadmapEntries) {
        if (entry.$type === 'AnchorDeclaration') {
            const a = entry as AnchorDeclaration;
            const explicitDate = getProp(a, 'date');
            const computedDate = a.name ? schedule.anchors.get(a.name) : undefined;
            sheet.addRow({
                id: a.name ?? '',
                title: a.title ?? '',
                date: explicitDate ? new Date(explicitDate) : (computedDate ?? ''),
                ...metadataCells(a, withDefaults('anchor', a, defaults)),
            });
        }
    }
    sheet.getRow(1).font = { bold: true };
}

// ---------- Sheet 5: People and Teams ----------

function buildPeopleAndTeamsSheet(wb: ExcelJS.Workbook, ast: NowlineFile): void {
    const sheet = wb.addWorksheet('People and Teams', {
        views: [{ state: 'frozen', xSplit: 0, ySplit: 1 }],
    });
    sheet.columns = [
        { header: 'ID', key: 'id', width: 18 },
        { header: 'Title', key: 'title', width: 28 },
        { header: 'Type', key: 'type', width: 10 },
        { header: 'Parent Team', key: 'parent', width: 18 },
        { header: 'Link', key: 'link', width: 28 },
        { header: 'Owner', key: 'owner', width: 14 },
        { header: 'Description', key: 'description', width: 36 },
    ];
    for (const entry of ast.roadmapEntries) {
        if (entry.$type === 'PersonDeclaration') {
            const p = entry as PersonDeclaration;
            sheet.addRow({
                id: p.name ?? '',
                title: p.title ?? '',
                type: 'person',
                parent: '',
                link: getProp(p, 'link') ?? '',
                owner: '',
                description: descriptionText(p) ?? '',
            });
        } else if (entry.$type === 'TeamDeclaration') {
            walkTeam(entry as TeamDeclaration, '', sheet);
        }
    }
    sheet.getRow(1).font = { bold: true };
}

function walkTeam(team: TeamDeclaration, parent: string, sheet: ExcelJS.Worksheet): void {
    sheet.addRow({
        id: team.name ?? '',
        title: team.title ?? '',
        type: 'team',
        parent,
        link: getProp(team, 'link') ?? '',
        owner: getProp(withDefaults('team', team, undefined), 'owner') ?? '',
        description: descriptionText(team) ?? '',
    });
    for (const child of team.content) {
        if (child.$type === 'TeamDeclaration') {
            walkTeam(child as TeamDeclaration, team.name ?? '', sheet);
        }
    }
}

// ---------- Sheet 6: Waves ----------

function buildWavesSheet(wb: ExcelJS.Workbook, plan: WavePlan, schedule: RoadmapSchedule): void {
    const sheet = wb.addWorksheet('Waves', {
        views: [{ state: 'frozen', xSplit: 0, ySplit: 1 }],
    });
    sheet.columns = [
        { header: 'ID', key: 'id', width: 18 },
        { header: 'Title', key: 'title', width: 28 },
        { header: 'Order', key: 'order', width: 8 },
        { header: 'Start', key: 'start', width: 14 },
        { header: 'End (exclusive)', key: 'end', width: 16 },
        { header: 'Items', key: 'items', width: 8 },
        { header: 'Held by', key: 'heldBy', width: 18 },
        { header: 'After', key: 'after', width: 24 },
        { header: 'Description', key: 'description', width: 36 },
        { header: 'Owner', key: 'owner', width: 14 },
        { header: 'Status', key: 'status', width: 14 },
        { header: 'Link', key: 'link', width: 24 },
    ];
    sheet.getColumn('start').numFmt = 'yyyy-mm-dd';
    sheet.getColumn('end').numFmt = 'yyyy-mm-dd';

    plan.waves.forEach((w: WaveDeclaration, i) => {
        const id = w.name ?? '';
        const scheduled = schedule.waves?.get(id);
        sheet.addRow({
            id,
            title: displayLabel(w),
            order: i + 1,
            start: scheduled?.start ?? '',
            end: scheduled?.end ?? '',
            items: scheduled?.memberCount ?? 0,
            heldBy: scheduled?.heldBy ?? '',
            after: getProps(w, 'after').join('; '),
            description: w.description?.text ?? '',
            owner: getProp(withDefaults('wave', w, undefined), 'owner') ?? '',
            status: getProp(withDefaults('wave', w, undefined), 'status') ?? '',
            link: getProp(w, 'link') ?? '',
        });
    });
    sheet.getRow(1).font = { bold: true };
}

// ---------- Metadata columns ----------

// Owner, status, link and description: drawn on an item bar but carried only
// as data on most other entities, so the sheets for those entities end with
// these four columns.
const METADATA_COLUMNS: Partial<ExcelJS.Column>[] = [
    { header: 'Owner', key: 'owner', width: 14 },
    { header: 'Status', key: 'status', width: 14 },
    { header: 'Link', key: 'link', width: 24 },
    { header: 'Description', key: 'description', width: 36 },
];

type MetadataHost = Parameters<typeof getProp>[0] & Parameters<typeof descriptionText>[0];

// `applied` is `host` with its default line's keys (`withDefaults`): owner
// and status can come from it, link and description cannot.
function metadataCells(host: MetadataHost, applied: PropertyHost = host): Record<string, string> {
    return {
        owner: getProp(applied, 'owner') ?? '',
        status: getProp(applied, 'status') ?? '',
        link: getProp(host, 'link') ?? '',
        description: descriptionText(host) ?? '',
    };
}

// ---------- Sheet: Swimlanes and Groups ----------

/**
 * One row per swimlane, group and parallel, in source order, each followed by
 * the groups and parallels inside it. ID and Parent are the plain id (Parent
 * falls back to the enclosing container's title); the Items sheet writes a
 * nested group as a dotted path, so the two don't always join directly.
 */
function buildContainersSheet(
    wb: ExcelJS.Workbook,
    lanes: readonly SwimlaneDeclaration[],
    defaults: DefaultLines,
): void {
    const sheet = wb.addWorksheet('Swimlanes and Groups', {
        views: [{ state: 'frozen', xSplit: 0, ySplit: 1 }],
    });
    sheet.columns = [
        { header: 'ID', key: 'id', width: 18 },
        { header: 'Title', key: 'title', width: 28 },
        { header: 'Kind', key: 'kind', width: 10 },
        { header: 'Parent', key: 'parent', width: 18 },
        ...METADATA_COLUMNS,
    ];
    const visit = (
        node: SwimlaneDeclaration | GroupBlock | ParallelBlock,
        kind: string,
        parent: string,
    ): void => {
        sheet.addRow({
            id: node.name ?? '',
            title: node.title ?? '',
            kind,
            parent,
            ...metadataCells(node, withDefaults(kind, node, defaults)),
        });
        const label = node.name ?? node.title ?? '';
        for (const child of node.content) {
            if (child.$type === 'GroupBlock') visit(child as GroupBlock, 'group', label);
            else if (child.$type === 'ParallelBlock')
                visit(child as ParallelBlock, 'parallel', label);
        }
    };
    for (const lane of lanes) visit(lane, 'swimlane', '');
    sheet.getRow(1).font = { bold: true };
}

// ---------- Sheet: Footnotes ----------

function buildFootnotesSheet(
    wb: ExcelJS.Workbook,
    footnotes: readonly FootnoteDeclaration[],
    defaults: DefaultLines,
): void {
    const sheet = wb.addWorksheet('Footnotes', {
        views: [{ state: 'frozen', xSplit: 0, ySplit: 1 }],
    });
    sheet.columns = [
        { header: 'Number', key: 'number', width: 8 },
        { header: 'ID', key: 'id', width: 18 },
        { header: 'Title', key: 'title', width: 28 },
        { header: 'On', key: 'on', width: 24 },
        { header: 'Owner', key: 'owner', width: 14 },
        { header: 'Link', key: 'link', width: 24 },
        { header: 'Description', key: 'description', width: 36 },
    ];
    // Numbered in document order, as the chart numbers the file's own
    // footnotes (specs/dsl.md § Footnote Declaration).
    footnotes.forEach((f, i) => {
        sheet.addRow({
            number: i + 1,
            id: f.name ?? '',
            title: f.title ?? '',
            on: getProps(f, 'on').join('; '),
            owner: getProp(withDefaults('footnote', f, defaults), 'owner') ?? '',
            link: getProp(f, 'link') ?? '',
            description: descriptionText(f) ?? '',
        });
    });
    sheet.getRow(1).font = { bold: true };
}

// ---------- Sheet: Labels, Sizes and Statuses ----------

function buildVocabularySheet(
    wb: ExcelJS.Workbook,
    entries: readonly (LabelDeclaration | SizeDeclaration | StatusDeclaration)[],
): void {
    const sheet = wb.addWorksheet('Labels, Sizes and Statuses', {
        views: [{ state: 'frozen', xSplit: 0, ySplit: 1 }],
    });
    sheet.columns = [
        { header: 'ID', key: 'id', width: 18 },
        { header: 'Title', key: 'title', width: 28 },
        { header: 'Kind', key: 'kind', width: 10 },
        { header: 'Effort', key: 'effort', width: 10 },
        { header: 'Link', key: 'link', width: 24 },
        { header: 'Description', key: 'description', width: 36 },
    ];
    const KIND: Record<string, string> = {
        LabelDeclaration: 'label',
        SizeDeclaration: 'size',
        StatusDeclaration: 'status',
    };
    for (const e of entries) {
        sheet.addRow({
            id: e.name ?? '',
            title: e.title ?? '',
            kind: KIND[e.$type],
            effort: getProp(e, 'effort') ?? '',
            link: getProp(e, 'link') ?? '',
            description: descriptionText(e) ?? '',
        });
    }
    sheet.getRow(1).font = { bold: true };
}

// ---------- Sheet: Breaks ----------

/**
 * One row per `break`, in item order and then break order (specs/break.md §8).
 * A break that opens a pause carries it (the first working day the item does
 * not work, the day it resumes, and the working days between), including one
 * that only delays the item's start; one that collapses, or fails validation,
 * is `yes` with the dates blank.
 */
function buildBreaksSheet(
    wb: ExcelJS.Workbook,
    items: readonly ItemDeclaration[],
    schedule: RoadmapSchedule,
): void {
    const sheet = wb.addWorksheet('Breaks', {
        views: [{ state: 'frozen', xSplit: 0, ySplit: 1 }],
    });
    sheet.columns = [
        { header: 'Item ID', key: 'itemId', width: 18 },
        { header: 'Item title', key: 'itemTitle', width: 28 },
        { header: 'Order', key: 'order', width: 8 },
        { header: 'Pause start', key: 'pauseStart', width: 14 },
        { header: 'Resume', key: 'resume', width: 14 },
        { header: 'Pause (working days)', key: 'pause', width: 20 },
        { header: 'After', key: 'after', width: 24 },
        { header: 'Before', key: 'before', width: 24 },
        { header: 'Duration (as written)', key: 'duration', width: 20 },
        { header: 'Collapsed', key: 'collapsed', width: 10 },
    ];
    sheet.getColumn('pauseStart').numFmt = 'yyyy-mm-dd';
    sheet.getColumn('resume').numFmt = 'yyyy-mm-dd';

    for (const item of items) {
        const scheduled =
            schedule.byNode.get(item) ?? (item.name ? schedule.items.get(item.name) : undefined);
        breaksOf(item).forEach((brk, i) => {
            // An item with no pause has no windows: every break collapsed.
            const window = scheduled?.breakWindows?.[i];
            sheet.addRow({
                itemId: item.name ?? '',
                itemTitle: item.title ?? '',
                order: i + 1,
                pauseStart: window?.start ?? '',
                resume: window?.end ?? '',
                pause: window?.days ?? '',
                after: getProps(brk, 'after').join('; '),
                before: getProps(brk, 'before').join('; '),
                duration: getProp(brk, 'duration') ?? '',
                collapsed: window ? 'no' : 'yes',
            });
        });
    }
    sheet.getRow(1).font = { bold: true };
}
