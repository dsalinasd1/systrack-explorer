import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname, basename } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { VERSION, ExplorerError, initProfile, loadProfile, validateOrigin, createClient, verifyIdentity, buildPath,
  READ_ROUTES, redact, discover, readOperation, discoveryPlan, loadEnvironmentGraph } from '../skills/systrack-explorer/scripts/runtime.mjs';
import { DEMO_PROFILE, DEMO_ENV, demoFetch } from '../skills/systrack-explorer/scripts/demo.mjs';

const TENANT = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';
const SECRET = 'test-key-never-print-this';
const profile = { schemaVersion: 1, name: 'test-tenant', baseUrl: 'https://tenant.example', tenantId: TENANT, credential: { kind: 'systrack-api-key', env: 'SYSTRACK_TEST_KEY' } };
const env = { SYSTRACK_TEST_KEY: SECRET };
const identity = () => Response.json({ data: [{ customerId: TENANT, versionnumber: '11.9.0' }], status: [] });
const catalog = { schemaVersion: 1, version: VERSION, capabilities: READ_ROUTES.map((route, index) => ({ id: route.path === '/api/access' ? 'observed:tenant-identity' : 'test:' + index,
  title: route.kind, path: route.path, method: 'GET', internalOnly: false, aiDependency: 'none', locality: 'unknown' })) };
const referenceGraph = { nodes: catalog.capabilities.map(item => ({ id: item.id, kind: 'capability', label: item.title })), edges: [] };

async function workspace(t) {
  const directory = await mkdtemp(join(tmpdir(), 'systrack-explorer-test-'));
  t.after(async () => {
    const absolute = resolve(directory);
    assert.equal(dirname(absolute), resolve(tmpdir()));
    assert.ok(basename(absolute).startsWith('systrack-explorer-test-'));
    await rm(absolute, { recursive: true, force: true });
  });
  return directory;
}

test('origin validation rejects non-HTTPS and credential/path/query URLs', () => {
  assert.equal(validateOrigin('https://tenant.example/'), 'https://tenant.example');
  for (const url of ['http://tenant.example', 'https://user:password@tenant.example', 'https://tenant.example/api', 'https://tenant.example?key=x', 'https://tenant.example#x', 'not-a-url']) {
    assert.throws(() => validateOrigin(url), { code: 'INVALID_ORIGIN' });
  }
});

test('profiles store only credential references and cannot overwrite tenant binding', async t => {
  const stateDir = await workspace(t);
  const result = await initProfile({ name: 'demo-tenant', baseUrl: 'https://tenant.example', tenantId: TENANT, keyEnv: 'SYSTRACK_TEST_KEY', stateDir });
  const stored = await readFile(result.path, 'utf8');
  assert.equal(stored.includes(SECRET), false);
  assert.equal((await loadProfile('demo-tenant', stateDir)).credential.env, 'SYSTRACK_TEST_KEY');
  await assert.rejects(initProfile({ name: 'demo-tenant', baseUrl: 'https://other.example', tenantId: OTHER, keyEnv: 'SYSTRACK_TEST_KEY', stateDir }), { code: 'PROFILE_EXISTS' });
  await assert.rejects(loadProfile('../unsafe', stateDir), { code: 'INVALID_PROFILE_NAME' });
  await assert.rejects(initProfile({ name: 'demo', baseUrl: 'https://tenant.example', tenantId: TENANT, keyEnv: 'SYSTRACK_TEST_KEY', stateDir }), { code: 'RESERVED_PROFILE_NAME' });
});

test('plan requires no credential and shows only bounded GET metadata probes', () => {
  const result = discoveryPlan(profile, catalog);
  assert.equal(result.maximumRequests, 8);
  assert.equal(result.writes, false);
  assert.equal(result.invokesAI, false);
  assert.ok(result.requests.every(item => item.method === 'GET'));
  assert.equal(JSON.stringify(result).includes(SECRET), false);
});

