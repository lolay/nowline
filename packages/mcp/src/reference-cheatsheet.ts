// Condensed DSL reference for the MCP `get_reference` discovery tool (format: condensed).

export const REFERENCE_CHEATSHEET = `# Nowline DSL — condensed reference

Every file starts with \`nowline v1\` on line 1.

## Roadmap directive

\`\`\`
roadmap <id> "<title>" start:YYYY-MM-DD scale:2w
\`\`\`

Common keys: \`start:\`, \`scale:\`, \`length:\`, \`locale:\`, \`theme:\`, \`author:\`, \`calendar:\`.

## Swimlanes and items

\`\`\`
swimlane <id> "<title>"
  item <id> "<title>" duration:3w
\`\`\`

Entity types: \`swimlane\`, \`group\`, \`parallel\`, \`item\`, \`break\` (a line under an item), \`wave\`, \`milestone\`, \`anchor\`.

Items need \`duration:\` or \`size:\`. Use 2-space indentation under parents.

## Item properties

\`duration:\` (or \`size:\`), \`status:\`, \`remaining:\`, \`owner:\`, \`wave:\`, \`after:\`, \`before:\`, \`labels:\`, \`link:\`, \`style:\`, \`hide:\`.

\`hide:\` drops parts of the item's caption and keeps their effect: \`hide:remaining\` keeps the progress strip, \`hide:[owner, duration]\` keeps the bar width. Values: \`remaining\`, \`duration\`, \`size\`, \`owner\`, \`capacity\`, \`status\` (the status dot; the bar keeps its status tint), or \`none\`. Set it on \`default item\` for every item. A swimlane can hide \`owner\` and \`capacity\` (its tab badges; utilization still draws), a group or parallel \`owner\`, the same way.

There is NO \`progress:\` or \`color:\` key. Show completion with \`status:\` + \`remaining:\`; set visuals with a \`style:\` reference (see full reference).

## Breaks

\`\`\`
item search "Search" duration:6w wave:build
  break after:2w before:launch
\`\`\`

A \`break\` line under an item pauses its work: give exactly two of \`after:\`, \`before:\` and \`duration:\` (a \`2w\` or \`50%\` offset, an id, a wave, or a date). The item keeps its total duration; a break has no id, title or other keys.

## Progress & status

\`\`\`
item api "API redesign" duration:4w status:in-progress remaining:40%
\`\`\`

\`status:\` values: \`planned\`, \`in-progress\` (alias \`active\`), \`done\` (alias \`completed\`), \`at-risk\`, \`blocked\`, or a custom \`status\` you declare earlier.

\`remaining:\` is the work *left*, written as a percent (\`40%\`) or an effort literal (\`1w\`). So an item that is 60% complete is \`remaining:40%\`. Omit \`remaining:\` for a fully open or fully done bar.

## Waves

\`\`\`
wave build "Build"
wave launch "Launch"
swimlane api "API"
  item core "Core" duration:3w wave:build
  group wave:launch
    item docs "Docs" duration:1w
milestone ship "Ship" after:launch
\`\`\`

A wave is a strict barrier across every swimlane: no item in the next wave starts until every item in this one ends. Items without \`wave:\` are background work, never held back, drawn hatched.

## Working calendar

\`\`\`
config

non-working thanksgiving "Thanksgiving" start:2026-11-26 end:2026-11-27
working crunch "Crunch Saturday" date:2026-01-10
\`\`\`

\`non-working\` takes \`date:\`, \`start:\` with \`end:\`, or \`every:\` (weekday names, \`every:[sat, sun]\`); \`working\` gives days back. Durations count working days only. \`default roadmap non-working:hide\` (the default) collapses closed days to a seam; \`show\` draws them as bands. A dated declaration with a title is labelled in the marker row: a closure as \`Thanksgiving · 2d\` (working days removed), a \`working\` one as \`Crunch Saturday · +1d\` (days added, no cut line). Titles on \`every:\` recurrences are not drawn.

## Config / includes (before roadmap)

\`config\` blocks, \`include "path.nowline"\` — see full reference for ordering rules.

Call \`get_reference\` with \`format: "full"\` for the complete man page, or call \`get_examples\` for sample files.
`;
