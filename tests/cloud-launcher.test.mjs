import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createServer } from 'node:http';
import { createServer as createTcpServer } from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { supportsEnvironmentProxy, cloudEnvironment, launchCloud } from '../skills/systrack-explorer/scripts/cloud.mjs';
import { initProfile } from '../skills/systrack-explorer/scripts/runtime.mjs';

const LAUNCHER = fileURLToPath(new URL('../skills/systrack-explorer/scripts/cloud.mjs', import.meta.url));
const TENANT = '00000000-0000-4000-8000-000000000001';
const PLACEHOLDER = 'synthetic-proxy-secret-placeholder';

async function directory(t) {
  const path = await mkdtemp(join(tmpdir(), 'systrack-cloud-test-'));
  t.after(async () => {
    const absolute = resolve(path);
    assert.equal(dirname(absolute), resolve(tmpdir()));
    assert.ok(basename(absolute).startsWith('systrack-cloud-test-'));
    await rm(absolute, { recursive: true, force: true });
  });
  return path;
}

async function listen(t, server) {
  const sockets = new Set();
  server.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
  await new Promise((resolvePromise, reject) => {
    server.once('error', reject); server.listen(0, '127.0.0.1', resolvePromise);
  });
  t.after(async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise(resolvePromise => server.close(resolvePromise));
  });
  return server.address().port;
}

function run(args, env) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [LAUNCHER, ...args], { env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, shell: false });
    let stdout = '', stderr = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('Synthetic cloud launcher test timed out.')); }, 10_000);
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', code => { clearTimeout(timer); resolvePromise({ code, stdout, stderr }); });
  });
}

function syntheticEnv(proxyUrl, overrides = {}) {
  // Controlled local tests replace proxy-related variables only for the child.
  return { ...process.env, HTTP_PROXY: proxyUrl, HTTPS_PROXY: proxyUrl, http_proxy: proxyUrl, https_proxy: proxyUrl,
    NO_PROXY: '', no_proxy: '', NODE_USE_ENV_PROXY: '0', SYSTRACK_TEST_CREDENTIAL: PLACEHOLDER, ...overrides };
}

test('proxy runtime floor follows Node environment-variable support, not CLI-flag floor', () => {
  for (const version of ['22.21.0', '22.22.1', '24.0.0', '24.5.0', '25.0.0', '26.1.0']) assert.equal(supportsEnvironmentProxy(version), true, version);
  for (const version of ['20.19.0', '22.0.0', '22.20.99', '23.11.0', 'invalid']) assert.equal(supportsEnvironmentProxy(version), false, version);
});

test('proxy opt-in preserves credentials, trust settings and NO_PROXY without mutating input', () => {
  const env = { https_proxy: 'http://proxy.invalid:8080', NO_PROXY: 'localhost,.internal', no_proxy: '127.0.0.1',
    NODE_EXTRA_CA_CERTS: '/test/managed-ca.pem', NODE_USE_SYSTEM_CA: '1', SYSTRACK_API_KEY: PLACEHOLDER, NODE_USE_ENV_PROXY: '0' };
  const result = cloudEnvironment(env, '24.0.0');
  assert.equal(result.NODE_USE_ENV_PROXY, '1');
  assert.equal(env.NODE_USE_ENV_PROXY, '0');
  for (const [key, value] of Object.entries(env)) if (key !== 'NODE_USE_ENV_PROXY') assert.equal(result[key], value);
  assert.notEqual(result, env);
});

test('unsupported proxy runtimes fail before spawn; offline commands with no proxy stay available', async () => {
  let spawns = 0;
  assert.throws(() => launchCloud(['doctor'], { env: { HTTPS_PROXY: 'http://proxy.invalid' }, version: '22.20.0', spawnImpl: () => { spawns++; } }), { code: 'PROXY_RUNTIME_UNSUPPORTED' });
  assert.equal(spawns, 0);
  assert.deepEqual(cloudEnvironment({ SOME_SETTING: 'keep' }, '22.0.0'), { SOME_SETTING: 'keep' });
});

