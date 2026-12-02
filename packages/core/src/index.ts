export { type ParseJsonResult, parseNowlineJson } from './convert/parse-json.js';
export { type PrintOptions, printNowlineFile } from './convert/printer.js';
export {
    type JsonAstNode,
    NOWLINE_SCHEMA_VERSION,
    type NowlineDocument,
    type Position,
    type SerializeOptions,
    serializeToJson,
} from './convert/schema.js';
export {
    collectDocumentDiagnostics,
    extractSuggestion,
    inferCodeFromMessage,
    isBuiltinParseDiagnostic,
    LANGIUM_LEXING_ERROR,
    LANGIUM_PARSING_ERROR,
    type LangiumLikeDiagnostic,
    type LexerErrorLike,
    type ParserErrorLike,
    type RawDiagnostic,
    type RawDiagnosticOrigin,
    resolveDiagnosticCode,
    resolveDiagnosticSuggestion,
    stableValidatorCode,
} from './diagnostics/index.js';
export * from './generated/ast.js';
export * from './generated/module.js';
export { ALL_CODES, type MessageCode } from './i18n/codes.js';
export type * from './i18n/include-message-types.js';
export {
    type MessageArgs,
    type MessageBundle,
    registerBundle,
    tr,
} from './i18n/index.js';
export type * from './i18n/style-message-types.js';
export type * from './i18n/wave-message-types.js';
export {
    type BreakFinding,
    type BreakFindingCode,
    breakStatus,
    breaksOf,
    evaluateBreaks,
    type WaveContext,
} from './language/breaks.js';
export {
    type IncludedSyntaxError,
    type IncludeMode,
    type IncludePolicy,
    type IsolatedRegion,
    isRoutedResolveDiagnostic,
    MAX_INCLUDE_DEPTH,
    type ResolveDiagnostic,
    type ResolvedConfig,
    type ResolvedContent,
    type ResolveIncludesOptions,
    type ResolveRange,
    type ResolveResult,
    resolveIncludes,
} from './language/include-resolver.js';
export type { NowlineAddedServices, NowlineServices } from './language/nowline-module.js';
export { createNowlineServices, NowlineModule } from './language/nowline-module.js';
export { NowlineValidator, registerValidationChecks } from './language/nowline-validator.js';
export { FOOTNOTE_NUMBERS_SHOWN_MAX } from './language/references.js';
export { buildTransientDocument } from './language/transient-document.js';
export {
    assignWaves,
    type CodedWaveFinding,
    checkWaveDeclaration,
    checkWaveDeclarations,
    evaluateWaveProperties,
    fileRefLookup,
    isWaveBannedProperty,
    ownWaves,
    type UncodedWaveFinding,
    type WaveAssignment,
    type WaveFinding,
    type WaveFindingCode,
    type WaveRefLookup,
    waveFloorDate,
    waveIndexMap,
} from './language/waves.js';
export {
    evaluateFloatingReferences,
    evaluateWaveOrder,
    type WaveOrderOptions,
    type WaveOrderScope,
} from './language/waves-order.js';
export {
    buildWavePlan,
    localizeResolveDiagnostic,
    type WaveFloor,
    type WavePlan,
} from './language/waves-plan.js';
export { TEMPLATE_NAMES, type TemplateName } from './templates.js';
export { isAllowedLink } from './util/allowed-link.js';
export { singleLine } from './util/single-line.js';
