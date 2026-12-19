// Stable error codes for validator messages. Codes never change once shipped:
// renumbering is a major-version concern. Adding a new code is always
// safe; deleting one means the rule was removed entirely.
//
// Code ranges are reserved by category to keep the table scannable:
//   NL.E0001–E0099  structural / file-level
//   NL.E0100–E0199  directive
//   NL.E0200–E0299  include
//   NL.E0300–E0399  identifier / id-or-title / indentation
//   NL.E0400–E0499  property values (duration, size, date, scale, etc.)
//   NL.E0500–E0599  anchor / milestone / footnote
//   NL.E0600–E0699  item / swimlane
//   NL.E0700–E0799  capacity / utilization
//   NL.E0800–E0899  style / color / symbol
//   NL.E0900–E0999  calendar declarations (non-working / working)
//   NL.E1100–E1199  waves
//   NL.E1200–E1299  breaks
//   NL.W0700–W0799  warnings (silently-ignored input)
//   NL.W1000–W1099  layout warnings (author intent lost)
//   NL.W1100–W1199  wave warnings
//   NL.I1000–I1099  layout insights (informational reflow consequences)
//
// The full list of allocated codes lives in `messages.en.ts` (one entry
// per code). The runtime walks the locale fallback chain and falls
// through to en-US when a key is missing — see `i18n/index.ts`.

