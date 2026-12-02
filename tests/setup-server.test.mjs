import test from 'node:test';
import assert from 'node:assert/strict';
import { request, Agent, createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname, basename } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { startSetup } from '../skills/systrack-explorer/scripts/setup-server.mjs';
import { requestSession, readSessionMetadata, sessionPath } from '../skills/systrack-explorer/scripts/session.mjs';
import { initProfile } from '../skills/systrack-explorer/scripts/runtime.mjs';
import { supportsEnvironmentProxy } from '../skills/systrack-explorer/scripts/cloud.mjs';

const TENANT = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';
const KEY = 'synthetic-in-memory-key-never-persist';
const origin = 'https://synthetic-tenant.invalid';

async function workspace(t) {
  const path = await mkdtemp(join(tmpdir(), 'systrack-setup-test-'));
  t.after(async () => {
    const absolute = resolve(path);
    assert.equal(dirname(absolute), resolve(tmpdir()));
    assert.ok(basename(absolute).startsWith('systrack-setup-test-'));
    await rm(absolute, { recursive: true, force: true });
  });
  return path;
}

function http(url, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolvePromise, reject) => {
    const agent = new Agent({ keepAlive: false, proxyEnv: {} });
    const req = request(url, { method, agent, headers }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch { /* Static responses are text. */ }
        agent.destroy(); resolvePromise({ status: response.statusCode, headers: response.headers, text, json });
      });
    });
    req.once('error', error => { agent.destroy(); reject(error); });
    req.end(body);
  });
}

function setupParts(setup) {
  const url = new URL(setup.url);
  return { origin: 'http://127.0.0.1:' + setup.server.address().port, browserOrigin: url.origin,
    token: new URLSearchParams(url.hash.slice(1)).get('setup') };
}

async function status(setup) {
  const { origin, token } = setupParts(setup);
  return (await http(origin + '/api/status', { headers: { 'X-Setup-Token': token } })).json;
}

async function submit(setup, payload, headers = {}) {
  const parts = setupParts(setup);
  return http(parts.origin + '/api/connect', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: parts.browserOrigin,
    'X-Setup-Token': parts.token, ...headers }, body: JSON.stringify(payload) });
}

async function completed(setup) {
  for (let tries = 0; tries < 200; tries++) {
    const value = await status(setup);
    if (value.state !== 'connecting') return value;
    await wait(10);
  }
  throw new Error('Synthetic setup did not complete.');
}

function fixture(behavior = {}) {
  const calls = [];
  return { calls, fetchImpl: async (url, options) => {
    calls.push({ path: url.pathname, key: options.headers['systrack-api-key'] });
    if (behavior.error) throw new Error(KEY);
    if (behavior.wait) await behavior.wait;
    if (url.pathname === '/api/access') return Response.json({ data: [{ customerId: behavior.tenant ?? TENANT, versionnumber: '11.9.0' }], status: [] });
    return Response.json({ data: [{ id: 'synthetic-id', name: 'Synthetic metadata' }], status: [] });
  } };
}

async function start(t, options = {}) {
  const stateDir = options.stateDir ?? await workspace(t);
  const setup = await startSetup({ port: 0, stateDir, ...options });
  t.after(() => setup.close());
  return { setup, stateDir };
}

async function fileContents(directory) {
  const results = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) results.push(await fileContents(path));
    else results.push(await readFile(path, 'utf8'));
  }
  return results.join('\n');
}

