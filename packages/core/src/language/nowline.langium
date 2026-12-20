grammar Nowline

entry NowlineFile:
    (directive=NowlineDirective)?
    (includes+=IncludeDeclaration)*
    (hasConfig?='config'
        configEntries+=ConfigEntry*)?
    (roadmapDecl=RoadmapDeclaration)?
    (roadmapEntries+=RoadmapEntry)*;

NowlineDirective:
    'nowline' version=ID
    (properties+=BlockProperty)*;

IncludeDeclaration:
    'include' path=STRING
    (options+=IncludeOption)*;

IncludeOption:
    key=INCLUDE_OPTION_KEY value=ID;

// --- Config Entries ---

ConfigEntry:
    ScaleBlock | CalendarBlock | StyleDeclaration | SymbolDeclaration | ColorDeclaration |
    DefaultDeclaration | NonWorkingDeclaration | WorkingDeclaration;

ScaleBlock:
    'scale'
    (INDENT properties+=BlockProperty+ DEDENT)?;

CalendarBlock:
    'calendar'
    (INDENT properties+=BlockProperty+ DEDENT)?;

// 'wave' appears here because it is a declaration keyword (WaveDeclaration) that the
// lexer prefers over ID; a v1 file could already write e.g. `name: wave` in a block.
// 'non-working' and 'working' are listed for the same reason (calendar declaration keywords),
// and 'color' too (ColorDeclaration keyword), and 'break' (BreakDeclaration keyword).
BlockPropertyValue returns string:
    ID | INTEGER | STRING | DURATION_LITERAL | 'wave' | 'non-working' | 'working' | 'color' | 'break';

StyleDeclaration:
    'style' (name=EntityName)? (title=STRING)?
    (INDENT properties+=StyleProperty+ DEDENT)?;

SymbolDeclaration:
    'symbol' (name=EntityName)? (title=STRING)?
    (properties+=EntityProperty)*
    (INDENT description=DescriptionDirective DEDENT)?;

// A named color with a value per theme (specs/dsl.md § Config Section, Colors). The id is
// optional here so a missing one gets the validator's NL.E0813 rather than a parse error;
// the light:/dark:/grayscale: keys and their values are the validator's too.
ColorDeclaration:
    'color' (name=EntityName)? (title=STRING)?
    (properties+=EntityProperty)*
    (INDENT description=DescriptionDirective DEDENT)?;

// 'person' appears here as an explicit alternative because it is also a declaration
// keyword (PersonDeclaration / PersonMemberRef), and Langium's lexer tokenizes it as
// the keyword in preference to ID. Without the alternation, `capacity-icon:person`
// (a built-in capacity-icon name) would fail to parse. Other built-in icon names
// (`none`, `multiplier`, `people`, `points`, `time`, `shield`, `warning`, `lock`)
// are not grammar keywords and therefore lex as ID without help. 'wave' is listed for
// the same reason (WaveDeclaration keyword), so v1 values such as `icon:wave` keep parsing.
// 'non-working' and 'working' (NonWorkingDeclaration / WorkingDeclaration keywords) follow
// the 'wave' precedent, and 'color' (ColorDeclaration keyword) follows them. Longer words
// such as `non-working-team` or `color-blind` still lex as ID. 'break' (BreakDeclaration
// keyword) follows too; `breaks` and `break-1` lex as ID. 'size' and 'status' (SizeDeclaration
// and StatusDeclaration keywords) follow too, so `hide:size` parses and `hide:status` reaches
// the validator's value check. 'swimlane' (SwimlaneDeclaration keyword) follows for
// `attribution-position:swimlane`.
StylePropertyValue returns string:
    ID | COLOR_HEX | STRING | 'person' | 'wave' | 'non-working' | 'working' | 'color' | 'break' | 'size' | 'status' | 'swimlane';

// Calendar declarations (specs/working-calendar.md). Id and title are optional; the
// property shapes (date, start, end, every) are enforced by the validator, not the grammar.
NonWorkingDeclaration:
    'non-working' (name=EntityName)? (title=STRING)?
    (properties+=EntityProperty)*;

WorkingDeclaration:
    'working' (name=EntityName)? (title=STRING)?
    (properties+=EntityProperty)*;

DefaultDeclaration:
    'default' entityType=DefaultEntityType
    (properties+=EntityProperty)*;

DefaultEntityType returns string:
    'item' | 'label' | 'swimlane' | 'roadmap' | 'milestone' |
    'footnote' | 'anchor' | 'parallel' | 'group';

// --- Roadmap ---

