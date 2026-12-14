# TraceReady: ship regulated software with confidence

TraceReady is a Forge app for Jira, Confluence and Rovo. It proves, from your Jira links, that a release is **audit-ready**: every risk is controlled by a requirement, every requirement is implemented and verified, and every test passed after the last change.

Built for **Codegeist 2026**, track *Apps for Specialized Industries*, bonus *Best MCP App*. The full plan is in [../PLAN.md](../PLAN.md).

| Surface | What it does |
|---|---|
| **Jira project page** "TraceReady" | Release picker, READY / NOT READY verdict, score, coverage bars, gaps with fixes, traceability matrix, risk table, one-click publish to Confluence |
| **Jira issue panel** "Traceability" | Shows the risk → requirement → implementation → test chain for the open issue |
| **Rovo agent** "TraceReady Auditor" | "Is release 2.1 ready?", "What should we fix first?", "Explain PUMP-4" |
| **Rovo MCP server** "TraceReady" | The same 4 tools for Claude, Cursor, VS Code and other MCP clients |
| **Confluence page** | Dated, versioned traceability matrix to use as audit evidence |

## How it decides

The rules engine ([src/trace/engine.js](src/trace/engine.js)) is deterministic and unit-tested. The AI explains its verdicts and never makes them.

| Role | Issue type | …or label |
|---|---|---|
| Requirement | `Requirement` | `requirement` |
| Risk / hazard | `Risk`, `Hazard` | `risk`, `hazard` |
| Test case | `Test`, `Test Case` | `test-case`, `verification` |
| Implementation | anything else | — |

Any issue link connects two items. A test passes when it is in a *Done* status and has no `test-failed` label. A risk is high severity with the label `severity-high`/`severity-critical` or priority High/Highest.

Blocking rules: requirement not implemented, not verified, test failed, tests not run, and (for high-severity risks) risk unmitigated or mitigation unverified. Warnings: stale verification (requirement edited after its last passing test), untraced change, and normal-severity risk gaps.

## Setup (about 20 minutes)

1. **Node.js 22.23.4+ or 24.22.1+** (Forge CLI 16 refuses older versions):
   ```powershell
   winget upgrade OpenJS.NodeJS.LTS
   ```
2. **Forge CLI**
   ```powershell
   npm install -g @forge/cli@latest
   ```
3. **Free developer site** at https://developer.atlassian.com/platform/forge/getting-started/ with Jira and Confluence. In admin, **activate Rovo** for the site.
4. **Log in**, using an API token from https://id.atlassian.com/manage-profile/security/api-tokens:
   ```powershell
   forge login
   ```
5. **Register, deploy and install** (from this folder):
   ```powershell
   npm install
   ```
   ```powershell
   forge register
   ```
   ```powershell
   forge deploy
   ```
   ```powershell
   forge install --product jira
   ```
   ```powershell
   forge install --product confluence
   ```
6. **Demo data.** Run the seed. It creates the `PUMP` project if it doesn't exist (company-managed Scrum, so you need Jira admin rights), then asks for your email and a *classic* API token. You type the token hidden.
   ```powershell
   npm run seed -- --site <your-site>.atlassian.net
   ```
   Open **PUMP → Apps → TraceReady** and select release **2.1**.
   No Rovo on your site? Run `forge site provision` to get a free 90-day demo site with Rovo, then `forge install --demo-site`.
7. **MCP (bonus).**
   - **Enable the tools.** In Atlassian Administration go to Apps → Sites → *your site* → Connected apps, search for `traceready` and expand it. For **each** installation (Jira and Confluence), open View app details → Tools → *Expose tools to MCP-compatible apps* → **Enable tools**.
   - **Connect a client.** Point any MCP client at `https://mcp.atlassian.com/forge/<appId>` (streamable HTTP, OAuth 2.1). `<appId>` is the UUID at the end of `app.id` in `manifest.yml`. For Claude Code, run `claude mcp add --transport http traceready https://mcp.atlassian.com/forge/<appId>`, then `/mcp` to sign in.
   - **Tool names.** Outside production, tool names carry the environment, e.g. `get-release-readiness_development`.
   - **End-to-end check without installing a client.** It registers a throwaway OAuth client, prints a consent link, then calls every tool:
     ```powershell
     npm run mcp:smoke -- --publish <SPACE KEY>
     ```

## Development

```powershell
npm test
```
```powershell
forge tunnel
```

`npm test` runs the engine unit tests (no Atlassian site needed). `forge tunnel` runs the app functions locally against your site.

## Project layout

```
manifest.yml               Forge modules: rovo:agent, action×4, rovo:mcp, jira:projectPage, jira:issuePanel
src/index.js               Rovo action handlers + UI resolver
src/service.js             fetch → analyse → shape
src/jira.js                Jira REST (asUser, paginated, validated keys)
src/confluence.js          Confluence v2 page create/update
src/trace/engine.js        pure rules engine
src/trace/report.js        Confluence storage-format report
src/frontend/*.jsx         UI Kit project page + issue panel
scripts/demo-data.js       synthetic infusion-pump dataset
scripts/seed-demo.js       pushes the dataset into Jira
test/engine.test.js        unit tests
```

## Privacy and security

All Atlassian calls use `asUser()`, so people only see what their Jira and Confluence permissions allow. No data leaves Atlassian and no external LLM is called. Project, issue and space keys are validated before they reach JQL or REST paths.