test('setup serves same-origin assets and requires token, Host and Origin', async t => {
  const { setup } = await start(t, { mode: 'synthetic' });
  const { origin: local, token } = setupParts(setup);
  const page = await http(local + '/');
  assert.equal(page.status, 200);
  assert.match(page.headers['content-security-policy'], /default-src 'none'/);
  assert.equal(page.headers['referrer-policy'], 'no-referrer');
  assert.equal(page.headers['access-control-allow-origin'], undefined);
  assert.equal((await http(local + '/app.js')).status, 200);
  assert.equal((await http(local + '/style.css')).status, 200);
  assert.equal((await http(local + '/api/status')).status, 401);
  assert.equal((await http(local + '/api/status', { headers: { 'X-Setup-Token': token, Host: 'evil.invalid' } })).status, 403);
  assert.equal((await submit(setup, {}, { Origin: 'https://evil.invalid' })).status, 403);
  assert.equal((await submit(setup, {}, { Origin: '' })).status, 403);
  assert.equal((await submit(setup, {}, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await http(local + '/api/status?token=' + token)).status, 404);
});

test('exposed binding requires an explicit HTTPS preview origin and rejects forwarded host spoofing', async t => {
  const stateDir = await workspace(t);
  await assert.rejects(startSetup({ stateDir, host: '0.0.0.0', port: 0 }), { code: 'PUBLIC_URL_REQUIRED' });
  await assert.rejects(startSetup({ stateDir, host: '0.0.0.0', port: 0, publicUrl: 'http://public.invalid' }), { code: 'PUBLIC_URL_REQUIRED' });
  const { setup } = await start(t, { stateDir, publicUrl: 'https://private-preview.invalid', host: '0.0.0.0', mode: 'synthetic' });
  const parts = setupParts(setup);
  assert.equal(new URL(setup.url).origin, 'https://private-preview.invalid');
  assert.equal((await http(parts.origin + '/api/status', { headers: { Host: 'evil.invalid', 'X-Forwarded-Host': 'private-preview.invalid', 'X-Setup-Token': parts.token } })).status, 403);
  const response = await submit(setup, {}, { Host: 'private-preview.invalid' });
  assert.equal(response.status, 202);
  assert.equal((await completed(setup)).state, 'connected');
});

test('form connect verifies identity, discovers, and enables broker reads without key on disk', async t => {
  const upstream = fixture();
  const { setup, stateDir } = await start(t, { clientOptions: { fetchImpl: upstream.fetchImpl } });
  const response = await submit(setup, { baseUrl: origin, tenantId: TENANT, apiKey: KEY });
  assert.equal(response.status, 202);
  const result = await completed(setup);
  assert.equal(result.state, 'connected');
  assert.equal(result.tenantId, TENANT);
  assert.ok(upstream.calls.every(call => call.key === KEY));
  const read = await requestSession({ stateDir, profileName: 'cloud', action: 'read', operationId: 'official:get-all-defined-sensor-actions' });
  assert.equal(read.identityVerifiedBeforeAndAfter, true);
  assert.equal(read.mode, 'live');
  const repeated = await requestSession({ stateDir, profileName: 'cloud', action: 'discover' });
  assert.equal(repeated.tenantId, TENANT);
  const metadata = await readSessionMetadata('cloud', stateDir);
  assert.notEqual(metadata.token, setupParts(setup).token);
  assert.equal((await fileContents(stateDir)).includes(KEY), false);
  assert.equal(JSON.stringify(result).includes(KEY), false);
  assert.equal(JSON.stringify(read).includes(KEY), false);
  if (process.platform !== 'win32') assert.equal((await stat(sessionPath('cloud', stateDir))).mode & 0o777, 0o600);
});

test('wrong tenant persists no profile or discovery artifacts, then accepts a valid retry', async t => {
  const behavior = { tenant: OTHER };
  const upstream = fixture(behavior);
  const { setup, stateDir } = await start(t, { clientOptions: { fetchImpl: upstream.fetchImpl } });
  await submit(setup, { baseUrl: origin, tenantId: TENANT, apiKey: KEY });
  const failed = await completed(setup);
  assert.equal(failed.state, 'error');
  assert.equal(failed.error.code, 'TENANT_MISMATCH');
  assert.equal(failed.baseUrl, origin);
  assert.equal(failed.tenantId, TENANT);
  assert.equal(JSON.stringify(failed).includes(KEY), false);
  assert.deepEqual((await readdir(stateDir)).sort(), ['sessions']);
  assert.equal((await fileContents(stateDir)).includes(KEY), false);
  behavior.tenant = TENANT;
  await submit(setup, { baseUrl: origin, tenantId: TENANT, apiKey: KEY });
  assert.equal((await completed(setup)).state, 'connected');
  const invalid = await submit(setup, { baseUrl: 'https://' + KEY + '@synthetic-tenant.invalid', tenantId: TENANT, apiKey: KEY });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.text.includes(KEY), false);
  assert.equal(JSON.stringify(await status(setup)).includes(KEY), false);
});