export type MessageCode =
    // Structural (NL.E0001–E0099)
    | 'NL.E0001' // config-after-roadmap
    | 'NL.E0002' // include-after-config
    | 'NL.E0003' // include-after-roadmap
    | 'NL.E0004' // swimlane-required
    | 'NL.E0005' // mixed-tabs-and-spaces

    // Directive (NL.E0100–E0199)
    | 'NL.E0100' // invalid-version-format
    | 'NL.E0101' // version-beyond-supported
    | 'NL.E0102' // unknown-directive-property
    | 'NL.E0103' // duplicate-directive-property
    | 'NL.E0104' // invalid-locale

    // Include (NL.E0200–E0299)
    | 'NL.E0200' // invalid-include-mode
    | 'NL.E0201' // duplicate-include-option
    | 'NL.E0202' // include-wave-agreement
    | 'NL.E0203' // include-unreadable
    | 'NL.E0204' // include-circular
    | 'NL.E0205' // include-duplicate
    | 'NL.E0206' // include-isolate-no-roadmap
    | 'NL.E0207' // include-start-mismatch
    | 'NL.E0208' // include-outside-root
    | 'NL.E0209' // includes-disabled
    | 'NL.E0210' // include-too-deep

    // Identifier (NL.E0300–E0399)
    | 'NL.E0300' // duplicate-identifier
    | 'NL.E0301' // id-or-title-required
    | 'NL.E0302' // unresolved-reference
    | 'NL.E0303' // undeclared-status
    | 'NL.E0304' // undeclared-size
    | 'NL.E0305' // none-id-reserved

    // Property values (NL.E0400–E0499)
    | 'NL.E0400' // invalid-duration
    | 'NL.E0401' // invalid-size-ref
    | 'NL.E0402' // invalid-effort
    | 'NL.E0403' // invalid-remaining-percent
    | 'NL.E0404' // remaining-out-of-range
    | 'NL.E0405' // invalid-date
    | 'NL.E0406' // invalid-scale
    | 'NL.E0407' // invalid-calendar
    | 'NL.E0408' // empty-property-list
    | 'NL.E0410' // inline-date-multi-per-direction
    | 'NL.E0411' // inline-date-disallowed-entity
    | 'NL.E0412' // inline-date-needs-roadmap-start
    | 'NL.E0413' // inline-date-before-roadmap-start
    | 'NL.E0414' // invalid-link
    | 'NL.E0415' // none-in-list

    // Anchor / milestone / footnote (NL.E0500–E0599)
    | 'NL.E0500' // anchor-requires-date
    | 'NL.E0501' // anchor-needs-roadmap-start
    | 'NL.E0502' // anchor-before-roadmap-start
    | 'NL.E0503' // milestone-requires-date-or-after
    | 'NL.E0504' // milestone-before-roadmap-start
    | 'NL.E0505' // footnote-requires-on
    | 'NL.E0506' // footnote-target-not-drawn

    // Item (NL.E0600–E0699)
    | 'NL.E0600' // item-requires-size-or-duration

    // Style / color / symbol (NL.E0800–E0899)
    | 'NL.E0800' // invalid-non-working
    | 'NL.E0801' // invalid-style-color
    | 'NL.E0802' // invalid-style-value
    | 'NL.E0803' // unknown-style-property
    | 'NL.E0804' // raw-style-property
    | 'NL.E0805' // symbol-id-reserved
    | 'NL.E0806' // symbol-requires-unicode
    | 'NL.E0807' // symbol-empty-unicode
    | 'NL.E0808' // symbol-invalid-ascii
    | 'NL.E0809' // unknown-symbol-property
    | 'NL.E0810' // duplicate-symbol-id
    | 'NL.E0811' // unknown-icon-reference
    | 'NL.E0812' // icon-forward-reference
    | 'NL.E0813' // color-requires-id
    | 'NL.E0814' // color-id-reserved
    | 'NL.E0815' // color-requires-theme-value
    | 'NL.E0816' // invalid-color-theme-value
    | 'NL.E0817' // unknown-color-property
    | 'NL.E0818' // duplicate-color-id
    | 'NL.E0819' // color-forward-reference

    // Config blocks (NL.E0900–E0999): non-working and working declarations
    | 'NL.E0900' // calendar-declaration-shape
    | 'NL.E0901' // unknown-calendar-declaration-property
    | 'NL.E0902' // calendar-declaration-date-list
    | 'NL.E0903' // calendar-declaration-end-before-start
    | 'NL.E0904' // invalid-weekday
    | 'NL.E0905' // duplicate-weekday
    | 'NL.E0906' // no-working-weekday
    | 'NL.E0907' // duplicate-calendar-declaration-id

    // Warnings (NL.W0700–W0799)
    | 'NL.W0700' // unknown-entity-property
    | 'NL.W0701' // include-wave-presentation
    | 'NL.W0702' // wave-ignored-no-waves
    | 'NL.W0703' // style-key-not-drawn
    | 'NL.W0704' // timeline-strip-hidden
    | 'NL.W0705' // days-per-week-mismatch
    | 'NL.W0706' // metadata-only-property
    | 'NL.W0707' // footnotes-past-shown-max
    | 'NL.W0708' // unset-on-default
    | 'NL.W0709' // schedule-reference-not-target
    | 'NL.W0710' // footnote-target-not-drawn
    | 'NL.W0711' // break-reference-not-schedulable
    | 'NL.W0712' // soft-shadow-draws-as-subtle

    // Waves (NL.E1100–E1199)
    | 'NL.E1100' // wave-needs-id
    | 'NL.E1101' // wave-ref-invalid
    | 'NL.E1102' // wave-container-conflict
    | 'NL.E1103' // wave-order-unrealizable
    | 'NL.E1104' // wave-disallowed-entity
    | 'NL.E1105' // wave-disallowed-property
    | 'NL.E1106' // wave-after-invalid-target

    // Breaks (NL.E1200–E1299)
    | 'NL.E1200' // break-key-count
    | 'NL.E1201' // break-disallowed-key
    | 'NL.E1202' // break-invalid-pair
    | 'NL.E1203' // break-invalid-value
    | 'NL.E1204' // break-wave-order
    | 'NL.E1205' // break-invalid-reference

    // Layout warnings (NL.W1000–W1099)
    | 'NL.W1000' // now-line-outside-window
    // NL.W1001 (wave-pin-moved) is retired with item pins; never reuse it.
    | 'NL.W1002' // wave-barrier-cap

    // Wave warnings (NL.W1100–W1199)
    | 'NL.W1100' // wave-before-unmeetable
    | 'NL.W1101' // wave-reference-ignored

    // Layout insights (NL.I1000–I1099)
    | 'NL.I1000' // caption-spilled-right
    | 'NL.I1001' // label-chips-outside
    | 'NL.I1002' // bar-too-narrow
    | 'NL.I1003' // before-overflow
    | 'NL.I1004' // lane-multi-row
    | 'NL.I1005' // lane-over-capacity
    | 'NL.I1006' // wave-empty
    | 'NL.I1007' // wave-overruns-milestone
    | 'NL.I1008' // pin-on-non-working-day
    | 'NL.I1009'; // attribution-position-fallback