test('client pins the origin, omits cookies, supplies key header, and rejects redirects', async () => {
  const calls = [];
  const client = createClient(profile, { env, fetchImpl: async (url, options) => {
    calls.push({ url, options }); return new Response(null, { status: 302, headers: { location: 'https://evil.example' } });
  } });
  await assert.rejects(client.request('/api/access'), { code: 'REDIRECT_REJECTED' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url.origin, profile.baseUrl);
  assert.equal(calls[0].options.headers['systrack-api-key'], SECRET);
  assert.equal(calls[0].options.redirect, 'manual');
  assert.equal(calls[0].options.credentials, 'omit');
  await assert.rejects(client.request('https://evil.example/api/access'), { code: 'INVALID_PATH' });
  await assert.rejects(client.request('//evil.example/api/access'), { code: 'INVALID_PATH' });
  await assert.rejects(client.request('/api/../admin'), { code: 'INVALID_PATH' });
  await assert.rejects(client.request('/api/%2e%2e/admin'), { code: 'INVALID_PATH' });
  await assert.rejects(client.request('/api/groups?token=secret'), { code: 'INVALID_PATH' });
});

test('wrong tenant blocks discovery after the identity request and writes no evidence', async t => {
  const stateDir = await workspace(t);
  let calls = 0;
  await assert.rejects(discover({ profile, catalog, referenceGraph, stateDir, clientOptions: { env, fetchImpl: async () => {
    calls++; return Response.json({ data: [{ customerId: OTHER, versionnumber: '11.9.0' }] });
  } } }), { code: 'TENANT_MISMATCH' });
  assert.equal(calls, 1);
  assert.deepEqual(await readdir(stateDir), []);
});

test('identity is checked again and a changed tenant withholds all discovery files', async t => {
  const stateDir = await workspace(t);
  let checks = 0;
  await assert.rejects(discover({ profile, catalog, referenceGraph, stateDir, clientOptions: { env, fetchImpl: async url => {
    if (url.pathname !== '/api/access') return Response.json({ data: [], status: [] });
    checks++;
    return Response.json({ data: [{ customerId: checks === 1 ? TENANT : OTHER, versionnumber: '11.9.0' }] });
  } } }), { code: 'TENANT_MISMATCH' });
  assert.equal(checks, 2);
  assert.deepEqual(await readdir(stateDir), []);
});

test('discovery preserves forbidden, not-found and unknown capabilities without treating them as absent', async t => {
  const stateDir = await workspace(t);
  const result = await discover({ profile, catalog, referenceGraph, stateDir, clientOptions: { env, fetchImpl: async url => {
    if (url.pathname === '/api/access') return identity();
    if (url.pathname === '/api/groups') return Response.json({}, { status: 403 });
    if (url.pathname === '/api/inventory') return Response.json({}, { status: 404 });
    return Response.json({ data: [], status: [] });
  } } });
  assert.equal(result.requestCount, 8);
  assert.equal(result.complete, false);
  const graph = JSON.parse(await readFile(join(result.outputDir, 'capability-graph.json')));
  const states = new Map(graph.capabilityStates.map(item => [item.operationId, item]));
  assert.equal(states.get('test:1').availability, 'permission-blocked');
  assert.equal(states.get('test:2').availability, 'unverified');
  assert.equal(states.get('test:2').observation.reason, 'NOT_FOUND_UNVERIFIED');
  assert.equal(states.get('test:7').availability, 'unverified');
  const ids = new Set(graph.nodes.map(node => node.id));
  assert.ok(graph.edges.every(edge => ids.has(edge.source) && ids.has(edge.target)));
});

test('rate limit skips remaining probes and still checks tenant binding', async t => {
  const stateDir = await workspace(t);
  const paths = [];
  const result = await discover({ profile, catalog, referenceGraph, stateDir, clientOptions: { env, fetchImpl: async url => {
    paths.push(url.pathname);
    return url.pathname === '/api/access' ? identity() : Response.json({}, { status: 429 });
  } } });
  assert.deepEqual(paths, ['/api/access', '/api/groups', '/api/access']);
  assert.equal(result.requestCount, 3);
  const evidence = JSON.parse(await readFile(join(result.outputDir, 'discovery-evidence.json')));
  assert.ok(evidence.observations.slice(2).every(item => item.reason.includes('skipped')));
});

test('oversized, malformed, application-error and non-JSON responses are rejected', async () => {
  const cases = [
    [() => new Response('x'.repeat(300), { headers: { 'content-type': 'application/json' } }), 'RESPONSE_TOO_LARGE'],
    [() => new Response('{}', { headers: { 'content-type': 'application/json', 'content-length': '10000' } }), 'RESPONSE_TOO_LARGE'],
    [() => new Response('{broken', { headers: { 'content-type': 'application/json' } }), 'INVALID_JSON'],
    [() => Response.json({ status: [{ message: SECRET }] }), 'PROVIDER_STATUS_ERROR'],
    [() => new Response('<html>sign in</html>', { headers: { 'content-type': 'text/html' } }), 'UNEXPECTED_CONTENT_TYPE'],
    [() => Response.json(null), 'INVALID_RESPONSE_SHAPE'],
  ];
  for (const [response, code] of cases) {
    const client = createClient(profile, { env, maxBytes: 200, fetchImpl: async () => response() });
    await assert.rejects(client.request('/api/access'), { code });
  }
});

test('timeouts, network errors and request budgets fail with redacted diagnostics', async () => {
  const timeoutClient = createClient(profile, { env, timeoutMs: 5, fetchImpl: async (_url, { signal }) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error(SECRET)))) });
  await assert.rejects(timeoutClient.request('/api/access'), { code: 'TIMEOUT' });
  const networkClient = createClient(profile, { env, fetchImpl: async () => { throw new Error('Secret was ' + SECRET); } });
  await assert.rejects(networkClient.request('/api/access'), error => error.code === 'NETWORK_ERROR' && !JSON.stringify(error).includes(SECRET) && !error.message.includes(SECRET));
  const budgetClient = createClient(profile, { env, maxRequests: 1, fetchImpl: async () => identity() });
  await budgetClient.request('/api/access');
  await assert.rejects(budgetClient.request('/api/access'), { code: 'REQUEST_BUDGET_EXCEEDED' });
});