RoadmapDeclaration:
    'roadmap' (name=EntityName)? (title=STRING)?
    (properties+=EntityProperty)*
    (INDENT description=DescriptionDirective DEDENT)?;

RoadmapEntry:
    PersonDeclaration | TeamDeclaration | AnchorDeclaration |
    LabelDeclaration | SizeDeclaration | StatusDeclaration |
    WaveDeclaration |
    SwimlaneDeclaration | MilestoneDeclaration | FootnoteDeclaration;

// v1 compatibility: `wave` now lexes as a keyword. EntityName re-admits the bare
// word everywhere a v1 file could already write an identifier. 'non-working' and
// 'working' are admitted for the same reason, and so is 'break' (BreakDeclaration
// keyword, specs/break.md §3.5).
EntityName returns string:
    ID | 'wave' | 'non-working' | 'working' | 'color' | 'break';

PersonDeclaration:
    'person' (name=EntityName)? (title=STRING)?
    (properties+=EntityProperty)*
    (INDENT description=DescriptionDirective DEDENT)?;

TeamDeclaration:
    'team' (name=EntityName)? (title=STRING)?
    (properties+=EntityProperty)*
    (INDENT content+=TeamContent+ DEDENT)?;

TeamContent:
    DescriptionDirective | PersonMemberRef | TeamDeclaration;

PersonMemberRef:
    'person' ref=EntityName;

AnchorDeclaration:
    'anchor' (name=EntityName)? (title=STRING)?
    (properties+=EntityProperty)*
    (INDENT description=DescriptionDirective DEDENT)?;

LabelDeclaration:
    'label' (name=EntityName)? (title=STRING)?
    (properties+=EntityProperty)*
    (INDENT description=DescriptionDirective DEDENT)?;

SizeDeclaration:
    'size' (name=EntityName)? (title=STRING)?
    (properties+=EntityProperty)*
    (INDENT description=DescriptionDirective DEDENT)?;

StatusDeclaration:
    'status' (name=EntityName)? (title=STRING)?
    (properties+=EntityProperty)*
    (INDENT description=DescriptionDirective DEDENT)?;

// Barrier that spans swimlanes (specs/waves.md). `name` stays optional in the
// grammar so the validator reports a missing id as NL.E1100 instead of a parse error.
WaveDeclaration:
    'wave' (name=EntityName)? (title=STRING)?
    (properties+=EntityProperty)*
    (INDENT description=DescriptionDirective DEDENT)?;

SwimlaneDeclaration:
    'swimlane' (name=EntityName)? (title=STRING)?
    (properties+=EntityProperty)*
    (INDENT content+=SwimlaneContent+ DEDENT)?;

SwimlaneContent:
    DescriptionDirective | ItemDeclaration | ParallelBlock | GroupBlock;

// An item's block holds the optional description, then zero or more breaks
// (specs/break.md §3.1). A break before the description is a parse error.
ItemDeclaration:
    'item' (name=EntityName)? (title=STRING)?
    (properties+=EntityProperty)*
    (INDENT (
        (description=DescriptionDirective (breaks+=BreakDeclaration)*) |
        (breaks+=BreakDeclaration)+
    ) DEDENT)?;

// A pause in the item's work. No name and no title slot: it has no id and cannot be
// referenced, and `break "Pause"` is a parse error. Which keys it takes and how many
// are the validator's, not the grammar's.
BreakDeclaration:
    'break' (properties+=EntityProperty)*;

ParallelBlock:
    'parallel' (name=EntityName)? (title=STRING)?
    (properties+=EntityProperty)*
    INDENT content+=ParallelContent+ DEDENT;

ParallelContent:
    DescriptionDirective | ItemDeclaration | ParallelBlock | GroupBlock;

GroupBlock:
    'group' (name=EntityName)? (title=STRING)?
    (properties+=EntityProperty)*
    INDENT content+=GroupContent+ DEDENT;

GroupContent:
    DescriptionDirective | ItemDeclaration | ParallelBlock | GroupBlock;

MilestoneDeclaration:
    'milestone' (name=EntityName)? (title=STRING)?
    (properties+=EntityProperty)*
    (INDENT description=DescriptionDirective DEDENT)?;

FootnoteDeclaration:
    'footnote' (name=EntityName)? (title=STRING)?
    (properties+=EntityProperty)*
    (INDENT description=DescriptionDirective DEDENT)?;

DescriptionDirective:
    'description' text=STRING;

// --- Properties ---