export const ALL_CODES: ReadonlyArray<MessageCode> = [
    'NL.E0001',
    'NL.E0002',
    'NL.E0003',
    'NL.E0004',
    'NL.E0005',
    'NL.E0100',
    'NL.E0101',
    'NL.E0102',
    'NL.E0103',
    'NL.E0104',
    'NL.E0200',
    'NL.E0201',
    'NL.E0202',
    'NL.E0203',
    'NL.E0204',
    'NL.E0205',
    'NL.E0206',
    'NL.E0207',
    'NL.E0208',
    'NL.E0209',
    'NL.E0210',
    'NL.E0300',
    'NL.E0301',
    'NL.E0302',
    'NL.E0303',
    'NL.E0304',
    'NL.E0305',
    'NL.E0400',
    'NL.E0401',
    'NL.E0402',
    'NL.E0403',
    'NL.E0404',
    'NL.E0405',
    'NL.E0406',
    'NL.E0407',
    'NL.E0408',
    'NL.E0410',
    'NL.E0411',
    'NL.E0412',
    'NL.E0413',
    'NL.E0414',
    'NL.E0415',
    'NL.E0500',
    'NL.E0501',
    'NL.E0502',
    'NL.E0503',
    'NL.E0504',
    'NL.E0505',
    'NL.E0506',
    'NL.E0600',
    'NL.E0800',
    'NL.E0801',
    'NL.E0802',
    'NL.E0803',
    'NL.E0804',
    'NL.E0805',
    'NL.E0806',
    'NL.E0807',
    'NL.E0808',
    'NL.E0809',
    'NL.E0810',
    'NL.E0811',
    'NL.E0812',
    'NL.E0813',
    'NL.E0814',
    'NL.E0815',
    'NL.E0816',
    'NL.E0817',
    'NL.E0818',
    'NL.E0819',
    'NL.E0900',
    'NL.E0901',
    'NL.E0902',
    'NL.E0903',
    'NL.E0904',
    'NL.E0905',
    'NL.E0906',
    'NL.E0907',
    'NL.W0700',
    'NL.W0701',
    'NL.W0702',
    'NL.W0703',
    'NL.W0704',
    'NL.W0705',
    'NL.W0706',
    'NL.W0707',
    'NL.W0708',
    'NL.W0709',
    'NL.W0710',
    'NL.W0711',
    'NL.W0712',
    'NL.E1100',
    'NL.E1101',
    'NL.E1102',
    'NL.E1103',
    'NL.E1104',
    'NL.E1105',
    'NL.E1106',
    'NL.E1200',
    'NL.E1201',
    'NL.E1202',
    'NL.E1203',
    'NL.E1204',
    'NL.E1205',
    'NL.W1000',
    'NL.W1002',
    'NL.W1100',
    'NL.W1101',
    'NL.I1000',
    'NL.I1001',
    'NL.I1002',
    'NL.I1003',
    'NL.I1004',
    'NL.I1005',
    'NL.I1006',
    'NL.I1007',
    'NL.I1008',
    'NL.I1009',
] as const;