test('launcher forwards Explorer arguments without a shell and propagates child status', async () => {
  const args = ['read', '--profile', 'cloud', '--operation', 'official:get-all-groups'];
  let captured;
  const exit = await launchCloud(args, { env: { HTTPS_PROXY: 'http://proxy.invalid', SYSTRACK_API_KEY: PLACEHOLDER }, version: '24.0.0', spawnImpl: (command, childArgs, options) => {
    captured = { command, args: childArgs, options };
    const child = new EventEmitter(); queueMicrotask(() => child.emit('exit', 7, null)); return child;
  } });
  assert.equal(exit, 7);
  assert.deepEqual(captured.args.slice(1), args);
  assert.equal(captured.options.shell, false);
  assert.equal(captured.options.windowsHide, true);
  assert.equal(captured.options.env.NODE_USE_ENV_PROXY, '1');
  assert.equal(captured.args.join(' ').includes(PLACEHOLDER), false);
});

test('launcher sanitizes process-start errors instead of printing environment or arguments', async () => {
  await assert.rejects(launchCloud(['read'], { env: {}, spawnImpl: () => { throw new Error(PLACEHOLDER); } }), error => error.code === 'CLOUD_START_FAILED' && !error.message.includes(PLACEHOLDER));
});

test('real child fetch reaches the synthetic CONNECT proxy and does not expose key in CONNECT or errors', { skip: !supportsEnvironmentProxy() }, async t => {
  const stateDir = await directory(t);
  const connections = [];
  const proxy = createServer();
  proxy.on('connect', (request, socket) => {
    connections.push({ target: request.url, headers: request.headers });
    // No TLS tunnel is opened and no external destination is contacted.
    socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n');
  });
  const port = await listen(t, proxy);
  await initProfile({ name: 'cloud', baseUrl: 'https://synthetic-systrack.invalid', tenantId: TENANT, keyEnv: 'SYSTRACK_TEST_CREDENTIAL', stateDir });
  const result = await run(['read', '--profile', 'cloud', '--operation', 'observed:tenant-identity', '--state-dir', stateDir], syntheticEnv('http://127.0.0.1:' + port));
  assert.equal(result.code, 1);
  assert.ok(connections.length >= 1);
  assert.ok(connections.every(item => item.target === 'synthetic-systrack.invalid:443'));
  assert.equal(JSON.stringify(connections).includes(PLACEHOLDER), false);
  assert.equal(result.stderr.includes('NETWORK_ERROR'), true);
  assert.equal((result.stdout + result.stderr).includes(PLACEHOLDER), false);
});

test('NO_PROXY is preserved: explicit loopback exclusion reaches only the local fixture', { skip: !supportsEnvironmentProxy() }, async t => {
  const stateDir = await directory(t);
  let directConnections = 0, proxyConnections = 0;
  const target = createTcpServer(socket => { directConnections++; socket.destroy(); });
  const targetPort = await listen(t, target);
  const proxy = createServer();
  proxy.on('connect', (_request, socket) => { proxyConnections++; socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n'); });
  const proxyPort = await listen(t, proxy);
  await initProfile({ name: 'cloud', baseUrl: 'https://127.0.0.1:' + targetPort, tenantId: TENANT, keyEnv: 'SYSTRACK_TEST_CREDENTIAL', stateDir });
  const result = await run(['read', '--profile', 'cloud', '--operation', 'observed:tenant-identity', '--state-dir', stateDir],
    syntheticEnv('http://127.0.0.1:' + proxyPort, { NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1' }));
  assert.equal(result.code, 1);
  assert.ok(directConnections >= 1);
  assert.equal(proxyConnections, 0);
  assert.equal((result.stdout + result.stderr).includes(PLACEHOLDER), false);
});

test('cloud launcher forwards offline demo without any proxy network requests', { skip: !supportsEnvironmentProxy() }, async t => {
  const stateDir = await directory(t);
  let requests = 0;
  const proxy = createServer((_request, response) => { requests++; response.end(); });
  proxy.on('connect', (_request, socket) => { requests++; socket.destroy(); });
  const port = await listen(t, proxy);
  const result = await run(['discover', '--demo', '--state-dir', stateDir], syntheticEnv('http://127.0.0.1:' + port));
  assert.equal(result.code, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).mode, 'synthetic');
  assert.equal(requests, 0);
});
