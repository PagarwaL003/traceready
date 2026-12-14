import api, { route } from '@forge/api';
import { normalizeIssue } from './trace/engine.js';

const FIELDS = ['summary', 'issuetype', 'status', 'labels', 'issuelinks', 'fixVersions', 'updated', 'resolutiondate', 'statuscategorychangedate', 'priority'];
export const MAX_ISSUES = 1000;

/** An error whose message is safe and useful to show to the user / agent. */
export class UserError extends Error {}

/** Jira project keys are letters, digits and underscores. Reject anything else (prevents JQL injection). */
export function assertProjectKey(projectKey) {
  if (typeof projectKey !== 'string' || !/^[A-Za-z][A-Za-z0-9_]{0,99}$/.test(projectKey)) {
    throw new UserError(`"${projectKey}" is not a valid Jira project key.`);
  }
  return projectKey.toUpperCase();
}

export function assertIssueKey(issueKey) {
  if (typeof issueKey !== 'string' || !/^[A-Za-z][A-Za-z0-9_]*-\d+$/.test(issueKey)) {
    throw new UserError(`"${issueKey}" is not a valid Jira issue key.`);
  }
  return issueKey.toUpperCase();
}

/** asUser() so results respect the caller's Jira permissions. */
const client = () => api.asUser();

async function json(res, what) {
  if (res.ok) return res.json();
  if (res.status === 401 || res.status === 403) throw new UserError(`You do not have permission to ${what}.`);
  if (res.status === 404) throw new UserError(`Not found while trying to ${what}.`);
  throw new Error(`Jira returned ${res.status} while trying to ${what}: ${await res.text()}`);
}

const projectMissing = (key) =>
  new UserError(`Project ${key} was not found, or you do not have permission to browse it. Check the project key.`);

/**
 * The issue search returns an empty list (or a 400) for a project that does not exist, which would
 * read as "0 requirements, NOT READY". Confirm the project is there so the caller gets a clear message instead.
 */
async function assertProjectVisible(key) {
  const res = await client().requestJira(route`/rest/api/3/project/${key}`, { headers: { Accept: 'application/json' } });
  if (res.status === 404) throw projectMissing(key);
  await json(res, `read project ${key}`);
}

/** All issues of a project (paginated, capped at MAX_ISSUES), normalised for the engine. */
export async function fetchProjectIssues(projectKey) {
  const key = assertProjectKey(projectKey);
  const issues = [];
  let nextPageToken;
  let truncated = false;
  do {
    const body = {
      jql: `project = "${key}" ORDER BY key ASC`,
      fields: FIELDS,
      maxResults: 100,
      ...(nextPageToken ? { nextPageToken } : {}),
    };
    const res = await client().requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (res.status === 400) await assertProjectVisible(key);
    const page = await json(res, `read issues in project ${key}`);
    issues.push(...(page.issues || []).map(normalizeIssue));
    nextPageToken = page.nextPageToken;
    if (issues.length >= MAX_ISSUES && nextPageToken) {
      truncated = true;
      break;
    }
  } while (nextPageToken);
  if (!issues.length) await assertProjectVisible(key);
  return { issues, truncated };
}

/** Release names for a project, unreleased first. */
export async function fetchVersions(projectKey) {
  const key = assertProjectKey(projectKey);
  const res = await client().requestJira(route`/rest/api/3/project/${key}/versions`, {
    headers: { Accept: 'application/json' },
  });
  if (res.status === 404) throw projectMissing(key);
  const versions = await json(res, `read releases of project ${key}`);
  return versions
    .filter((v) => !v.archived)
    .sort((a, b) => Number(a.released) - Number(b.released))
    .map((v) => ({ id: v.id, name: v.name, released: !!v.released, releaseDate: v.releaseDate || null }));
}

/** Site base URL, used to build issue links in Confluence pages. */
export async function fetchBaseUrl() {
  const res = await client().requestJira(route`/rest/api/3/serverInfo`, { headers: { Accept: 'application/json' } });
  const info = await json(res, 'read site information');
  return info.baseUrl;
}
