#!/usr/bin/env node
/**
 * End-to-end check of TraceReady's MCP server, used the way an external MCP client uses it.
 *
 *   npm run mcp:smoke -- [--project PUMP] [--release 2.1] [--issue PUMP-4] [--publish ENGS]
 *
 * 1. Discovers the OAuth server from the MCP endpoint (RFC 9728) and registers a throwaway
 *    public client (dynamic client registration, PKCE).
 * 2. Prints a consent URL. You open it, pick the site and approve; the browser then returns to a
 *    local callback on localhost.
 * 3. Over MCP (streamable HTTP): initialize -> tools/list -> tools/call for every read tool, plus a
 *    call with an unknown project. The publish tool runs only with --publish <SPACE KEY>.
 *
 * Needs an org admin to switch on "Expose tools to MCP-compatible apps" for TraceReady first
 * (Atlassian Administration > Apps > Sites > your site > Connected apps > traceready).
 * Tokens stay in memory and are never printed or written to disk.
 */
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';

const argValue = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};
const PROJECT = argValue('--project', 'PUMP');
const RELEASE = argValue('--release', '2.1');
const ISSUE = argValue('--issue', `${PROJECT}-4`);
const PUBLISH_SPACE = argValue('--publish', null);
const CONSENT_TIMEOUT_MS = 15 * 60 * 1000;

const manifest = fs.readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8');
const appId = (manifest.match(/app\/([0-9a-f-]{36})/) || [])[1];
if (!appId) {
  console.error('Could not find app.id in manifest.yml. Run forge register first.');
  process.exit(1);
}
const MCP_URL = `https://mcp.atlassian.com/forge/${appId}`;

const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const short = (s, n = 900) => (s.length > n ? `${s.slice(0, n)} …(${s.length - n} more chars)` : s);

async function getJson(url, init) {
  const res = await fetch(url, init);
  const text = await res.text();
  if (!res.ok) throw new Error(`${init && init.method ? init.method : 'GET'} ${url} -> ${res.status}: ${short(text, 400)}`);
  return JSON.parse(text);
}

/** RFC 9728 -> RFC 8414: from the MCP endpoint to the authorization server's metadata. */
async function discover() {
  const probe = await fetch(MCP_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'ping' }),
  });
  const header = probe.headers.get('www-authenticate') || '';
  const prmUrl = (header.match(/resource_metadata="([^"]+)"/) || [])[1];
  if (probe.status !== 401 || !prmUrl) throw new Error(`Expected 401 with resource_metadata from ${MCP_URL}, got ${probe.status}`);
  const prm = await getJson(prmUrl);
  const issuer = new URL(prm.authorization_servers[0]);
  const asMeta = await getJson(`${issuer.origin}/.well-known/oauth-authorization-server${issuer.pathname}`);
  return { resource: prm.resource, asMeta };
}

/** Local callback server; resolves with the authorization code. */
function startCallbackServer(expectedState) {
  let resolveCode;
  let rejectCode;
  const code = new Promise((res, rej) => { resolveCode = res; rejectCode = rej; });
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname !== '/callback') { res.writeHead(404).end(); return; }
    const err = url.searchParams.get('error');
    const ok = !err && url.searchParams.get('state') === expectedState && url.searchParams.get('code');
    res.writeHead(ok ? 200 : 400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(ok ? 'TraceReady MCP smoke test: authorised. You can close this tab.' : `Authorisation failed: ${err || 'state mismatch'}`);
    if (ok) resolveCode(url.searchParams.get('code'));
    else rejectCode(new Error(`Authorisation failed: ${err || 'state mismatch'} ${url.searchParams.get('error_description') || ''}`));
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port, code }));
  });
}

async function authorise() {
  const { resource, asMeta } = await discover();
  const state = b64url(crypto.randomBytes(16));
  const { server, port, code } = await startCallbackServer(state);
  const redirectUri = `http://localhost:${port}/callback`;

  const client = await getJson(asMeta.registration_endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      client_name: 'TraceReady MCP smoke test',
      redirect_uris: [redirectUri],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    }),
  });

  const verifier = b64url(crypto.randomBytes(32));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  const authUrl = new URL(asMeta.authorization_endpoint);
  for (const [k, v] of Object.entries({
    response_type: 'code',
    client_id: client.client_id,
    redirect_uri: redirectUri,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
    resource,
  })) authUrl.searchParams.set(k, v);

  console.log('\nOpen this URL, choose your site and approve access:\n');
  console.log(authUrl.toString());
  console.log(`\nWaiting for the browser to return to localhost:${port} (up to 15 minutes)...`);

  const timer = setTimeout(() => { console.error('Timed out waiting for consent.'); process.exit(1); }, CONSENT_TIMEOUT_MS);
  let authCode;
  try {
    authCode = await code;
  } finally {
    clearTimeout(timer);
    server.close();
  }

  const token = await getJson(asMeta.token_endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: authCode,
      redirect_uri: redirectUri,
      client_id: client.client_id,
      code_verifier: verifier,
      resource,
    }),
  });
  console.log(`Authorised (token type ${token.token_type}, expires in ${token.expires_in}s).`);
  return token.access_token;
}

