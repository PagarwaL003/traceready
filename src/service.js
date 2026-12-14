import { analyze, traceIssue } from './trace/engine.js';
import { renderMatrixStorage, pageTitle } from './trace/report.js';
import {
  fetchProjectIssues, fetchVersions, fetchBaseUrl, assertProjectKey, assertIssueKey, UserError, MAX_ISSUES,
} from './jira.js';
import { upsertPage } from './confluence.js';

/** Pick the project key from an explicit input, an issue key, or the Jira context. */
export function resolveProjectKey({ projectKey, issueKey, context } = {}) {
  if (projectKey) return assertProjectKey(String(projectKey).trim());
  if (issueKey) return assertIssueKey(String(issueKey).trim()).split('-')[0];
  const ctxKey = context && context.jira && context.jira.projectKey;
  if (ctxKey) return assertProjectKey(ctxKey);
  throw new UserError('Which Jira project should I check? Please give a project key, for example PUMP.');
}

async function checkVersion(projectKey, fixVersion) {
  if (!fixVersion) return null;
  const versions = await fetchVersions(projectKey);
  const wanted = String(fixVersion).trim();
  const match = versions.find((v) => v.name === wanted) || versions.find((v) => v.name.toLowerCase() === wanted.toLowerCase());
  if (!match) {
    const names = versions.map((v) => v.name).join(', ') || 'none';
    throw new UserError(`Release "${wanted}" does not exist in ${projectKey}. Available releases: ${names}.`);
  }
  return match.name;
}

export async function listVersions(projectKey) {
  return fetchVersions(assertProjectKey(projectKey));
}

/** Full analysis for the dashboard. */
export async function readiness({ projectKey, fixVersion }) {
  const key = assertProjectKey(projectKey);
  const version = await checkVersion(key, fixVersion);
  const { issues, truncated } = await fetchProjectIssues(key);
  const analysis = analyze(issues, { fixVersion: version });
  return {
    projectKey: key,
    generatedAt: new Date().toISOString(),
    truncated,
    truncatedNote: truncated ? `Only the first ${MAX_ISSUES} issues were analysed.` : undefined,
    ...analysis,
  };
}

/** Smaller payload for AI agents: summary + gaps, matrix only as keys. */
export function compactForAgent(result, { maxGaps = 40 } = {}) {
  return {
    projectKey: result.projectKey,
    release: result.scope.fixVersion || 'all issues',
    verdict: result.summary.readiness,
    // Pre-formatted: the model otherwise prints the bare number ("43").
    traceabilityScore: `${result.summary.score}%`,
    summary: result.summary,
    blockingGaps: result.gaps.filter((g) => g.severity === 'blocking').slice(0, maxGaps),
    warnings: result.gaps.filter((g) => g.severity === 'warning').slice(0, maxGaps),
    matrix: result.matrix.map((r) => ({
      requirement: `${r.requirement.key} ${r.requirement.summary}`,
      implementedBy: r.implementation.map((i) => i.key),
      verifiedBy: r.tests.map((t) => `${t.key} (${t.result})`),
      controlsRisks: r.risks.map((x) => x.key),
      verdict: r.verdict,
    })),
    truncatedNote: result.truncatedNote,
    generatedAt: result.generatedAt,
  };
}

export async function issueTrace({ issueKey }) {
  const key = assertIssueKey(issueKey);
  const projectKey = key.split('-')[0];
  const { issues } = await fetchProjectIssues(projectKey);
  const trace = traceIssue(issues, key);
  if (!trace) throw new UserError(`Issue ${key} was not found or you cannot see it.`);
  return { projectKey, generatedAt: new Date().toISOString(), ...trace };
}

export async function publishMatrix({ projectKey, fixVersion, spaceKey, generatedBy }) {
  if (!spaceKey) throw new UserError('Which Confluence space should the traceability matrix go to? Please give a space key.');
  const result = await readiness({ projectKey, fixVersion });
  let baseUrl = null;
  try {
    baseUrl = await fetchBaseUrl();
  } catch (e) {
    // Links are a nice-to-have; publish without them rather than fail.
  }
  const title = pageTitle({ projectKey: result.projectKey, fixVersion: result.scope.fixVersion });
  const storage = renderMatrixStorage(result, {
    projectKey: result.projectKey, baseUrl, generatedAt: result.generatedAt, generatedBy,
  });
  const page = await upsertPage({
    spaceKey: String(spaceKey).trim(),
    title,
    storage,
    versionMessage: `TraceReady: ${result.summary.readiness}, score ${result.summary.score}%`,
  });
  return { page, verdict: result.summary.readiness, traceabilityScore: `${result.summary.score}%`, blocking: result.summary.blocking };
}