// EntityProperty uses a single "key:" token so that keywords like `status`, `size`,
// `label`, `style`, etc. still parse unambiguously as property keys when followed by `:`.
// The validator strips the trailing `:` and validates the key text.
// An empty list parses (`labels:[]` unsets `labels:`, specs/dsl.md § Defaults);
// the validator reports it where a key needs an element (NL.E0408).
EntityProperty:
    key=PROPERTY_KEY_WITH_COLON (
        value=PropertyAtom |
        '[' (values+=PropertyAtom (',' values+=PropertyAtom)*)? ']'
    );

BlockProperty:
    key=PROPERTY_KEY_WITH_COLON value=BlockPropertyValue;

// A list value is for `hide:` (`hide: [remaining, owner]`); every other style key takes one value.
StyleProperty:
    key=PROPERTY_KEY_WITH_COLON (
        value=StylePropertyValue |
        '[' (values+=StylePropertyValue (',' values+=StylePropertyValue)*)? ']'
    );

// 'person' appears here for the same reason as in StylePropertyValue — it is a
// declaration keyword that the lexer prefers over ID, but it must also be accepted
// as a property-atom value (e.g. `default swimlane capacity-icon:person`). 'wave' is
// listed for the same reason, so v1 values such as `after:wave` and `owner:wave` keep parsing.
// 'non-working' and 'working' are listed for the same reason, so a bare value such as
// `owner:working` keeps parsing. 'color' is listed for the same reason (`labels:[color]`),
// and so is 'break' (`after:break`, `labels:[break]`), and 'size' and 'status' (`hide:[size]`),
// and 'swimlane' (`default roadmap attribution-position:swimlane`).
PropertyAtom returns string:
    ID | STRING | DURATION_LITERAL | PERCENTAGE | URL | DATE_LITERAL | COLOR_HEX | DECIMAL | INTEGER | 'person' | 'wave' | 'non-working' | 'working' | 'color' | 'break' | 'size' | 'status' | 'swimlane';

// --- Terminals ---
// INDENT/DEDENT must be declared before ID to avoid Chevrotain unreachable-token errors.
// Their patterns are placeholders — IndentationAwareTokenBuilder replaces the matchers at runtime.

terminal INDENT: /\x01/;
terminal DEDENT: /\x02/;

// INCLUDE_OPTION_KEY matches "config:" or "roadmap:" as a single token so the parser can
// distinguish include options from top-level config/roadmap section markers without lookahead.
terminal INCLUDE_OPTION_KEY: /(config|roadmap):/;

// URL must precede ID so that https://... isn't tokenized as "https" + ":" + error.
terminal URL: /https?:\/\/[^\s\[\],]+/;
terminal STRING: /"([^"\\]|\\.)*"/;
terminal DATE_LITERAL: /\d{4}-\d{2}-\d{2}/;
terminal DURATION_LITERAL: /\d+(\.\d+)?[dwmqy]/;
terminal PERCENTAGE: /\d+(\.\d+)?%/;
terminal COLOR_HEX: /#[0-9a-fA-F]{3,8}/;
// DECIMAL must precede INTEGER so that "0.5" lexes as one token (max-munch handles this,
// but ordering keeps the grammar's intent obvious to readers). Requires both a leading and
// trailing digit to avoid colliding with integer-then-property-value patterns.
terminal DECIMAL: /\d+\.\d+/;
terminal INTEGER: /\d+/;
// PROPERTY_KEY_WITH_COLON matches `name:` as a single token. Because it is longer than any
// bare keyword, the lexer prefers it over keywords when a colon immediately follows — letting
// us use `size:`, `status:`, `label:`, `style:` etc. as property keys without shadowing
// those words as declaration keywords. (`duration:` is also a property key — literal-only —
// even though no `duration` declaration keyword exists.)
terminal PROPERTY_KEY_WITH_COLON: /[a-zA-Z_][a-zA-Z0-9_-]*:/;
terminal ID: /[a-zA-Z_][a-zA-Z0-9_-]*/;

hidden terminal WS: /[\t ]+/;
hidden terminal NL: /[\r\n]+/;
hidden terminal SL_COMMENT: /\/\/[^\r\n]*/;
hidden terminal ML_COMMENT: /\/\*[\s\S]*?\*\//;
// Joins a property line with the next physical line. The backslash, the newline,
// and the next line's leading whitespace are all swallowed, so the continuation
// line attaches to the previous logical token stream and IndentationAwareLexer
// does not emit INDENT/DEDENT for it. See specs/dsl.md "Line Continuation".
// Tolerates trailing whitespace between `\` and the newline so invisible spaces
// don't silently break a continuation.
hidden terminal LINE_CONTINUATION: /\\[ \t]*\r?\n[ \t]*/;
