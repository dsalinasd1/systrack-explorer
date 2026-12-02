import { readFile } from 'node:fs/promises';
import { request, Agent } from 'node:http';
import { join, resolve } from 'node:path';
import { ExplorerError, DEFAULT_STATE_DIR } from './runtime.mjs';

const PROFILE = /^[a-z0-9][a-z0-9_-]{0,47}$/;
const TOKEN = /^[a-f0-9]{64}$/;
const UUID = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const MAX_BYTES = 4 * 1024 * 1024;

export function sessionPath(profileName, stateDir = DEFAULT_STATE_DIR) {
  if (!PROFILE.test(profileName ?? '')) throw new ExplorerError('INVALID_PROFILE_NAME', 'Choose a valid profile name.');
  return join(resolve(stateDir), 'sessions', profileName + '.json');
}

export async function readSessionMetadata(profileName, stateDir = DEFAULT_STATE_DIR) {
  let raw;
  try { raw = await readFile(sessionPath(profileName, stateDir), 'utf8'); }
  catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new ExplorerError('SESSION_METADATA_UNREADABLE', 'The private session descriptor could not be read.');
  }
  let metadata;
  try { if (Buffer.byteLength(raw) > 16 * 1024) throw new Error(); metadata = JSON.parse(raw); }
  catch { throw new ExplorerError('SESSION_METADATA_INVALID', 'The private session descriptor is invalid.'); }
  let endpoint;
  try { endpoint = new URL(metadata.endpoint); } catch { /* Rejected below. */ }
  if (metadata.schemaVersion !== 1 || metadata.profile !== profileName || !UUID.test(metadata.sessionId ?? '') || !TOKEN.test(metadata.token ?? '') ||
      !['live', 'synthetic'].includes(metadata.mode) || !endpoint || endpoint.protocol !== 'http:' || endpoint.hostname !== '127.0.0.1' ||
      !endpoint.port || endpoint.pathname !== '/session' || endpoint.search || endpoint.hash || endpoint.username || endpoint.password ||
      !Number.isFinite(Date.parse(metadata.expiresAt)) || (metadata.tenantId !== null && !UUID.test(metadata.tenantId ?? ''))) {
    throw new ExplorerError('SESSION_METADATA_INVALID', 'The private session descriptor is invalid.');
  }
  return metadata;
}

function directSessionRequest(endpoint, token, body, timeoutMs) {
  return new Promise((resolvePromise, reject) => {
    // A dedicated agent does not inherit the host's global proxy agent. A broker
    // bearer token must never pass through an HTTP proxy, including in Cloud.
    const agent = new Agent({ keepAlive: false, proxyEnv: {} });
    let settled = false;
    let timer;
    const finish = (error, value) => {
      if (settled) return;
      settled = true; clearTimeout(timer); agent.destroy();
      if (error) reject(error); else resolvePromise(value);
    };
    const req = request(endpoint, { method: 'POST', agent, headers: { Authorization: 'Bearer ' + token,
      Accept: 'application/json', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, response => {
      if (response.statusCode !== 200) {
        const code = response.statusCode === 401 ? 'SESSION_AUTH_FAILED' : response.statusCode === 409 ? 'SESSION_NOT_READY' : 'SESSION_REQUEST_FAILED';
        // Read bounded JSON errors below; never include server-provided arbitrary messages.
        response.resume(); finish(new ExplorerError(code, 'The session could not complete this request. Open setup to check its status.')); return;
      }
      if (!/^application\/json(?:;|$)/i.test(response.headers['content-type'] ?? '')) {
        response.resume(); finish(new ExplorerError('SESSION_RESPONSE_INVALID', 'The local session returned an unexpected response.')); return;
      }
      let bytes = 0;
      const chunks = [];
      response.on('data', chunk => {
        bytes += chunk.length;
        if (bytes > MAX_BYTES) { req.destroy(); finish(new ExplorerError('SESSION_RESPONSE_TOO_LARGE', 'The local session response exceeded its size limit.')); return; }
        chunks.push(chunk);
      });
      response.on('end', () => {
        let value;
        try { value = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
        catch { finish(new ExplorerError('SESSION_RESPONSE_INVALID', 'The local session returned invalid JSON.')); return; }
        finish(null, value);
      });
      response.on('error', () => finish(new ExplorerError('SESSION_UNAVAILABLE', 'The local session is unavailable. Start setup again.')));
    });
    timer = setTimeout(() => { req.destroy(); finish(new ExplorerError('SESSION_TIMEOUT', 'The local session did not finish before the timeout. Check setup status before retrying.')); }, timeoutMs);
    req.on('error', () => finish(new ExplorerError('SESSION_UNAVAILABLE', 'The local session is unavailable. Start setup again.')));
    req.end(body);
  });
}

export async function requestSession({ profileName = 'cloud', stateDir = DEFAULT_STATE_DIR, action, operationId, params = {}, query = {}, timeoutMs = 150_000 } = {}) {
  if (!['status', 'discover', 'read'].includes(action)) throw new ExplorerError('SESSION_ACTION_INVALID', 'Choose status, discover, or read.');
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 180_000) throw new ExplorerError('SESSION_TIMEOUT_INVALID', 'Choose a valid session timeout.');
  const metadata = await readSessionMetadata(profileName, stateDir);
  if (!metadata) return null;
  if (Date.parse(metadata.expiresAt) <= Date.now()) throw new ExplorerError('SESSION_EXPIRED', 'This in-memory session expired. Open setup to enter the key again.');
  const body = JSON.stringify({ action, ...(action === 'read' ? { operationId, params, query } : {}) });
  if (Buffer.byteLength(body) > 24 * 1024) throw new ExplorerError('SESSION_REQUEST_TOO_LARGE', 'Session arguments exceed the size limit.');
  const response = await directSessionRequest(new URL(metadata.endpoint), metadata.token, body, timeoutMs);
  if (!response || response.sessionId !== metadata.sessionId || response.profile !== metadata.profile || response.mode !== metadata.mode ||
      (metadata.tenantId !== null && response.tenantId !== metadata.tenantId)) {
    throw new ExplorerError('SESSION_BINDING_MISMATCH', 'The local session no longer matches the selected profile.');
  }
  if (response.error) throw new ExplorerError('SESSION_OPERATION_FAILED', 'The session operation failed. Open setup to review the connection state.');
  return response.result;
}
