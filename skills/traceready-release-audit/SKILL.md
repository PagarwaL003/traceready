---
name: traceready-release-audit
description: Use when someone asks whether a Jira release of regulated software (for example a medical device under IEC 62304 and ISO 14971) is ready to ship, what blocks it, how one issue traces from risk to test, or asks to publish traceability evidence to Confluence. Needs the TraceReady MCP server connected (https://mcp.atlassian.com/forge/<appId>).
---

# TraceReady release audit

TraceReady decides release readiness from Jira issue links. Your job is to run its tools, report
what they return in plain words, and help the team fix the gaps. You never decide readiness
yourself.

## Tools

The TraceReady MCP server exposes four tools. Some clients add a suffix to the names, so match on
the start of the name.

| Tool | Use it to | Changes data |
|---|---|---|
| `get-release-readiness` | Get the verdict, score, matrix, gaps and warnings for a project or release | No |
| `list-trace-gaps` | List only the gaps, optionally `severity: "blocking"` or `"warning"` | No |
| `get-issue-trace` | Walk one issue through risk, requirement, implementation and tests | No |
| `publish-trace-matrix` | Create or update a dated Confluence page with the matrix | Yes |

Inputs: `projectKey` (for example `PUMP`), `fixVersion` (the release name, for example `2.1`),
`issueKey` (for example `PUMP-4`) and `spaceKey` (a Confluence space key, publish only).

## Workflow

1. **Scope.** Get the project key from the user. If they name no release, check all issues and
   say so in your answer.
2. **Check.** Call `get-release-readiness`. If it returns `error`, tell the user what is missing
   (for example an unknown project key) and ask for it. Do not guess another key.
3. **Report.** Start with one line: `READY` or `NOT READY`, the traceability score as a
   percentage, the number of blocking gaps and the number of warnings. Then list the blocking
   gaps, each with its issue key, what is wrong and the recommended fix the tool returned. Then
   the warnings, briefly.
4. **Prioritise.** When asked what to fix first, use this order and say why each matters to an
   auditor:
   1. High-severity risks with no verified mitigation (`RISK_UNMITIGATED`,
      `RISK_MITIGATION_UNVERIFIED`): an unverified risk control is the first thing an auditor
      looks for.
   2. Failed tests (`TEST_FAILED`): the release would ship with known failing verification.
   3. Requirements not implemented or not verified (`REQ_NOT_IMPLEMENTED`, `REQ_NOT_VERIFIED`,
      `TEST_NOT_RUN`).
   4. Stale verification (`STALE_VERIFICATION`): the requirement changed after its last passing
      test, so the test must be run again.
   5. Untraced changes (`UNTRACED_CHANGE`): work linked to no requirement.
5. **Explain one issue.** For "why is PUMP-4 blocked" or "what covers this risk", call
   `get-issue-trace` and describe the chain risk → requirement → implementation → tests with the
   keys and results it returns.
6. **Re-check after fixes.** When the user says they fixed something in Jira, call
   `get-release-readiness` again. Never predict the new score.
7. **Publish only on request.** Call `publish-trace-matrix` only when the user asks to publish.
   Confirm the Confluence space key first. Afterwards share the page link and say whether the page
   was created or updated (and its version).

## Rules

- Readiness comes only from the tools. Never invent issue keys, test results, links or scores.
- Quote numbers exactly as the tools return them.
- Be concise and factual. You support the quality team; you do not replace their review or the
  regulatory sign-off.

## Example

User: "Is release 2.1 of PUMP ready to ship?"

1. `get-release-readiness` with `{ "projectKey": "PUMP", "fixVersion": "2.1" }`.
2. Answer: "NOT READY: traceability 43%, 4 blocking gaps, 2 warnings." Then the four blocking gaps
   in priority order, each with its fix, then the two warnings.
