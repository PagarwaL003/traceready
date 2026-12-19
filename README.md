# TraceReady: ship regulated software with confidence

TraceReady is a Forge app for Jira, Confluence and Rovo. It proves, from your Jira links, that a release is **audit-ready**: every risk is controlled by a requirement, every requirement is implemented and verified, and every test passed after the last change.

Built for **Codegeist 2026**, track *Apps for Specialized Industries*, bonus *Best app with Atlassian MCP*.

| Surface | What it does |
|---|---|
| **Jira project page** "TraceReady" | Release picker, READY / NOT READY verdict, score, coverage bars, gaps with fixes, traceability matrix, risk table, one-click publish to Confluence |
| **Jira issue panel** "Traceability" | Shows the risk → requirement → implementation → test chain for the open issue |
| **Rovo agent** "TraceReady Auditor" | "Is release 2.1 ready?", "What should we fix first?", "Explain PUMP-4" |
| **Rovo MCP server** "TraceReady" | The same 4 tools for Claude, Cursor, VS Code and other MCP clients |
| **Agent skill** [traceready-release-audit](skills/traceready-release-audit/SKILL.md) | Teaches any MCP agent the audit workflow: check, prioritise, explain, publish only on request |
| **Confluence page** | Dated, versioned traceability matrix to use as audit evidence |

## Try it (judges and evaluators)

You need an Atlassian Cloud site with **Jira and Confluence** where you are a site admin. Rovo must be active to use the agent.

1. **Install.** Open the TraceReady installation link from the Devpost submission and select **Get app**. Choose your site, keep both **Jira** and **Confluence** ticked, and select **Install**.
   If one of them shows *Installation failed*, select **Install** again. The second attempt installs only the missing one. This happens occasionally when both install at the same moment.
   A site can hold only one copy of the app. If you see *App already installed on this site*, uninstall the existing TraceReady first.
2. **Add test data.** Choose one of the two options.
   - **Option A: the full demo** (needs Node.js 22+). This creates the `PUMP` infusion-pump project with 15 issues and planted gaps. Creating the project needs Jira admin rights. The script asks for your email and a *classic* API token. You type the token hidden, and it is held only in memory for this run.
     ```powershell
     git clone https://github.com/PagarwaL003/traceready
     ```
     ```powershell
     cd traceready
     ```
     ```powershell
     npm run seed -- --site <your-site>.atlassian.net
     ```
   - **Option B: by hand** (about 5 minutes, no tools needed). In a new, empty Jira project (Jira may call it a *space*; any template works), create four work items:
     - **A** "Pump shall stop within 2 s on occlusion", with the label `requirement`.
     - **B** "Implement occlusion stop", with no label, linked to A.
     - **C** "Hazard: undetected occlusion", with the labels `risk` and `severity-high`, linked to A.
     - **D** "TC-1 Verify occlusion stop", with the label `test-case`, linked to A.

     Create and link everything first, then move **D** to **Done** as the very last step. The order matters: a change to A after its test has passed counts as a stale verification (a warning).
3. **Look.** In Jira, open the project and select its **TraceReady** tab. The first time, you may find it under the **More** tab menu.
   - **Option A:** pick release **2.1**. You should see **NOT READY, 43%**, with 4 blocking gaps and 2 warnings. Open **PUMP-4** to see the *Traceability* panel.
   - **Option B:** keep **All issues** selected. You should see **READY, 100%**. Now add the label `test-failed` to D and select **Re-check**. The verdict changes to **NOT READY, 0%**: the test failed, and the high-severity hazard's mitigation is no longer verified. Open A to see the *Traceability* panel.