test('redaction removes credentials in nested fields, keys, and echoed string values', async () => {
  const input = { apiKey: 'different-secret', token: 'also-secret', password: 'x', message: 'echo ' + SECRET, nested: [{ [SECRET]: SECRET }] };
  assert.equal(JSON.stringify(redact(input, SECRET)).includes(SECRET), false);
  assert.equal(JSON.stringify(redact(input, SECRET)).includes('different-secret'), false);
  const client = createClient(profile, { env, fetchImpl: async () => Response.json(input) });
  assert.equal(JSON.stringify(await client.request('/api/groups')).includes(SECRET), false);
});

test('reviewed routes reject mutations, AI operations, extra parameters and traversal', async () => {
  for (const operation of [
    { id: 'x', method: 'POST', path: '/api/sensoractions' },
    { id: 'x', method: 'GET', path: '/api/unknown' },
    { id: 'x', method: 'GET', path: '/api/groups', aiDependency: 'required' },
    { id: 'x', method: 'GET', path: '/api/groups', internalOnly: true },
  ]) await assert.rejects(readOperation({ profile, operation, clientOptions: { env } }), { code: 'OPERATION_NOT_EXECUTABLE' });
  const route = READ_ROUTES.find(item => item.kind === 'group-systems');
  assert.equal(buildPath(route, { groupId: 'Engineering East' }), '/api/groups/Engineering%20East/systems');
  for (const groupId of ['../secrets', '..', '%2e%2e', 'abc?key=x', 'a\\b']) assert.throws(() => buildPath(route, { groupId }), { code: 'INVALID_PARAMETER' });
  assert.throws(() => buildPath(route, { groupId: 'x', unexpected: 'y' }), { code: 'UNKNOWN_PARAMETER' });
  assert.throws(() => buildPath(route, { groupId: 'x' }, { baseUrl: 'https://evil.example' }), { code: 'UNKNOWN_QUERY_PARAMETER' });
});

test('read results include source and identity revalidation without persisting raw rows', async () => {
  const operation = catalog.capabilities.find(item => item.path === '/api/groups');
  const paths = [];
  const result = await readOperation({ profile, operation, clientOptions: { env, fetchImpl: async url => {
    paths.push(url.pathname); return url.pathname === '/api/access' ? identity() : Response.json({ data: [{ name: 'Group A' }], status: [] });
  } } });
  assert.deepEqual(paths, ['/api/access', '/api/groups', '/api/access']);
  assert.equal(result.source.tenantId, TENANT);
  assert.equal(result.identityVerifiedBeforeAndAfter, true);
  assert.equal(result.data.data[0].name, 'Group A');
});

test('synthetic demo creates all six documented artifacts with explicit labels', async t => {
  const stateDir = await workspace(t);
  const result = await discover({ profile: DEMO_PROFILE, catalog, referenceGraph, stateDir, mode: 'synthetic', clientOptions: { env: DEMO_ENV, fetchImpl: demoFetch } });
  assert.equal(result.mode, 'synthetic');
  const files = await readdir(result.outputDir);
  assert.deepEqual(files.sort(), ['READINESS.md', 'action-catalog.json', 'capability-graph.json', 'data-catalog.json', 'discovery-evidence.json', 'identity.json'].sort());
  for (const file of files) {
    const contents = await readFile(join(result.outputDir, file), 'utf8');
    assert.ok(contents.includes('synthetic'));
    assert.equal(contents.includes(DEMO_ENV.SYSTRACK_EXPLORER_DEMO_KEY), false);
  }
  const graph = await loadEnvironmentGraph('demo', stateDir);
  assert.ok(graph.nodes.some(node => node.kind === 'observed-action-definition'));
  assert.ok(graph.nodes.some(node => node.kind === 'observed-response-field'));
  const ids = new Set(graph.nodes.map(node => node.id));
  assert.ok(graph.edges.every(edge => ids.has(edge.source) && ids.has(edge.target)));
});

test('CLI help, search, doctor and demo work in a fresh process', async t => {
  const stateDir = await workspace(t);
  const cli = fileURLToPath(new URL('../skills/systrack-explorer/scripts/explorer.mjs', import.meta.url));
  for (const args of [['help'], ['doctor'], ['catalog', 'search', 'inventory'], ['discover', '--demo', '--state-dir', stateDir]]) {
    const child = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', timeout: 15_000 });
    assert.equal(child.status, 0, child.stderr);
    assert.ok(child.stdout.length > 20);
  }
  const graph = spawnSync(process.execPath, [cli, 'graph', 'neighbors', 'environment:demo', '--profile', 'demo', '--state-dir', stateDir], { encoding: 'utf8', timeout: 10_000 });
  assert.equal(graph.status, 0, graph.stderr);
  assert.equal(JSON.parse(graph.stdout).mode, 'synthetic');
  const bad = spawnSync(process.execPath, [cli, 'init', '--api-key', SECRET], { encoding: 'utf8', timeout: 10_000 });
  assert.equal(bad.status, 1);
  assert.equal((bad.stdout + bad.stderr).includes(SECRET), false);
});
