import { createServer } from 'node:http';
import { readFile, mkdir, writeFile, unlink } from 'node:fs/promises';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { join, dirname } from 'node:path';
import { ExplorerError, DEFAULT_STATE_DIR, SKILL_ROOT, validateProfile, createClient, verifyIdentity, loadProfile,
  loadCatalog, loadReferenceGraph, discover, readOperation, writeJson } from './runtime.mjs';
import { connect } from './connection.mjs';
import { DEMO_PROFILE, DEMO_ENV, demoFetch } from './demo.mjs';
import { sessionPath, readSessionMetadata, requestSession } from './session.mjs';

const MAX_TTL = 8 * 60 * 60 * 1000;
const MAX_BODY = 24 * 1024;
const PROFILE = /^[a-z0-9][a-z0-9_-]{0,47}$/;
const FILES = new Map([['/', ['index.html', 'text/html; charset=utf-8']], ['/app.js', ['app.js', 'text/javascript; charset=utf-8']], ['/style.css', ['style.css', 'text/css; charset=utf-8']]]);
const PUBLIC_ERRORS = {
  AUTH_FAILED: 'SysTrack did not accept this API key. Check it and try again.',
  FORBIDDEN: 'This credential does not permit the required identity read.',
  TENANT_MISMATCH: 'SysTrack returned a different tenant. Check the URL and tenant UUID.',
  IDENTITY_UNVERIFIED: 'The response did not establish the expected tenant identity.',
  CONNECTION_PROFILE_MISMATCH: 'This profile is bound to different settings. Use the original tenant or start a new profile.',
  PROFILE_EXISTS: 'This profile already exists. Check its connection settings.',
  REDIRECT_REJECTED: 'The API redirected the request. Check the direct SysTrack tenant URL.',
  NETWORK_ERROR: 'The SysTrack API could not be reached. Check the host and network access.',
  TIMEOUT: 'The SysTrack request timed out. Check status before trying again.',
  CREDENTIAL_UNAVAILABLE: 'Enter a valid API key.',
  RATE_LIMITED: 'SysTrack asked this client to slow down. Try again later.',
  INVALID_ORIGIN: 'Enter the HTTPS tenant origin without a path, query, or credentials.',
  INVALID_PROFILE: 'Enter a valid tenant UUID and HTTPS tenant origin.',
  VERSION_CHANGED: 'The SysTrack version changed during discovery. Try again.',
  SESSION_EXPIRED: 'This session expired. Start setup again.',
  OPERATION_NOT_EXECUTABLE: 'This capability is reference-only in this beta.',
};
const safeError = error => ({ code: Object.hasOwn(PUBLIC_ERRORS, error?.code) ? error.code : 'SETUP_FAILED',
  message: PUBLIC_ERRORS[error?.code] ?? 'Setup could not complete. Check the connection details and try again.' });
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const denied = (code, message, status = 400) => { const error = new ExplorerError(code, message); error.httpStatus = status; throw error; };
const tokenMatches = (supplied, expected) => {
  if (typeof supplied !== 'string') return false;
  const actual = Buffer.from(supplied), wanted = Buffer.from(expected);
  return actual.length === wanted.length && timingSafeEqual(actual, wanted);
};
const loopback = value => value === '127.0.0.1' || value === '::1' || value === '::ffff:127.0.0.1';

function publicOrigin(value) {
  let url;
  try { url = new URL(value); } catch { denied('PUBLIC_URL_REQUIRED', 'Provide the verified private HTTPS preview URL before exposing the setup port.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    denied('PUBLIC_URL_REQUIRED', 'Use the verified private HTTPS preview origin without a path, query, or credentials.');
  }
  return url;
}

function json(response, status, value) {
  if (response.destroyed || response.writableEnded) return;
  const body = JSON.stringify(value);
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  response.end(body);
}

function readJson(request) {
  return new Promise((resolvePromise, reject) => {
    if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers['content-type'] ?? '')) {
      reject(Object.assign(new ExplorerError('JSON_REQUIRED', 'Send a JSON request.'), { httpStatus: 415 })); return;
    }
    if (Number(request.headers['content-length'] ?? 0) > MAX_BODY) {
      reject(Object.assign(new ExplorerError('BODY_TOO_LARGE', 'The request exceeds the setup size limit.'), { httpStatus: 413 })); request.resume(); return;
    }
    let bytes = 0;
    const chunks = [];
    request.on('data', chunk => {
      bytes += chunk.length;
      if (bytes > MAX_BODY) { reject(Object.assign(new ExplorerError('BODY_TOO_LARGE', 'The request exceeds the setup size limit.'), { httpStatus: 413 })); return; }
      chunks.push(chunk);
    });
    request.on('end', () => {
      if (bytes > MAX_BODY) return;
      try {
        const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!object(data)) throw new Error();
        resolvePromise(data);
      } catch { reject(Object.assign(new ExplorerError('INVALID_JSON', 'Send a valid JSON object.'), { httpStatus: 400 })); }
    });
    request.on('error', () => reject(Object.assign(new ExplorerError('REQUEST_INTERRUPTED', 'The setup request was interrupted.'), { httpStatus: 400 })));
  });
}