4. **Ask Rovo.** Open Rovo, choose the **TraceReady Auditor** agent and ask: *"Is release 2.1 of project PUMP ready to ship?"*, *"Explain PUMP-4"* or *"Publish the traceability matrix for PUMP 2.1 to space &lt;KEY&gt;"*. With Option B, use your project key and leave out the release. The agent may be listed twice, once for each product install. Either one works.
5. **Connect an MCP client (bonus).** Follow step 7 of [Setup](#setup-about-20-minutes): enable the tools on both installations, then connect a client.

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

### Where the rules come from

Each rule checks something an auditor asks for. The clause references help you find the requirement in the standard; they are not a compliance claim, and TraceReady does not replace your quality system or regulatory sign-off.

| TraceReady rule | What an auditor asks | Related clause |
|---|---|---|
| `RISK_UNMITIGATED`, `RISK_MITIGATION_UNVERIFIED` | Is every risk control implemented and verified? | ISO 14971:2019 §7.2; IEC 62304 §7.3.1 |
| `REQ_NOT_IMPLEMENTED`, `REQ_NOT_VERIFIED`, `TEST_NOT_RUN`, `TEST_FAILED` | Is every requirement implemented and covered by a passing test? | IEC 62304 §5.1.1 c), §5.7 |
| `STALE_VERIFICATION` | Was it tested again after it changed? | IEC 62304 §5.7.3 *Retest after changes* |
| `UNTRACED_CHANGE` | Can every change be traced to a requirement? | IEC 62304 §8.2.4 *Provide means for traceability of change* |
| Confluence traceability matrix | Show me the traceability, hazard to verification | IEC 62304 §7.3.3 *Document traceability* |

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
   These commands use the *development* environment, so the app shows "(DEVELOPMENT)" in its title. To ship, deploy to production and share it from the developer console (Distribution → Sharing). That gives you an installation link:
   ```powershell
   forge deploy -e production
   ```
   A site holds one environment of the app at a time. Uninstall the development copy before installing production on the same site.
6. **Demo data.** Run the seed. It creates the `PUMP` project if it doesn't exist (company-managed Scrum, so you need Jira admin rights), then asks for your email and a *classic* API token. You type the token hidden.
   ```powershell
   npm run seed -- --site <your-site>.atlassian.net
   ```
   Open the **PUMP** project, select its **TraceReady** tab (under **More** the first time) and select release **2.1**.
   No Rovo on your site? Run `forge site provision` to get a free 90-day demo site with Rovo, then `forge install --demo-site`.
7. **MCP (bonus).**
   - **Enable the tools.** In Atlassian Administration go to Apps → Sites → *your site* → Connected apps, search for `traceready` and expand it. For **each** installation (Jira and Confluence), open View app details → Tools → *Expose tools to MCP-compatible apps* → **Enable tools**.
   - **Connect a client.** Point any MCP client at `https://mcp.atlassian.com/forge/<appId>` (streamable HTTP, OAuth 2.1). `<appId>` is the UUID at the end of `app.id` in `manifest.yml`. The first call opens Atlassian's consent page, where you choose your site.
     - **Claude Code:** `claude mcp add --transport http traceready https://mcp.atlassian.com/forge/<appId>`, then `/mcp` to sign in.
     - **Claude desktop or claude.ai:** Settings → Connectors → *Add custom connector*, and paste the URL.
     - **VS Code:** add to `.vscode/mcp.json`: `{ "servers": { "traceready": { "type": "http", "url": "https://mcp.atlassian.com/forge/<appId>" } } }`
     - **Cursor:** add to `~/.cursor/mcp.json`: `{ "mcpServers": { "traceready": { "url": "https://mcp.atlassian.com/forge/<appId>" } } }`
   - **Add the agent skill (optional).** [skills/traceready-release-audit](skills/traceready-release-audit/SKILL.md) tells the agent how to use the tools: report the verdict exactly as returned, fix the riskiest gaps first, re-check after each fix, and publish only when asked. For Claude Code, copy the folder to `~/.claude/skills/`. Other clients that read Agent Skills load the same `SKILL.md`.
   - **Tool names.** In production the tools are `get-release-readiness`, `list-trace-gaps`, `get-issue-trace` and `publish-trace-matrix`. Other environments add a suffix, e.g. `get-release-readiness_development`.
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
scripts/mcp-smoke.js       end-to-end MCP check (OAuth + every tool)
skills/                    agent skill for MCP clients
test/engine.test.js        unit tests
```

## Privacy and security

All Atlassian calls use `asUser()`, so people only see what their Jira and Confluence permissions allow. The app stores nothing, declares no external egress and calls no external LLM. Project, issue and space keys are validated before they reach JQL or REST paths. If you connect an MCP client, that client receives the tool results you ask for. See [PRIVACY.md](PRIVACY.md) for the full privacy policy.

## License

[MIT](LICENSE)