test('existing profile origin mismatch is rejected before sending the newly entered key', async t => {
  const stateDir = await workspace(t);
  await initProfile({ name: 'cloud', baseUrl: origin, tenantId: TENANT, keyEnv: 'SYSTRACK_API_KEY', stateDir });
  const upstream = fixture();
  const { setup } = await start(t, { stateDir, clientOptions: { fetchImpl: upstream.fetchImpl } });
  await submit(setup, { baseUrl: 'https://different.invalid', tenantId: TENANT, apiKey: KEY });
  const failed = await completed(setup);
  assert.equal(failed.error.code, 'CONNECTION_PROFILE_MISMATCH');
  assert.equal(failed.baseUrl, 'https://different.invalid');
  assert.equal(failed.tenantId, TENANT);
  assert.equal(JSON.stringify(failed).includes(KEY), false);
  assert.equal(upstream.calls.length, 0);
});

test('synthetic mode accepts no credentials and broker token is distinct from form token', async t => {
  const { setup, stateDir } = await start(t, { mode: 'synthetic' });
  assert.equal((await submit(setup, { apiKey: KEY })).status, 400);
  assert.equal((await submit(setup, {})).status, 202);
  const result = await completed(setup);
  assert.equal(result.mode, 'synthetic');
  assert.equal(result.profile, 'demo');
  const metadata = await readSessionMetadata('demo', stateDir);
  const parts = setupParts(setup);
  const denied = await http(parts.origin + '/session', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + parts.token }, body: JSON.stringify({ action: 'status' }) });
  assert.equal(denied.status, 401);
  const browserDenied = await http(parts.origin + '/session', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + metadata.token, Origin: parts.origin }, body: JSON.stringify({ action: 'status' }) });
  assert.equal(browserDenied.status, 401);
  assert.equal((await requestSession({ profileName: 'demo', stateDir, action: 'status' })).state, 'connected');
  assert.equal((await requestSession({ profileName: 'demo', stateDir, action: 'discover' })).mode, 'synthetic');
  assert.equal((await requestSession({ profileName: 'demo', stateDir, action: 'read', operationId: 'observed:tenant-identity' })).mode, 'synthetic');
});

test('oversized and concurrent connect requests are bounded; errors never echo entered secrets', async t => {
  let release;
  const behavior = { wait: new Promise(resolvePromise => { release = resolvePromise; }) };
  const upstream = fixture(behavior);
  const { setup } = await start(t, { clientOptions: { fetchImpl: upstream.fetchImpl } });
  const big = await submit(setup, { baseUrl: origin, tenantId: TENANT, apiKey: KEY.repeat(1000) });
  assert.equal(big.status, 413);
  assert.equal(big.text.includes(KEY), false);
  const first = await submit(setup, { baseUrl: origin, tenantId: TENANT, apiKey: KEY });
  assert.equal(first.status, 202);
  assert.equal(first.json.baseUrl, origin);
  assert.equal(first.json.tenantId, TENANT);
  assert.equal(first.text.includes(KEY), false);
  assert.equal((await submit(setup, { baseUrl: origin, tenantId: TENANT, apiKey: KEY })).status, 409);
  release();
  assert.equal((await completed(setup)).state, 'connected');
});

test('existing active session is reused, close removes only its descriptor, absent metadata returns null', async t => {
  const { setup, stateDir } = await start(t, { mode: 'synthetic' });
  const second = await startSetup({ mode: 'synthetic', port: 0, stateDir });
  assert.equal(second.existing, true);
  assert.equal(second.url, setup.url);
  await second.close();
  assert.equal((await status(setup)).state, 'awaiting');
  await setup.close();
  assert.equal(await requestSession({ profileName: 'demo', stateDir, action: 'status' }), null);
});

