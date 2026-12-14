#!/usr/bin/env node
/**
 * Populates a Jira project with the infusion-pump demo data.
 * If the project does not exist yet it is created (company-managed Scrum; needs Jira admin rights).
 *
 * Usage:
 *   npm run seed -- --site your-site.atlassian.net [--project PUMP] [--dry-run]
 * It then asks for your Atlassian email and a classic API token
 * (id.atlassian.com/manage-profile/security/api-tokens); the token is typed hidden.
 * For CI, set JIRA_SITE, JIRA_EMAIL, JIRA_API_TOKEN (and PROJECT_KEY) instead.
 *
 * The token is only held in memory for this run; it is never printed or stored.
 */
import readline from 'node:readline';
import { DEMO_ITEMS, DEMO_LINKS, DEMO_RELEASE, DEMO_STALE, labelsFor } from './demo-data.js';

const argValue = (name) => {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : undefined;
};
const normaliseSite = (s) => {
  const t = String(s || '').trim().replace(/\/+$/, '');
  return t && !/^https?:\/\//.test(t) ? `https://${t}` : t;
};

const DRY = process.argv.includes('--dry-run');
let site = normaliseSite(argValue('--site') || process.env.JIRA_SITE);
let email = process.env.JIRA_EMAIL;
let token = process.env.JIRA_API_TOKEN;
const projectKey = (argValue('--project') || process.env.PROJECT_KEY || 'PUMP').toUpperCase();
let auth = '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Ask on the terminal. With hidden, typed characters are not echoed (for the API token). */
function ask(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer.trim());
    });
    // The prompt is already printed; from here on, echo nothing.
    if (hidden) rl._writeToOutput = () => {};
  });
}

/** Fill in anything not given by flags or environment, then build the auth header. */
async function resolveCredentials() {
  if (DRY) return;
  const interactive = process.stdin.isTTY;
  if (!site && interactive) site = normaliseSite(await ask('Jira site (e.g. your-site.atlassian.net): '));
  if (!email && interactive) email = await ask('Atlassian account email: ');
  if (!token && interactive) token = await ask('Classic API token (typing is hidden): ', { hidden: true });
  if (!site || !email || !token) {
    console.error('Need a site, email and API token. Pass --site, or set JIRA_SITE, JIRA_EMAIL and JIRA_API_TOKEN.');
    process.exit(1);
  }
  auth = 'Basic ' + Buffer.from(`${email}:${token}`).toString('base64');
}

async function jira(method, path, body) {
  if (DRY) {
    console.log(`[dry-run] ${method} ${path}${body ? ' ' + JSON.stringify(body) : ''}`);
    return { key: `${projectKey}-?`, id: '0', transitions: [], fields: {} };
  }
  const res = await fetch(`${site}${path}`, {
    method,
    headers: { Authorization: auth, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const err = new Error(`${method} ${path} -> ${res.status}: ${await res.text()}`);
    err.status = res.status;
    throw err;
  }
  return res.status === 204 ? {} : res.json().catch(() => ({}));
}

// Company-managed Scrum: has the Task type and the "Relates" link type out of the box.
const SCRUM_TEMPLATE = 'com.pyxis.greenhopper.jira:gh-simplified-scrum-classic';

async function ensureProject() {
  if (DRY) return { id: '0' };
  try {
    return await jira('GET', `/rest/api/3/project/${projectKey}`);
  } catch (e) {
    if (e.status !== 404) throw e;
  }
  const me = await jira('GET', '/rest/api/3/myself');
  const created = await jira('POST', '/rest/api/3/project', {
    key: projectKey,
    name: process.env.PROJECT_NAME || 'Infusion Pump',
    projectTypeKey: 'software',
    projectTemplateKey: SCRUM_TEMPLATE,
    leadAccountId: me.accountId,
    assigneeType: 'UNASSIGNED',
  });
  console.log(`Created project ${projectKey} (company-managed Scrum)`);
  return created;
}

async function ensureVersion(projectId) {
  const versions = DRY ? [] : await jira('GET', `/rest/api/3/project/${projectKey}/versions`);
  if (versions.some((v) => v.name === DEMO_RELEASE)) return;
  await jira('POST', '/rest/api/3/version', { name: DEMO_RELEASE, projectId: Number(projectId) });
  console.log(`Created release ${DEMO_RELEASE}`);
}

async function transitionToDone(key) {
  const { transitions = [] } = await jira('GET', `/rest/api/3/issue/${key}/transitions`);
  const done = transitions.find((t) => t.to && t.to.statusCategory && t.to.statusCategory.key === 'done');
  if (!done) {
    if (!DRY) console.warn(`  ! no transition to a Done status for ${key}; move it manually`);
    return;
  }
  await jira('POST', `/rest/api/3/issue/${key}/transitions`, { transition: { id: done.id } });
}

async function main() {
  await resolveCredentials();
  console.log(`${DRY ? '[dry-run] ' : ''}Seeding project ${projectKey} on ${site || '(no site)'}`);
  const project = await ensureProject();
  await ensureVersion(project.id);

  const keyOf = {};
  for (const item of DEMO_ITEMS) {
    const fields = {
      project: { key: projectKey },
      issuetype: { name: 'Task' },
      summary: item.summary,
      labels: labelsFor(item),
    };
    if (item.fixVersion) fields.fixVersions = [{ name: item.fixVersion }];
    const created = await jira('POST', '/rest/api/3/issue', { fields });
    keyOf[item.ref] = created.key;
    console.log(`  ${item.ref.padEnd(3)} ${created.key}  ${item.summary}`);
  }

  for (const [a, b] of DEMO_LINKS) {
    await jira('POST', '/rest/api/3/issueLink', {
      type: { name: 'Relates' },
      inwardIssue: { key: keyOf[a] },
      outwardIssue: { key: keyOf[b] },
    });
  }
  console.log(`Linked ${DEMO_LINKS.length} pairs`);

  for (const item of DEMO_ITEMS.filter((i) => i.done)) await transitionToDone(keyOf[item.ref]);
  console.log('Moved implementation and tests to Done');

  // Edit stale requirements AFTER their tests were resolved, so TraceReady flags them.
  if (!DRY) await sleep(2000);
  for (const ref of DEMO_STALE) {
    const item = DEMO_ITEMS.find((i) => i.ref === ref);
    await jira('PUT', `/rest/api/3/issue/${keyOf[ref]}`, { fields: { summary: `${item.summary} (rev B)` } });
  }
  console.log('Revised stale requirement(s):', DEMO_STALE.map((r) => keyOf[r]).join(', '));
  console.log(`\nDone. Open Jira > ${projectKey} > Apps > TraceReady and select release ${DEMO_RELEASE}.`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
