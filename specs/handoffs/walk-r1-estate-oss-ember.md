# Walk: r1 estate review, OSS follow-ups

Source: lolay/nowline#245 (the estate register is private; the issue text is the record)
Order: decisions first (r1.f5), then fixes in the issue's order (r1.f3, r1.f12); r1.f13 moved to m4.5 outside the walk
Status: 3 of 3 recorded; at End

## r1.f5 MCP tool contract as JSON Schema; hosted server display name and registry id
Kind: decision
Outcome: decided: OSS-owned superset contract plus verb_noun rename, old names aliased one release (specs/mcp-tool-names.md, m4.17)
Note: OSS is a subset of Pro. Only the OSS documents what its tools do; the Pro spec refers to OSS to stay in conformance. Pro can't include the OSS server (it's cloud only), so it may redefine names, but names should follow typical MCP practice. Don't define what the API does here; Pro's arguments are left to its m7. Open: the connector name differs (OSS specs say Nowline Pro / nowline-pro; nowline-api says Nowline Cloud / nowline-cloud).

## r1.f3 Release: publish SHA256SUMS and a build-provenance attestation next to the CLI binaries
Kind: fix
Outcome: fix
Note: include npm --provenance on the @nowline/* publish in the same PR (same id-token permission)

## r1.f12 @nowline/share-link: add decodeText, parseLocationHash and an embed bundle-URL helper
Kind: fix
Outcome: fix
Note: nowline-commercial app/packages/share/src/hash.ts is a full copy of the grammar and app/apps/free/src/share/constants.ts hand-builds the embed URL; commercial adopts the package on its own schedule
