---
description: "Phase 3 (fast model) of the Nowline agent-triage state machine. Triggered by agent-exec label. Same shape as agent-deep but uses Sonnet and enforces an exec-grade-work check (bounded file count, short approach, no protected files). Delegates to a Copilot coding-agent session that writes the code and opens a PR."
on:
  issues:
    types: [labeled]
if: github.event.label.name == 'agent-exec'
engine:
  id: copilot
  model: claude-sonnet-4.5
imports:
  - shared/agentic-prelude.md
safe-outputs:
  assign-to-agent:
    model: claude-sonnet-4.5
  add-comment:
    max: 1
permissions:
  issues: read
  pull-requests: none
  contents: read
timeout-minutes: 15
jobs:
  # Resolves the plan of record before the agent starts. The agent's GitHub
  # toolset can't read collaborator permission, so this job does: a plan counts
  # only from github-actions[bot] or an author with admin or write permission
  # (r3.f13; same check as verdict-author-gate.sh). Uses the job's own
  # GITHUB_TOKEN, read-only; no new secret.
  plan_gate:
    if: github.event.label.name == 'agent-exec'
    runs-on: ubuntu-latest
    permissions:
      issues: read
      contents: read
    outputs:
      found: ${{ steps.gate.outputs.found }}
      id: ${{ steps.gate.outputs.id }}
      url: ${{ steps.gate.outputs.url }}
      author: ${{ steps.gate.outputs.author }}
    steps:
      - uses: actions/checkout@v7
        with:
          persist-credentials: false
          sparse-checkout: .github/scripts
      - id: gate
        name: Resolve the trusted plan comment
        env:
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
          REPO: ${{ github.repository }}
          ISSUE_NUMBER: ${{ github.event.issue.number }}
        run: .github/scripts/plan-author-gate.sh
---

## Trusted plan lookup (resolved before this run)

The `plan_gate` job already checked who may supply the plan; do not re-judge authors. Plan comment found: `${{ needs.plan_gate.outputs.found }}`. Comment id: `${{ needs.plan_gate.outputs.id }}`. Link: ${{ needs.plan_gate.outputs.url }}. Author: `${{ needs.plan_gate.outputs.author }}`.

{{#runtime-import .github/agent-prompts/agent-exec.md}}