test('expired sessions close and remove private metadata', async t => {
  const { setup, stateDir } = await start(t, { mode: 'synthetic', ttlMs: 40 });
  await wait(100);
  assert.equal(setup.server.listening, false);
  assert.equal(await readSessionMetadata('demo', stateDir), null);
});

test('broker session token stays on loopback even when the child enables global proxy routing', { skip: !supportsEnvironmentProxy() }, async t => {
  const { stateDir } = await start(t, { mode: 'synthetic' });
  let proxyRequests = 0;
  const proxy = createServer((_request, response) => { proxyRequests++; response.writeHead(500); response.end(); });
  proxy.on('connect', (_request, socket) => { proxyRequests++; socket.destroy(); });
  await new Promise(resolvePromise => proxy.listen(0, '127.0.0.1', resolvePromise));
  t.after(() => new Promise(resolvePromise => proxy.close(resolvePromise)));
  const proxyUrl = 'http://127.0.0.1:' + proxy.address().port;
  const moduleUrl = new URL('../skills/systrack-explorer/scripts/session.mjs', import.meta.url).href;
  const script = `const {requestSession}=await import(${JSON.stringify(moduleUrl)}); console.log(JSON.stringify(await requestSession({profileName:'demo',stateDir:process.argv[1],action:'status'})));`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script, stateDir], { shell: false, windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NODE_USE_ENV_PROXY: '1', HTTP_PROXY: proxyUrl, HTTPS_PROXY: proxyUrl,
      http_proxy: proxyUrl, https_proxy: proxyUrl, NO_PROXY: '', no_proxy: '' } });
  let stdout = '', stderr = '';
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; });
  const code = await new Promise((resolvePromise, reject) => { child.once('exit', resolvePromise); child.once('error', reject); });
  assert.equal(code, 0, stderr);
  assert.equal(JSON.parse(stdout).state, 'awaiting');
  assert.equal(proxyRequests, 0);
  const metadata = await readSessionMetadata('demo', stateDir);
  assert.equal((stdout + stderr).includes(metadata.token), false);
});

test('closing during connection aborts the pending upstream read and releases the session', async t => {
  let called;
  const started = new Promise(resolvePromise => { called = resolvePromise; });
  const { setup, stateDir } = await start(t, { clientOptions: { fetchImpl: async (_url, options) => {
    called();
    return new Promise((_resolve, reject) => {
      if (options.signal.aborted) reject(new Error('aborted'));
      else options.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    });
  } } });
  await submit(setup, { baseUrl: origin, tenantId: TENANT, apiKey: KEY });
  await started;
  await setup.close();
  assert.equal(setup.server.listening, false);
  assert.equal(await readSessionMetadata('cloud', stateDir), null);
  assert.equal((await fileContents(stateDir)).includes(KEY), false);
});

test('broker cannot dispatch cataloged mutations and shutdown waits for an active broker read', async t => {
  const upstream = fixture();
  let block = false, called;
  const started = new Promise(resolvePromise => { called = resolvePromise; });
  const { setup, stateDir } = await start(t, { clientOptions: { fetchImpl: async (url, options) => {
    if (!block) return upstream.fetchImpl(url, options);
    called();
    return new Promise((_resolve, reject) => {
      if (options.signal.aborted) reject(new Error('aborted'));
      else options.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    });
  } } });
  await submit(setup, { baseUrl: origin, tenantId: TENANT, apiKey: KEY });
  assert.equal((await completed(setup)).state, 'connected');
  const before = upstream.calls.length;
  await assert.rejects(requestSession({ profileName: 'cloud', stateDir, action: 'read', operationId: 'official:execute-sensor-actions-on-systems' }));
  assert.equal(upstream.calls.length, before);
  block = true;
  const pendingRead = requestSession({ profileName: 'cloud', stateDir, action: 'read', operationId: 'observed:tenant-identity' }).then(value => ({ value }), error => ({ error }));
  await started;
  await setup.close();
  assert.equal((await pendingRead).error.code, 'SESSION_UNAVAILABLE');
  assert.equal(await readSessionMetadata('cloud', stateDir), null);
});
