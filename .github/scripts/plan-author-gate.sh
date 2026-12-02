#!/usr/bin/env bash
# Resolve the plan of record for an agent-deep / agent-exec run: the newest
# `## Plan` comment on the issue whose author may be trusted with it.
#
# The implement prompts used to accept any `## Plan` comment whose
# author_association was OWNER, MEMBER or COLLABORATOR. That also admits
# read-only org members and collaborators, so one of them could post a plan
# after the bot's and have it pinned and handed to Copilot (r3.f13). #251 closed
# the same hole for verdicts in verdict-author-gate.sh; this applies the same
# check to plans. The agent's GitHub toolset can't read collaborator permission,
# so the lookup lives here, in a step that runs before the agent, and the
# prompt reads this script's answer instead of judging authors itself.
#
# Trusted plan authors:
#   - github-actions[bot] (type Bot): what gh-aw's safe-outputs post as when
#     GH_AW_GITHUB_TOKEN is unset and it falls back to GITHUB_TOKEN.
#   - A user with admin or write collaborator permission, after an association
#     of OWNER, MEMBER or COLLABORATOR. In normal operation this is the real
#     plan author: agent-plan.md's comments are posted with GH_AW_GITHUB_TOKEN,
#     so they carry that PAT owner's login (type User), not a bot's.
#
# Inputs (env): REPO, ISSUE_NUMBER, and GH_TOKEN for the API calls. PLAN_OUT,
# when set, is a file the JSON answer is also written to.
#
# Output: one JSON line, {"found":false} or
# {"found":true,"id":N,"url":"...","author":"login","permission":"..."},
# to stdout and, when set, found/id/url/author lines to $GITHUB_OUTPUT.
# Always exits 0 on a decision; a failed permission lookup fails
# closed for that author. A failed comment listing is an error (exit 1), so the
# run fails visibly instead of looking like "no plan".

set -euo pipefail

: "${REPO:?}" "${ISSUE_NUMBER:?}"

BOT_LOGIN="github-actions[bot]"

emit() {
    printf '%s\n' "$1"
    if [[ -n "${PLAN_OUT:-}" ]]; then
        printf '%s\n' "$1" > "$PLAN_OUT"
    fi
    if [[ -n "${GITHUB_OUTPUT:-}" ]]; then
        # Empty strings for the fields of a "found:false" answer, so a job
        # output reference always resolves.
        jq -r '"found=\(.found)", "id=\(.id // "")", "url=\(.url // "")", "author=\(.author // "")"' <<< "$1" >> "$GITHUB_OUTPUT"
    fi
    exit 0
}

# One compact object per plan comment, newest first. A plan opens with
# a `## Plan` heading (not `## Planning`), after the optional `agent-verdict:`
# first line agent-plan.md emits.
candidates=$(
    gh api --paginate "repos/$REPO/issues/$ISSUE_NUMBER/comments?per_page=100" \
        | jq -c '.[]
            | select(.body | test("^\\s*(agent-verdict:[^\\n]*\\r?\\n\\s*)?## Plan\\s*(\\r?\\n|$)"))
            | {id, url: .html_url, author: .user.login, type: .user.type,
               association: .author_association, created_at}' \
        | jq -sc 'sort_by(.created_at, .id) | reverse | .[]'
)

while IFS= read -r comment; do
    [[ -n "$comment" ]] || continue
    author=$(jq -r '.author' <<< "$comment")
    type=$(jq -r '.type' <<< "$comment")
    association=$(jq -r '.association' <<< "$comment")

    permission=""
    if [[ "$type" == "Bot" && "$author" == "$BOT_LOGIN" ]]; then
        permission="bot"
    else
        case "$association" in
            OWNER | MEMBER | COLLABORATOR) ;;
            *)
                echo "Skipping plan by '$author' (association '$association')." >&2
                continue
                ;;
        esac
        permission=$(gh api "repos/$REPO/collaborators/$author/permission" --jq '.permission' 2>/dev/null) || permission=""
        case "$permission" in
            admin | write) ;;
            *)
                if [[ -z "$permission" ]]; then
                    # Visible on the run summary: a token that can't read
                    # permissions would otherwise look like "no plan".
                    echo "::warning::Could not read collaborator permission for '$author'; ignoring their plan comment (fails closed)." >&2
                fi
                echo "Skipping plan by '$author' ($association): permission '${permission:-<lookup failed>}' is below write." >&2
                continue
                ;;
        esac
    fi

    emit "$(jq -c --arg permission "$permission" \
        '{found: true, id, url, author, permission: $permission}' <<< "$comment")"
done <<< "$candidates"

emit '{"found":false}'
