/**
 * Forge entry points.
 *  - Rovo actions (also exposed as Rovo MCP tools): getReleaseReadiness, listTraceGaps,
 *    getIssueTrace, publishTraceMatrix
 *  - UI resolver for the Jira project page and issue panel: handler
 */
import Resolver from '@forge/resolver';
import {
  readiness, compactForAgent, issueTrace, publishMatrix, listVersions, resolveProjectKey,
} from './service.js';
import { UserError } from './jira.js';

/** Turn known errors into a message the agent can relay; log the rest. */
async function safely(fn) {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof UserError) return { error: e.message };
    console.error('TraceReady error', e);
    return { error: 'TraceReady hit an unexpected error. Please try again or check the app logs.' };
  }
}

const ctx = (payload) => (payload && payload.context) || {};

// ---------------------------------------------------------------- Rovo actions

export async function getReleaseReadiness(payload) {
  return safely(async () => {
    const projectKey = resolveProjectKey({ projectKey: payload.projectKey, context: ctx(payload) });
    const result = await readiness({ projectKey, fixVersion: payload.fixVersion });
    return compactForAgent(result);
  });
}

export async function listTraceGaps(payload) {
  return safely(async () => {
    const projectKey = resolveProjectKey({ projectKey: payload.projectKey, context: ctx(payload) });
    const result = await readiness({ projectKey, fixVersion: payload.fixVersion });
    const severity = payload.severity ? String(payload.severity).toLowerCase() : null;
    const gaps = severity ? result.gaps.filter((g) => g.severity === severity) : result.gaps;
    return {
      projectKey: result.projectKey,
      release: result.scope.fixVersion || 'all issues',
      verdict: result.summary.readiness,
      count: gaps.length,
      gaps: gaps.slice(0, 100),
    };
  });
}

export async function getIssueTrace(payload) {
  return safely(async () => {
    const c = ctx(payload);
    const issueKey = payload.issueKey || (c.jira && c.jira.issueKey);
    if (!issueKey) throw new UserError('Which issue should I trace? Please give an issue key, for example PUMP-1.');
    return issueTrace({ issueKey });
  });
}

export async function publishTraceMatrix(payload) {
  return safely(async () => {
    const projectKey = resolveProjectKey({ projectKey: payload.projectKey, context: ctx(payload) });
    return publishMatrix({ projectKey, fixVersion: payload.fixVersion, spaceKey: payload.spaceKey });
  });
}

// ----------------------------------------------------------------- UI resolver

const resolver = new Resolver();

const extProject = (req) => {
  const ext = (req.context && req.context.extension) || {};
  return (ext.project && ext.project.key) || req.payload.projectKey;
};

resolver.define('getVersions', (req) => safely(() => listVersions(extProject(req))));

resolver.define('getReadiness', (req) =>
  safely(() => readiness({ projectKey: extProject(req), fixVersion: req.payload.fixVersion || null })));

resolver.define('getIssueTrace', (req) => {
  const ext = (req.context && req.context.extension) || {};
  const issueKey = (ext.issue && ext.issue.key) || req.payload.issueKey;
  return safely(() => issueTrace({ issueKey }));
});

resolver.define('publish', (req) =>
  safely(() => publishMatrix({
    projectKey: extProject(req),
    fixVersion: req.payload.fixVersion || null,
    spaceKey: req.payload.spaceKey,
  })));

export const handler = resolver.getDefinitions();
