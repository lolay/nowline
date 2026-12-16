// Shared types consumed by every @nowline/export-* package.
//
// Heavy deps (resvg, pdfkit, exceljs) live in the format packages, never
// here — see specs/handoffs/m2c.md § 1.

import type { NowlineFile, ResolveResult } from '@nowline/core';
import type { PositionedRoadmap, RoadmapSchedule } from '@nowline/layout';

/** Bundle of inputs every export function consumes. */
export interface ExportInputs {
    /** Positioned model produced by `layoutRoadmap()`. */
    model: PositionedRoadmap;
    /** Original AST — needed for XLSX / Mermaid / MS Project. */
    ast: NowlineFile;
    /** Include-resolved data — needed for XLSX joins. */
    resolved: ResolveResult;
    /**
     * The day schedule the layout used (`scheduleRoadmap`), wave plan
     * included as `schedule.plan`. Exporters read dates, durations and wave
     * spans from it. Optional so callers outside the kernel keep working:
     * an exporter given none schedules the roadmap itself.
     */
    schedule?: RoadmapSchedule;
    /**
     * Display path for the source. Use `'<stdin>'` when piped. Used in
     * footers / metadata; never for filesystem reads.
     */
    sourcePath: string;
    /**
     * Optional pinned timestamp. Exporters that would otherwise call
     * `new Date()` (PDF CreationDate, XLSX Created) MUST take this from
     * `ast.generated` first, then `today`, never `new Date()`.
     */
    today?: Date;
}

// PDF page sizing -----------------------------------------------------------

export type PdfPresetName =
    // Imperial / ANSI
    | 'letter' //  8.5 x 11    in   (default)
    | 'legal' //  8.5 x 14    in
    | 'tabloid' // 11   x 17    in   (ANSI B portrait)
    | 'ledger' // 17   x 11    in   (ANSI B landscape)
    // Metric / ISO 216 — A series
    | 'a5'
    | 'a4'
    | 'a3'
    | 'a2'
    | 'a1'
    // Metric / ISO 216 — B series
    | 'b5'
    | 'b4'
    | 'b3';

/** A length unit: points (1/72 in), inches, millimetres, centimetres, or CSS pixels (1/96 in). */
export type PdfLengthUnit = 'pt' | 'in' | 'mm' | 'cm' | 'px';

export interface PdfLength {
    value: number;
    unit: PdfLengthUnit;
}

export type PdfPageSize =
    | { kind: 'preset'; name: PdfPresetName }
    | { kind: 'custom'; width: PdfLength; height: PdfLength }
    | { kind: 'content' };

export type PdfOrientation = 'portrait' | 'landscape' | 'auto';

// PowerPoint slide sizing ---------------------------------------------------

/** The paged formats: each has its own page-size and margin grammar (specs/paged-export.md D5). */
export type PageFormat = 'pdf' | 'pptx';

export type PptxPresetName =
    | 'widescreen' // 13.333 x 7.5 in (16:9), the default
    | 'standard' //  10     x 7.5 in (4:3)
    | 'google'; //   10     x 5.625 in, Google Slides' default

/**
 * A PowerPoint slide size. A ratio is the two numbers as written (`3:2` is
 * 3 and 2; a decimal ratio `1.43` is 1.43 and 1) and draws 7.5 in tall.
 */
export type PptxPageSize =
    | { kind: 'preset'; name: PptxPresetName }
    | { kind: 'ratio'; width: number; height: number }
    | { kind: 'custom'; width: PdfLength; height: PdfLength }
    | { kind: 'content' };

/** A page size in either format's grammar. */
export type PageSize = PdfPageSize | PptxPageSize;

// Margins -------------------------------------------------------------------

/** A margin per side, in points. */
export interface MarginSides {
    top: number;
    right: number;
    bottom: number;
    left: number;
}

/**
 * The named PowerPoint margins: `blank` is 0.5 in on every side; the other two
 * are the body area of the default slide layouts, as fractions of the slide.
 */
export type PptxMarginName = 'blank' | 'title-and-content' | 'title-only';

/** A page margin: four sides in points, or a named PowerPoint margin. */
export type PageMargin = MarginSides | PptxMarginName;

/** Whose default layouts a named margin follows: PowerPoint's Office Theme or Google Slides'. */
export type SlideLayouts = 'office' | 'google';

// Font resolver -------------------------------------------------------------

/** Where the resolver landed when it stopped. */
export type FontSource = 'flag' | 'env' | 'rc' | 'headless' | 'probe' | 'bundled';

export type FontRole = 'sans' | 'mono';

export interface ResolvedFont {
    /** Friendly family name, e.g. 'DejaVu Sans', 'SF Pro'. */
    name: string;
    /** Full TTF/OTF bytes, ready for PDFKit / resvg consumption. */
    bytes: Uint8Array;
    /** Where in the resolver chain this font came from. */
    source: FontSource;
    /** Filesystem path; undefined for bundled / synthesized bytes. */
    path?: string;
    /** Face inside a `.ttc` collection, if applicable. */
    face?: string;
    /** True when the loaded font is an OpenType variable font (axes, no fixed instance). */
    isVariableFont?: boolean;
}

export interface ResolvedFontPair {
    sans: ResolvedFont;
    mono: ResolvedFont;
}