async function removeOwnedMetadata(path, id) {
  try {
    const current = JSON.parse(await readFile(path, 'utf8'));
    if (current.sessionId === id) await unlink(path);
  } catch (error) { if (error.code !== 'ENOENT' && error.name !== 'SyntaxError') throw error; }
}

export async function startSetup({ profileName = 'cloud', stateDir = DEFAULT_STATE_DIR, host = '127.0.0.1', port = 3000,
  publicUrl, mode = 'live', clientOptions = {}, ttlMs = MAX_TTL } = {}) {
  if (!['live', 'synthetic'].includes(mode)) denied('SETUP_MODE_INVALID', 'Choose live or synthetic setup.');
  if (mode === 'synthetic') profileName = 'demo';
  if (!PROFILE.test(profileName) || (mode === 'live' && profileName === 'demo')) denied('INVALID_PROFILE_NAME', 'Choose a valid non-demo profile name.');
  if (!['127.0.0.1', '0.0.0.0'].includes(host)) denied('SETUP_HOST_INVALID', 'Bind setup to 127.0.0.1 or the explicitly configured private preview interface.');
  if (!Number.isInteger(port) || port < 0 || port > 65535) denied('SETUP_PORT_INVALID', 'Choose a valid setup port.');
  if (!Number.isInteger(ttlMs) || ttlMs < 1 || ttlMs > MAX_TTL) denied('SETUP_TTL_INVALID', 'Setup sessions may last at most eight hours.');
  const external = publicUrl ? publicOrigin(publicUrl) : null;
  if (host === '0.0.0.0' && !external) denied('PUBLIC_URL_REQUIRED', 'Provide the verified private HTTPS preview URL before exposing the setup port.');
  const path = sessionPath(profileName, stateDir);
  let existing = await readSessionMetadata(profileName, stateDir);
  if (existing) {
    try {
      await requestSession({ profileName, stateDir, action: 'status', timeoutMs: 1000 });
      return { server: null, existing: true, url: existing.setupUrl, profileName, mode: existing.mode,
        expiresAt: existing.expiresAt, close: async () => {} };
    } catch (error) {
      if (!['SESSION_EXPIRED', 'SESSION_UNAVAILABLE', 'SESSION_TIMEOUT'].includes(error.code)) throw error;
      await removeOwnedMetadata(path, existing.sessionId);
    }
  }
  const sessionId = randomUUID();
  const setupToken = randomBytes(32).toString('hex');
  const brokerToken = randomBytes(32).toString('hex');
  const createdAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + ttlMs).toISOString();
  let key = null;
  let boundProfile = null;
  let busy = false;
  let closed = false;
  let timer;
  let closePromise;
  let metadata;
  let localOrigin;
  let pending = Promise.resolve();
  let status = { state: 'awaiting', profile: profileName, mode, expiresAt };
  const abort = new AbortController();
  const upstreamFetch = clientOptions.fetchImpl ?? globalThis.fetch;
  const options = { ...clientOptions, fetchImpl: (url, requestOptions) => upstreamFetch(url, { ...requestOptions,
    signal: AbortSignal.any([requestOptions.signal, abort.signal]) }) };
  const sockets = new Set();
  const operations = new Set();

  async function writeMetadata(exclusive = false) {
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    if (exclusive) await writeFile(path, JSON.stringify(metadata, null, 2) + '\n', { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    else await writeJson(path, metadata);
  }
  const statusValue = () => ({ ...status });
  const alive = () => { if (closed || Date.now() >= Date.parse(expiresAt)) denied('SESSION_EXPIRED', 'This session expired. Start setup again.', 410); };

  async function executeConnect(input) {
    try {
      let result;
      if (mode === 'synthetic') {
        result = await discover({ profile: DEMO_PROFILE, catalog: await loadCatalog(), referenceGraph: await loadReferenceGraph(),
          stateDir, mode: 'synthetic', clientOptions: { env: DEMO_ENV, fetchImpl: demoFetch } });
        boundProfile = DEMO_PROFILE;
      } else {
        const env = { SYSTRACK_BASE_URL: input.baseUrl, SYSTRACK_TENANT_ID: input.tenantId, SYSTRACK_API_KEY: input.apiKey };
        const desired = validateProfile({ schemaVersion: 1, name: profileName, baseUrl: input.baseUrl, tenantId: input.tenantId,
          credential: { kind: 'systrack-api-key', env: 'SYSTRACK_API_KEY' } });
        // Check an existing profile binding before sending a newly supplied key
        // anywhere. A mismatched form URL must not become a credential recipient.
        await connect({ name: profileName, stateDir, env, clientOptions: options, plan: true });
        // Establish tenant identity before connect can create persistent profile files.
        await verifyIdentity(createClient(desired, { ...options, env }));
        alive();
        result = await connect({ name: profileName, stateDir, env, clientOptions: options });
        alive();
        boundProfile = await loadProfile(profileName, stateDir);
        key = input.apiKey;
      }
      alive();
      metadata.baseUrl = boundProfile.baseUrl;
      metadata.tenantId = boundProfile.tenantId;
      await writeMetadata();
      status = { state: 'connected', profile: profileName, mode, expiresAt,
        baseUrl: boundProfile.baseUrl, tenantId: boundProfile.tenantId, result };
    } catch (error) {
      key = null; boundProfile = null;
      if (!closed) status = { state: 'error', profile: profileName, mode, expiresAt,
        ...(mode === 'live' ? { baseUrl: input.baseUrl, tenantId: input.tenantId } : {}), error: safeError(error) };
    } finally {
      if (input && Object.hasOwn(input, 'apiKey')) input.apiKey = '';
      busy = false;
    }
  }

  async function broker(body) {
    alive();
    const permitted = body.action === 'read' ? ['action', 'operationId', 'params', 'query'] : ['action'];
    if (!['status', 'discover', 'read'].includes(body.action) || Object.keys(body).some(name => !permitted.includes(name))) denied('SESSION_ACTION_INVALID', 'Choose a supported session operation.');
    if (body.action === 'status') return statusValue();
    if (status.state !== 'connected' || !boundProfile || (mode === 'live' && !key)) denied('SESSION_NOT_CONNECTED', 'Finish setup before reading SysTrack.', 409);
    if (busy) denied('SESSION_BUSY', 'A session operation is already running.', 409);
    busy = true;
    try {
      const catalog = await loadCatalog();
      const runtimeOptions = mode === 'synthetic' ? { env: DEMO_ENV, fetchImpl: demoFetch } : { ...options, env: { SYSTRACK_API_KEY: key } };
      if (body.action === 'discover') {
        const result = await discover({ profile: boundProfile, catalog, referenceGraph: await loadReferenceGraph(), stateDir, mode,
          clientOptions: runtimeOptions });
        alive(); status = { ...status, result }; return result;
      }
      const operation = catalog.capabilities.find(item => item.id === body.operationId);
      if (!operation) denied('CAPABILITY_NOT_FOUND', 'Choose a capability from the installed catalog.');
      const result = await readOperation({ profile: boundProfile, operation, params: body.params ?? {}, query: body.query ?? {}, clientOptions: runtimeOptions });
      alive(); return { ...result, mode };
    } finally { busy = false; }
  }

  const server = createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    try {
      alive();
      const expectedHosts = new Set([new URL(localOrigin).host, ...(external ? [external.host] : [])]);
      if (!expectedHosts.has(request.headers.host)) denied('HOST_REJECTED', 'This request host is not allowed.', 403);
      if (!request.url || !request.url.startsWith('/') || request.url.startsWith('//') || request.url.includes('?') || request.url.includes('#')) denied('PATH_REJECTED', 'This request path is not allowed.', 404);
      const route = request.url;
      if (route === '/healthz' && request.method === 'GET') { json(response, 200, { service: 'systrack-explorer-setup', ready: true }); return; }
      if (FILES.has(route) && request.method === 'GET') {
        const [name, type] = FILES.get(route);
        const contents = await readFile(join(SKILL_ROOT, 'assets', 'setup', name));
        response.writeHead(200, { 'Content-Type': type, 'Content-Length': contents.length }); response.end(contents); return;
      }
      if (route === '/session' && request.method === 'POST') {
        if (!loopback(request.socket.remoteAddress) || request.headers.host !== new URL(localOrigin).host || request.headers.origin ||
            !tokenMatches(request.headers.authorization, 'Bearer ' + brokerToken)) denied('SESSION_AUTH_REQUIRED', 'Local session authentication is required.', 401);
        const task = broker(await readJson(request));
        operations.add(task);
        let result;
        try { result = await task; } finally { operations.delete(task); }
        json(response, 200, { sessionId, profile: profileName, mode, tenantId: metadata.tenantId, result }); return;
      }
      if (route === '/api/status' || route === '/api/connect') {
        if (!tokenMatches(request.headers['x-setup-token'], setupToken)) denied('SETUP_AUTH_REQUIRED', 'Open the original setup link to continue.', 401);
        const allowedOrigins = new Set(external ? [external.origin] : [localOrigin]);
        if (request.headers.origin && !allowedOrigins.has(request.headers.origin)) denied('ORIGIN_REJECTED', 'This request origin is not allowed.', 403);
        if (route === '/api/status' && request.method === 'GET') { json(response, 200, statusValue()); return; }
        if (route === '/api/connect' && request.method === 'POST') {
          if (!allowedOrigins.has(request.headers.origin)) denied('ORIGIN_REJECTED', 'Submit this form from the setup page.', 403);
          if (busy) denied('SESSION_BUSY', 'Setup is already running. Check its status.', 409);
          const input = await readJson(request);
          alive();
          if (mode === 'synthetic') {
            if (Object.keys(input).length) denied('DEMO_NO_CREDENTIALS', 'Synthetic mode does not accept tenant credentials.');
          } else {
            if (Object.keys(input).length !== 3 || !['baseUrl', 'tenantId', 'apiKey'].every(name => typeof input[name] === 'string')) denied('CONNECTION_INPUT_INVALID', 'Enter the tenant URL, tenant UUID, and API key.');
            input.baseUrl = input.baseUrl.trim(); input.tenantId = input.tenantId.trim();
            const validated = validateProfile({ schemaVersion: 1, name: profileName, baseUrl: input.baseUrl, tenantId: input.tenantId, credential: { kind: 'systrack-api-key', env: 'SYSTRACK_API_KEY' } });
            input.baseUrl = validated.baseUrl; input.tenantId = validated.tenantId;
            if (input.apiKey.length < 8 || input.apiKey.length > 8192 || /[\r\n]/.test(input.apiKey)) denied('CONNECTION_INPUT_INVALID', 'Enter a valid API key.');
          }
          if (busy) denied('SESSION_BUSY', 'Setup is already running. Check its status.', 409);
          busy = true; key = null; boundProfile = null;
          status = { state: 'connecting', profile: profileName, mode, expiresAt,
            ...(mode === 'live' ? { baseUrl: input.baseUrl, tenantId: input.tenantId } : {}) };
          json(response, 202, statusValue());
          pending = executeConnect(input);
          return;
        }
      }
      denied('NOT_FOUND', 'This route is unavailable.', 404);
    } catch (error) {
      const publicError = error.httpStatus ? { code: error.code, message: error.message } : safeError(error);
      json(response, error.httpStatus ?? 400, { error: publicError });
    }
  });
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;
  server.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
  server.on('clientError', (_error, socket) => socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'));
  await new Promise((resolvePromise, reject) => {
    server.once('error', () => reject(new ExplorerError('SETUP_START_FAILED', 'Could not start setup on this port. Choose an available port.')));
    server.listen(port, host, resolvePromise);
  });
  const actualPort = server.address().port;
  localOrigin = 'http://127.0.0.1:' + actualPort;
  const url = (external?.origin ?? localOrigin) + '/#setup=' + setupToken;
  metadata = { schemaVersion: 1, sessionId, profile: profileName, mode, endpoint: localOrigin + '/session', token: brokerToken,
    setupUrl: url, createdAt, expiresAt, baseUrl: null, tenantId: null };
  const close = () => {
    if (closePromise) return closePromise;
    closed = true; key = null; boundProfile = null; abort.abort(); clearTimeout(timer);
    for (const socket of sockets) socket.destroy();
    closePromise = Promise.all([new Promise(resolvePromise => server.close(resolvePromise)), pending.catch(() => {}),
      ...[...operations].map(operation => operation.catch(() => {}))])
      .then(() => removeOwnedMetadata(path, sessionId));
    return closePromise;
  };
  try { await writeMetadata(true); }
  catch { await close(); throw new ExplorerError('SETUP_STATE_UNAVAILABLE', 'The private session descriptor could not be saved.'); }
  timer = setTimeout(() => { void close().catch(() => {}); }, ttlMs);
  timer.unref();
  return { server, url, existing: false, profileName, mode, expiresAt, close };
}