/** Minimal streamable-HTTP MCP session. Responses may be plain JSON or an SSE stream. */
function mcpSession(accessToken) {
  let sessionId = null;
  let nextId = 1;
  return async function rpc(method, params, { notification = false } = {}) {
    const headers = {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': '2025-06-18',
    };
    if (sessionId) headers['Mcp-Session-Id'] = sessionId;
    const id = notification ? undefined : nextId++;
    const res = await fetch(MCP_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify({ jsonrpc: '2.0', ...(id ? { id } : {}), method, ...(params ? { params } : {}) }),
    });
    sessionId = res.headers.get('mcp-session-id') || sessionId;
    const text = await res.text();
    if (notification) return null;
    if (!res.ok) throw new Error(`${method} -> HTTP ${res.status}: ${short(text, 400)}`);
    const messages = (res.headers.get('content-type') || '').includes('text/event-stream')
      ? text.split('\n').filter((l) => l.startsWith('data:')).map((l) => JSON.parse(l.slice(5)))
      : [JSON.parse(text)];
    const reply = messages.find((m) => m.id === id);
    if (!reply) throw new Error(`${method}: no response with id ${id}`);
    if (reply.error) throw new Error(`${method}: ${reply.error.code} ${reply.error.message}`);
    return reply.result;
  };
}

const textOf = (result) => (result.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');

async function main() {
  console.log(`TraceReady MCP smoke test\nEndpoint: ${MCP_URL}`);
  const rpc = mcpSession(await authorise());

  const init = await rpc('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'traceready-mcp-smoke', version: '1.0.0' },
  });
  console.log(`\nServer: ${init.serverInfo ? `${init.serverInfo.name} ${init.serverInfo.version || ''}` : '(no serverInfo)'}, protocol ${init.protocolVersion}`);
  await rpc('notifications/initialized', undefined, { notification: true });

  const { tools = [] } = await rpc('tools/list', {});
  console.log(`\ntools/list -> ${tools.length} tool(s)`);
  for (const t of tools) {
    const props = Object.keys((t.inputSchema && t.inputSchema.properties) || {});
    console.log(`  - ${t.name}(${props.join(', ')}): ${short(t.description || '', 110)}`);
  }
  // Forge suffixes tool names with the environment outside production, e.g. get-release-readiness_development.
  const tool = (key) => tools.find((t) => t.name === key || t.name.startsWith(`${key}_`));

  const calls = [
    ['get-release-readiness', { projectKey: PROJECT, fixVersion: RELEASE }],
    ['list-trace-gaps', { projectKey: PROJECT, fixVersion: RELEASE, severity: 'blocking' }],
    ['get-issue-trace', { issueKey: ISSUE }],
    ['get-release-readiness', { projectKey: 'NOSUCHPROJ' }],
  ];
  if (PUBLISH_SPACE) calls.push(['publish-trace-matrix', { projectKey: PROJECT, fixVersion: RELEASE, spaceKey: PUBLISH_SPACE }]);

  let failures = 0;
  for (const [key, args] of calls) {
    const t = tool(key);
    if (!t) { console.log(`\n✗ ${key}: not in tools/list`); failures++; continue; }
    try {
      const result = await rpc('tools/call', { name: t.name, arguments: args });
      console.log(`\n${result.isError ? '✗' : '✓'} ${t.name} ${JSON.stringify(args)}${result.isError ? ' (isError)' : ''}`);
      console.log(short(textOf(result)));
      if (result.isError) failures++;
    } catch (e) {
      console.log(`\n✗ ${t.name} ${JSON.stringify(args)}: ${e.message}`);
      failures++;
    }
  }
  if (!PUBLISH_SPACE) console.log('\n(publish-trace-matrix skipped; pass --publish <SPACE KEY> to include it)');
  console.log(`\n${failures ? `${failures} call(s) failed` : 'All MCP calls succeeded.'}`);
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error(`\n${e.message}`);
  process.exit(1);
});
