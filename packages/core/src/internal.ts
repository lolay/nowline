// `@nowline/core/internal`: helpers shared by the other `@nowline/*` packages.
// Unstable and not part of the supported `@nowline/core` API; see the README.
// Nothing here may import the validator.

export * from './language/ast-walk.js';
export { BREAK_KEYS, isBreakOffset } from './language/break-values.js';
export * from './language/calendar-declarations.js';
export * from './language/default-props.js';
export { hasScheduleLoop } from './language/dependency-graph.js';
export { resolvedContentLookup } from './language/include-waves.js';
export {
    floatingMilestoneIds,
    ignoredMilestoneAfterIds,
    isScheduleTarget,
    nonTargetIds,
} from './language/schedule-target.js';
export * from './language/style-chain.js';
export * from './language/value-tables.js';
export * from './util/langium-retention.js';
export * from './util/props.js';
