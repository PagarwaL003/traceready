import api, { route } from '@forge/api';
import { UserError } from './jira.js';

const client = () => api.asUser();
const HEADERS = { Accept: 'application/json', 'Content-Type': 'application/json' };

export function assertSpaceKey(spaceKey) {
  if (typeof spaceKey !== 'string' || !/^~?[A-Za-z0-9_]{1,255}$/.test(spaceKey)) {
    throw new UserError(`"${spaceKey}" is not a valid Confluence space key.`);
  }
  return spaceKey;
}

async function json(res, what) {
  if (res.ok) return res.json();
  if (res.status === 401 || res.status === 403) {
    throw new UserError(`You do not have permission to ${what}. Is TraceReady installed in Confluence on this site?`);
  }
  if (res.status === 404) throw new UserError(`Not found while trying to ${what}.`);
  throw new Error(`Confluence returned ${res.status} while trying to ${what}: ${await res.text()}`);
}

async function findSpaceId(spaceKey) {
  const res = await client().requestConfluence(route`/wiki/api/v2/spaces?keys=${spaceKey}`, { headers: HEADERS });
  const data = await json(res, `read Confluence space ${spaceKey}`);
  const space = (data.results || [])[0];
  if (!space) throw new UserError(`Confluence space "${spaceKey}" was not found or you cannot see it.`);
  return space.id;
}

async function findPage(spaceId, title) {
  const res = await client().requestConfluence(
    route`/wiki/api/v2/pages?space-id=${spaceId}&title=${title}&status=current`,
    { headers: HEADERS },
  );
  const data = await json(res, 'look for an existing traceability page');
  return (data.results || [])[0] || null;
}

const pageUrl = (page) => {
  const links = page._links || {};
  return links.base && links.webui ? `${links.base}${links.webui}` : links.webui || null;
};

/** Create the page, or add a new version if a page with the same title exists. */
export async function upsertPage({ spaceKey, title, storage, versionMessage }) {
  assertSpaceKey(spaceKey);
  const spaceId = await findSpaceId(spaceKey);
  const existing = await findPage(spaceId, title);
  const body = { representation: 'storage', value: storage };

  if (existing) {
    const res = await client().requestConfluence(route`/wiki/api/v2/pages/${existing.id}`, {
      method: 'PUT',
      headers: HEADERS,
      body: JSON.stringify({
        id: existing.id,
        status: 'current',
        title,
        body,
        version: { number: ((existing.version && existing.version.number) || 1) + 1, message: versionMessage },
      }),
    });
    const page = await json(res, 'update the traceability page');
    return { id: page.id, title, url: pageUrl(page), created: false, version: page.version && page.version.number };
  }

  const res = await client().requestConfluence(route`/wiki/api/v2/pages`, {
    method: 'POST',
    headers: HEADERS,
    body: JSON.stringify({ spaceId, status: 'current', title, body }),
  });
  const page = await json(res, 'create the traceability page');
  return { id: page.id, title, url: pageUrl(page), created: true, version: 1 };
}
