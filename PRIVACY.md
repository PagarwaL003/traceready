# TraceReady privacy policy

Last updated: 14 December 2026

TraceReady is an Atlassian Forge app made by TraceReady Labs. It checks whether a Jira release is traceable (risk → requirement → implementation → test) and can publish that result to Confluence. This page explains what data the app touches.

## Where the app runs

TraceReady runs entirely on Atlassian Forge, inside Atlassian's cloud. It has no servers of its own and makes no calls to anything outside Atlassian. The manifest declares no external network access (no `egress` permissions).

## What it reads

When you open the TraceReady dashboard or issue panel, or ask the Rovo agent or an MCP client a question, the app reads:

- Jira issues, their links, statuses, labels, priorities and fix versions in the project you ask about
- Jira project and release (version) details
- Confluence spaces and pages, only when you publish the traceability matrix

Every read is made **as you**, the signed-in user. The app sees only what you are already allowed to see in Jira and Confluence.

## What it writes

Only when you ask it to publish, TraceReady creates or updates one Confluence page, "Traceability matrix – <project> <release>", in the space you choose. The page lists issue keys, summaries, statuses and the gaps found. It does not include anyone's name, email or account ID.

## What it stores

Nothing. TraceReady uses no Forge storage, database or cache. Each result is calculated when you ask and then discarded. It does not copy personal data, such as account IDs, anywhere.

## Logs

If something unexpected goes wrong, the app writes the error to the standard Forge app logs. Atlassian keeps those logs, and only the app's developers can see them. They can include the error message returned by a Jira or Confluence API. The app does not log issue contents on purpose.

## Rovo and MCP clients

When you use the TraceReady Auditor agent in Rovo, or connect an MCP client such as an AI assistant, the app's results go to that AI tool so it can answer you. Atlassian's terms cover how Rovo handles that data. The MCP client's own terms cover the client.

## Your choices

An administrator can uninstall TraceReady at any time from the site's Connected apps page. Because the app stores nothing, uninstalling leaves nothing behind. Confluence pages you chose to publish stay in Confluence until you delete them.

## Contact

Questions or problems: open an issue at <https://github.com/PagarwaL003/traceready/issues>.
