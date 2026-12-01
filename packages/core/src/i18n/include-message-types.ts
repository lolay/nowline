// Argument shapes for the include-resolution diagnostics (NL.E0203-E0210).
// Variants are a discriminated union on `reason`, as in
// `wave-message-types.ts`, so each bundle words every case itself.

/** Why an include could not be read (NL.E0203). */
export type E0203Args =
    | { reason: 'not-found' | 'is-directory' | 'permission-denied' | 'not-nowline'; path: string }
    /** Any other failure; `detail` is the reader's message, when it has one. */
    | { reason: 'unreadable'; path: string; detail?: string };

/** How an include left the include root (NL.E0208). */
export interface E0208Args {
    reason: 'absolute' | 'parent' | 'symlink';
    path: string;
}

/** An include whose child roadmap disagrees on `start:` (NL.E0207). */
export interface E0207Args {
    path: string;
    parentStart?: string;
    childStart?: string;
}

/**
 * A `status:` value that does not resolve (NL.E0303, Validation Rule 15).
 * `section`: a roadmap or default line names a status the roadmap section
 * does not declare. `earlier`: an entry names one the file never declares.
 * `before`: an entry names one declared at or after it. `merged`: a default
 * line an included file contributes to the root names one the root does not
 * declare; `entity` is its entity type and `root` the root file's path.
 */
export type E0303Args =
    | { kind: 'section' | 'earlier' | 'before'; value: string }
    | { kind: 'merged'; value: string; entity: string; root: string };

/**
 * A `size:` value that does not resolve (NL.E0304, Validation Rule 15).
 * `earlier`: the file never declares the size. `before`: it declares it at
 * or after the entry that names it.
 */
export interface E0304Args {
    kind: 'earlier' | 'before';
    value: string;
}
