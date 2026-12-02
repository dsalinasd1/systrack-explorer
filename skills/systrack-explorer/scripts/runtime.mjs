import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { homedir } from 'node:os';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID, createHash } from 'node:crypto';

export const VERSION = '0.1.0-beta.4';
export const SKILL_ROOT = fileURLToPath(new URL('../', import.meta.url));
export const DEFAULT_STATE_DIR = join(homedir(), '.systrack-explorer');
const UUID = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const PROFILE_NAME = /^[a-z0-9][a-z0-9_-]{0,47}$/;
const ENV_NAME = /^[A-Z_][A-Z0-9_]{0,127}$/;
const IDENTITY_PATH = '/api/access';
const MAX_BYTES = 2 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 15_000;

export class ExplorerError extends Error {
  constructor(code, message, details = {}) {
    super(message); this.name = 'ExplorerError'; this.code = code; this.details = details;
  }
}
const fail = (code, message, details) => { throw new ExplorerError(code, message, details); };
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export function validateOrigin(value) {
  let url;
  try { url = new URL(value); } catch { fail('INVALID_ORIGIN', 'Use an HTTPS tenant origin, without a path or credentials.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    fail('INVALID_ORIGIN', 'Use an HTTPS tenant origin, without a path or credentials.');
  }
  return url.origin;
}

export function validateProfile(profile) {
  if (!object(profile) || profile.schemaVersion !== 1 || !PROFILE_NAME.test(profile.name ?? '') || !UUID.test(profile.tenantId ?? '') ||
      profile.credential?.kind !== 'systrack-api-key' || !ENV_NAME.test(profile.credential?.env ?? '')) {
    fail('INVALID_PROFILE', 'The profile must contain a name, expected tenant UUID, HTTPS origin, and API key environment-variable reference.');
  }
  const baseUrl = validateOrigin(profile.baseUrl);
  return { schemaVersion: 1, name: profile.name, baseUrl, tenantId: profile.tenantId.toLowerCase(),
    credential: { kind: 'systrack-api-key', env: profile.credential.env }, createdAt: profile.createdAt ?? null };
}

export async function writeJson(path, value, { exclusive = false } = {}) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  if (exclusive) {
    try { await writeFile(path, JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8', flag: 'wx', mode: 0o600 }); }
    catch (error) {
      if (error.code === 'EEXIST') fail('PROFILE_EXISTS', 'This profile already exists. Use a new profile name to change tenant or origin.');
      throw error;
    }
    return;
  }
  const temporary = path + '.' + randomUUID() + '.tmp';
  await writeFile(temporary, JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  await rename(temporary, path);
}

export async function initProfile({ name, baseUrl, tenantId, keyEnv, stateDir = DEFAULT_STATE_DIR }) {
  if (name === 'demo') fail('RESERVED_PROFILE_NAME', 'The demo profile name is reserved for synthetic results. Choose another name.');
  const profile = validateProfile({ schemaVersion: 1, name, baseUrl, tenantId, credential: { kind: 'systrack-api-key', env: keyEnv }, createdAt: new Date().toISOString() });
  const path = join(resolve(stateDir), 'profiles', profile.name + '.json');
  await writeJson(path, profile, { exclusive: true });
  return { profile, path, credentialStored: false, next: `Set ${profile.credential.env} in the host environment, then run discover --profile ${profile.name}.` };
}

export async function loadProfile(name, stateDir = DEFAULT_STATE_DIR) {
  if (!PROFILE_NAME.test(name ?? '')) fail('INVALID_PROFILE_NAME', 'Profile names use lowercase letters, digits, underscores, and hyphens.');
  const path = join(resolve(stateDir), 'profiles', name + '.json');
  let raw;
  try { raw = await readFile(path, 'utf8'); } catch (error) {
    if (error.code === 'ENOENT') fail('PROFILE_NOT_FOUND', 'Create this profile with init before connecting.');
    throw error;
  }
  let profile;
  try { profile = validateProfile(JSON.parse(raw)); } catch (error) {
    if (error instanceof ExplorerError) throw error;
    fail('INVALID_PROFILE', 'The profile file is not valid JSON.');
  }
  if (profile.name !== name) fail('PROFILE_NAME_MISMATCH', 'The selected profile does not match its file.');
  return profile;
}

export async function loadCatalog() {
  const catalog = JSON.parse(await readFile(join(SKILL_ROOT, 'catalog', 'capabilities.json'), 'utf8'));
  if (catalog.schemaVersion !== 1 || !Array.isArray(catalog.capabilities)) fail('INVALID_CATALOG', 'The installed capability catalog is invalid.');
  return catalog;
}

export async function loadReferenceGraph() {
  const graph = JSON.parse(await readFile(join(SKILL_ROOT, 'catalog', 'graph.json'), 'utf8'));
  if (!Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) fail('INVALID_GRAPH', 'The installed graph is invalid.');
  return graph;
}

export async function loadEnvironmentGraph(name, stateDir = DEFAULT_STATE_DIR) {
  if (!PROFILE_NAME.test(name ?? '')) fail('INVALID_PROFILE_NAME', 'Choose a valid profile name.');
  let graph;
  try { graph = JSON.parse(await readFile(join(resolve(stateDir), 'environments', name, 'capability-graph.json'), 'utf8')); }
  catch { fail('ENVIRONMENT_GRAPH_UNAVAILABLE', 'Run discovery for this profile before inspecting its environment graph.'); }
  if (!Array.isArray(graph.nodes) || !Array.isArray(graph.edges) || graph.scope?.profile !== name) fail('INVALID_GRAPH', 'The environment graph does not match this profile.');
  if (name === 'demo' && graph.mode !== 'synthetic') fail('INVALID_GRAPH', 'The demo namespace only accepts synthetic data.');
  return graph;
}

// This executable allowlist is deliberately independent of catalog metadata.
// Adding a discovered or documented route to the catalog never makes it callable.
export const READ_ROUTES = Object.freeze([
  { path: '/api/access', kind: 'identity', discovery: true, evidence: 'observed-gateway-contract', query: {} },
  { path: '/api/groups', kind: 'groups', discovery: true, evidence: 'official-reference', query: {} },
  { path: '/api/inventory', kind: 'inventory-classes', discovery: true, evidence: 'official-reference', query: {} },
  { path: '/api/inventory/metadata', kind: 'inventory-metadata', discovery: true, evidence: 'official-reference', query: {} },
  { path: '/api/sensors/definitions', kind: 'sensor-definitions', discovery: true, evidence: 'official-reference', query: {} },
  { path: '/api/sensoractions', kind: 'automation-definitions', discovery: true, evidence: 'official-reference', query: {} },
  { path: '/api/surveys', kind: 'survey-definitions', discovery: true, evidence: 'official-reference', query: {} },
  { path: '/api/groups/{groupId}/systems', kind: 'group-systems', evidence: 'official-reference', params: { groupId: 'segment' }, query: {} },
  { path: '/api/sensors/{systemId}', kind: 'system-sensors', evidence: 'official-reference', params: { systemId: 'uuid' }, query: {} },
  { path: '/api/inventory/master/{systemId}/{className}', kind: 'cloud-inventory', evidence: 'official-reference', params: { systemId: 'uuid', className: 'segment' }, query: {} },
  { path: '/api/inventory/child/{systemId}/{className}', kind: 'endpoint-inventory', evidence: 'official-reference', params: { systemId: 'uuid', className: 'segment' }, query: {} },
  { path: '/api/sensoractions/status/{batchId}', kind: 'automation-status', evidence: 'official-reference', params: { batchId: 'uuid' }, query: {} },
]);

export function routeForOperation(operation) {
  const route = READ_ROUTES.find(entry => entry.path === operation?.path);
  if (!route || operation.method !== 'GET' || operation.internalOnly || operation.aiDependency === 'required') {
    fail('OPERATION_NOT_EXECUTABLE', 'This capability is reference-only in this beta. Use catalog show to inspect its contract and prerequisites.');
  }
  return route;
}

export function buildPath(route, params = {}, query = {}) {
  if (!object(params) || !object(query)) fail('INVALID_ARGUMENTS', 'Parameters and query arguments must be JSON objects.');
  const definitions = route.params ?? {};
  if (Object.keys(params).some(key => !Object.hasOwn(definitions, key))) fail('UNKNOWN_PARAMETER', 'An unsupported path parameter was supplied.');
  let path = route.path;
  for (const [name, type] of Object.entries(definitions)) {
    const value = params[name];
    if (typeof value !== 'string' || value.length < 1 || value.length > 256 || /[\u0000-\u001f\u007f/\\?#%]/.test(value) || value === '.' || value === '..' ||
        (type === 'uuid' && !UUID.test(value))) {
      fail('INVALID_PARAMETER', `Provide a valid ${type === 'uuid' ? 'UUID' : 'single path segment'} for ${name}.`);
    }
    path = path.replace('{' + name + '}', encodeURIComponent(value));
  }
  if (Object.keys(query).some(key => !Object.hasOwn(route.query ?? {}, key))) fail('UNKNOWN_QUERY_PARAMETER', 'This beta does not accept that query parameter for this operation.');
  if (/[{}]/.test(path)) fail('MISSING_PARAMETER', 'The operation requires path parameters.');
  return path;
}

function statusError(body) {
  if (!object(body) || !Object.hasOwn(body, 'status')) return false;
  const status = body.status;
  if (Array.isArray(status)) return status.length > 0;
  if (object(status) && Array.isArray(status.errors)) return status.errors.length > 0;
  return true;
}

export function createClient(profileInput, { env = process.env, fetchImpl = globalThis.fetch, timeoutMs = REQUEST_TIMEOUT_MS, maxBytes = MAX_BYTES, maxRequests = 20 } = {}) {
  const profile = validateProfile(profileInput);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > REQUEST_TIMEOUT_MS || !Number.isInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_BYTES ||
      !Number.isInteger(maxRequests) || maxRequests < 1 || maxRequests > 100) fail('INVALID_LIMIT', 'Client request limits must be positive and within beta limits.');
  let requests = 0;
  const secret = env[profile.credential.env];
  if (typeof secret !== 'string' || secret.length < 8 || secret.length > 8192 || /[\r\n]/.test(secret)) {
    fail('CREDENTIAL_UNAVAILABLE', `Supply the API key through the ${profile.credential.env} environment variable.`);
  }
  async function request(path) {
    if (typeof path !== 'string' || !path.startsWith('/api/') || path.startsWith('//') || /[\\\r\n#?]/.test(path) || /(?:^|\/)\.{1,2}(?:\/|$)|%2e|%2f|%5c/i.test(path)) fail('INVALID_PATH', 'Only reviewed API paths are accepted.');
    const url = new URL(path, profile.baseUrl);
    if (url.origin !== profile.baseUrl || url.username || url.password) fail('ORIGIN_MISMATCH', 'The request must remain on the configured tenant origin.');
    if (++requests > maxRequests) fail('REQUEST_BUDGET_EXCEEDED', 'The request budget was reached; discovery is incomplete.');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    try {
      response = await fetchImpl(url, { method: 'GET', redirect: 'manual', credentials: 'omit', signal: controller.signal,
        headers: { Accept: 'application/json', 'systrack-api-key': secret } });
      if (response.status >= 300 && response.status < 400) fail('REDIRECT_REJECTED', 'The tenant redirected the API request; no credential was forwarded.');
      if (response.status !== 200) {
        const code = ({ 401: 'AUTH_FAILED', 403: 'FORBIDDEN', 404: 'NOT_FOUND_UNVERIFIED', 429: 'RATE_LIMITED' })[response.status] ?? 'UPSTREAM_ERROR';
        fail(code, 'The API request did not return a usable result.', { httpStatus: response.status });
      }
      const contentType = response.headers.get('content-type') ?? '';
      if (!/application\/(?:[\w.-]+\+)?json\b/i.test(contentType)) fail('UNEXPECTED_CONTENT_TYPE', 'The API did not return JSON.');
      const declared = response.headers.get('content-length');
      if (declared && Number(declared) > maxBytes) fail('RESPONSE_TOO_LARGE', 'The response exceeded the beta byte limit; no partial result was used.');
      if (!response.body) fail('EMPTY_RESPONSE', 'The API returned no response body.');
      const reader = response.body.getReader();
      const chunks = [];
      let bytes = 0;
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        bytes += chunk.value.byteLength;
        if (bytes > maxBytes) { await reader.cancel(); fail('RESPONSE_TOO_LARGE', 'The response exceeded the beta byte limit; no partial result was used.'); }
        chunks.push(chunk.value);
      }
      let data;
      try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
      catch { fail('INVALID_JSON', 'The API returned invalid JSON.'); }
      if (statusError(data)) fail('PROVIDER_STATUS_ERROR', 'The API returned an application-level error.');
      if (!object(data) && !Array.isArray(data)) fail('INVALID_RESPONSE_SHAPE', 'The API returned an unexpected JSON value.');
      return { data: redact(data, secret), bytes, observedAt: new Date().toISOString() };
    } catch (error) {
      if (error instanceof ExplorerError) throw error;
      if (controller.signal.aborted) fail('TIMEOUT', 'The API request timed out; availability remains unknown.');
      fail('NETWORK_ERROR', 'The API request could not complete; availability remains unknown.');
    } finally {
      clearTimeout(timer);
      if (response?.body && !response.body.locked) await response.body.cancel().catch(() => {});
    }
  }
  return { profile, request, get requestCount() { return requests; } };
}

export function redact(value, secret = '') {
  if (typeof value === 'string') return secret ? value.split(secret).join('[REDACTED]') : value;
  if (Array.isArray(value)) return value.map(item => redact(item, secret));
  if (object(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [secret ? key.split(secret).join('[REDACTED]') : key,
      /^(authorization|cookie|set-cookie|password|secret|token|access[_-]?token|refresh[_-]?token|api[_-]?key|systrack-api-key)$/i.test(key) ? '[REDACTED]' : redact(item, secret)]));
  }
  return value;
}

export async function verifyIdentity(client) {
  const result = await client.request(IDENTITY_PATH);
  const rows = result.data?.data;
  if (!Array.isArray(rows) || rows.length !== 1 || !UUID.test(rows[0]?.customerId ?? '') || typeof rows[0]?.versionnumber !== 'string' || !/^\d+(?:\.\d+){1,5}$/.test(rows[0].versionnumber)) {
    fail('IDENTITY_UNVERIFIED', 'The identity response did not establish a tenant UUID and version.');
  }
  if (rows[0].customerId.toLowerCase() !== client.profile.tenantId) fail('TENANT_MISMATCH', 'The returned tenant does not match the configured tenant. No further data reads were made.');
  return { tenantId: rows[0].customerId.toLowerCase(), version: rows[0].versionnumber, observedAt: result.observedAt,
    sourcePath: IDENTITY_PATH, evidence: 'observed-gateway-contract', deploymentType: 'unknown' };
}

function entriesFromBody(body) {
  if (Array.isArray(body)) return body;
  if (Array.isArray(body?.data)) return body.data;
  return [body];
}

function describeFields(rows) {
  const fields = new Map();
  for (const row of rows.slice(0, 50)) {
    if (!object(row)) continue;
    for (const [name, value] of Object.entries(row)) {
      const type = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
      if (!fields.has(name)) fields.set(name, new Set());
      fields.get(name).add(type);
    }
  }
  return [...fields].sort(([a], [b]) => a.localeCompare(b)).map(([name, types]) => ({ name, observedTypes: [...types].sort() }));
}

export function summarizeResponse(body) {
  const rows = entriesFromBody(body);
  return { envelope: Array.isArray(body) ? 'array' : Array.isArray(body?.data) ? 'data-array' : 'object',
    returnedRows: rows.length, fields: describeFields(rows), fieldSampleRows: Math.min(rows.length, 50),
    completeness: 'single-response-only; pagination and tenant-wide coverage not established' };
}

function definitions(body, { action = false } = {}) {
  const rows = entriesFromBody(body);
  return rows.slice(0, 500).map((row, index) => {
    if (!object(row)) return { index, valueType: typeof row };
    const result = { index, observedFields: Object.keys(row).sort() };
    for (const key of ['id', 'Id', 'ID', 'guid', 'Guid', 'name', 'Name', 'title', 'Title', 'className', 'ClassName', 'actionId', 'automationId']) {
      if (typeof row[key] === 'string' && row[key].length <= 256) result[key] = row[key];
    }
    if (action) { result.executionPermission = 'not-tested'; result.effects = 'unverified'; result.parameters = 'inspect authoritative action definition before execution'; }
    return result;
  });
}

const availability = error => error.code === 'FORBIDDEN' ? 'permission-blocked' : error.code === 'AUTH_FAILED' ? 'credential-rejected' : 'unverified';

export function discoveryPlan(profile, catalog) {
  return { mode: 'plan', profile: profile.name, baseUrl: profile.baseUrl, expectedTenantId: profile.tenantId,
    credentialEnvironmentVariable: profile.credential.env, requests: READ_ROUTES.filter(route => route.discovery).map(route => ({ method: 'GET', path: route.path,
      operationId: catalog.capabilities.find(item => item.method === 'GET' && item.path === route.path)?.id ?? null, purpose: route.kind, evidence: route.evidence })),
    finalIdentityCheck: true, maximumRequests: 8, maximumBytesPerResponse: MAX_BYTES, timeoutMsPerRequest: REQUEST_TIMEOUT_MS,
    writes: false, invokesAI: false, coverage: 'Bounded metadata discovery. Does not enumerate every device or execute automations.' };
}

export async function discover({ profile: profileInput, catalog, referenceGraph, stateDir = DEFAULT_STATE_DIR, clientOptions = {}, mode = 'live' }) {
  const profile = validateProfile(profileInput);
  if (!['live', 'synthetic'].includes(mode)) fail('INVALID_MODE', 'Choose live or synthetic discovery.');
  const client = createClient(profile, clientOptions);
  const identity = await verifyIdentity(client);
  const observations = [];
  const dataCatalog = [];
  const actionCatalog = [];
  const identityCapability = catalog.capabilities.find(item => item.method === 'GET' && item.path === IDENTITY_PATH);
  observations.push({ operationId: identityCapability?.id ?? 'observed:tenant-identity', path: IDENTITY_PATH, method: 'GET', availability: 'accessible',
    observedAt: identity.observedAt, purpose: 'tenant-identity', verification: 'tenant-id-matched' });
  let halted = false;
  for (const route of READ_ROUTES.filter(entry => entry.discovery && entry.path !== IDENTITY_PATH)) {
    const capability = catalog.capabilities.find(item => item.method === 'GET' && item.path === route.path);
    const base = { operationId: capability?.id ?? null, method: 'GET', path: route.path, purpose: route.kind };
    if (halted) { observations.push({ ...base, availability: 'unverified', reason: 'remaining probes skipped after authentication or rate-limit failure', observedAt: new Date().toISOString() }); continue; }
    try {
      const result = await client.request(route.path);
      const summary = summarizeResponse(result.data);
      observations.push({ ...base, availability: 'accessible', observedAt: result.observedAt, bytes: result.bytes, ...summary });
      if (route.kind === 'automation-definitions') actionCatalog.push({ sourceOperation: base.operationId, observedAt: result.observedAt,
        returnedRows: summary.returnedRows, storedRows: Math.min(summary.returnedRows, 500), definitions: definitions(result.data, { action: true }), executionSupportedByBeta: false });
      else dataCatalog.push({ sourceOperation: base.operationId, sourcePath: route.path, kind: route.kind, observedAt: result.observedAt,
        locality: capability?.locality ?? 'unknown', schema: summary.fields, returnedRows: summary.returnedRows,
        collectionTime: 'unknown', retention: 'unknown', grain: 'unverified', completeness: summary.completeness,
        ...(route.kind === 'inventory-classes' || route.kind === 'inventory-metadata' ? { definitions: definitions(result.data) } : {}) });
    } catch (error) {
      if (!(error instanceof ExplorerError)) throw error;
      observations.push({ ...base, availability: availability(error), reason: error.code, ...error.details, observedAt: new Date().toISOString() });
      if (['AUTH_FAILED', 'RATE_LIMITED', 'REQUEST_BUDGET_EXCEEDED', 'REDIRECT_REJECTED'].includes(error.code)) halted = true;
    }
  }
  // Identity is checked again because many metadata responses omit tenant identity.
  const finalIdentity = await verifyIdentity(client);
  if (finalIdentity.version !== identity.version) fail('VERSION_CHANGED', 'The provider version changed during discovery; rerun before using the observations.');
  const completedAt = new Date().toISOString();
  const tenantNodeId = 'environment:' + profile.name;
  const states = new Map(observations.filter(item => item.operationId).map(item => [item.operationId, item]));
  const graph = { schemaVersion: 1, packageVersion: VERSION, mode, referenceVersion: catalog.version ?? null, observedAt: completedAt,
    scope: { profile: profile.name, tenantId: identity.tenantId, baseUrl: profile.baseUrl, version: identity.version },
    nodes: [...referenceGraph.nodes.map(node => ({ ...node })), { id: tenantNodeId, kind: 'environment', label: profile.name, mode }],
    edges: [...referenceGraph.edges.map(edge => ({ ...edge }))],
    capabilityStates: catalog.capabilities.map(capability => ({ operationId: capability.id,
      availability: states.get(capability.id)?.availability ?? 'unverified', observation: states.get(capability.id) ?? null,
      executableInBeta: (() => { try { routeForOperation(capability); return true; } catch { return false; } })() })) };
  const nodeIds = new Set(graph.nodes.map(node => node.id));
  for (const item of observations) {
    if (!item.operationId) continue;
    if (!nodeIds.has(item.operationId)) { graph.nodes.push({ id: item.operationId, kind: 'capability', label: item.purpose }); nodeIds.add(item.operationId); }
    graph.edges.push({ source: tenantNodeId, target: item.operationId, type: 'observed_capability', availability: item.availability, observedAt: item.observedAt });
  }
  const shortId = value => createHash('sha256').update(value).digest('hex').slice(0, 16);
  for (const dataset of dataCatalog) {
    const id = tenantNodeId + ':dataset:' + shortId(dataset.sourcePath);
    graph.nodes.push({ id, kind: 'observed-response-dataset', label: dataset.kind, locality: dataset.locality,
      observedAt: dataset.observedAt, grain: dataset.grain, completeness: dataset.completeness });
    graph.edges.push({ source: tenantNodeId, target: id, type: 'has_observed_dataset' });
    if (dataset.sourceOperation) graph.edges.push({ source: dataset.sourceOperation, target: id, type: 'returned_observed_metadata', observedAt: dataset.observedAt });
    for (const field of dataset.schema) {
      const fieldId = id + ':field:' + shortId(field.name);
      graph.nodes.push({ id: fieldId, kind: 'observed-response-field', label: field.name, observedTypes: field.observedTypes,
        semanticMeaning: 'unverified', physicalStorage: 'unverified' });
      graph.edges.push({ source: id, target: fieldId, type: 'has_observed_response_field' });
    }
  }
  for (const batch of actionCatalog) {
    for (const definition of batch.definitions) {
      const id = tenantNodeId + ':action:' + shortId(JSON.stringify([batch.sourceOperation, definition]));
      graph.nodes.push({ id, kind: 'observed-action-definition', label: definition.name ?? definition.Name ?? definition.title ?? definition.Title ?? 'Unnamed observed action',
        definition, observedAt: batch.observedAt, executionPermission: 'not-tested', executableInBeta: false });
      graph.edges.push({ source: tenantNodeId, target: id, type: 'has_observed_action' });
      if (batch.sourceOperation) graph.edges.push({ source: batch.sourceOperation, target: id, type: 'returned_action_definition' });
    }
  }
  const counts = graph.capabilityStates.reduce((acc, item) => ({ ...acc, [item.availability]: (acc[item.availability] ?? 0) + 1 }), {});
  const evidence = { schemaVersion: 1, packageVersion: VERSION, mode, startedAt: identity.observedAt, completedAt,
    identityVerifiedBeforeAndAfter: true, requestCount: client.requestCount, observations,
    coverage: { totalKnownCapabilities: catalog.capabilities.length, counts, wholeTenantSchema: false, allDevices: false, actionExecution: false,
      source: mode === 'synthetic' ? 'Built-in synthetic demo; no SysTrack connection occurred.' : 'Bounded GET requests against the configured tenant.' } };
  const outputDir = join(resolve(stateDir), 'environments', profile.name);
  await mkdir(outputDir, { recursive: true, mode: 0o700 });
  await writeJson(join(outputDir, 'identity.json'), { ...finalIdentity, mode, profile: profile.name, baseUrl: profile.baseUrl });
  await writeJson(join(outputDir, 'capability-graph.json'), graph);
  await writeJson(join(outputDir, 'data-catalog.json'), { schemaVersion: 1, mode, observedAt: completedAt, datasets: dataCatalog });
  await writeJson(join(outputDir, 'action-catalog.json'), { schemaVersion: 1, mode, observedAt: completedAt, actions: actionCatalog });
  await writeJson(join(outputDir, 'discovery-evidence.json'), evidence);
  await writeFile(join(outputDir, 'READINESS.md'), readiness(profile, identity, evidence), { encoding: 'utf8', mode: 0o600 });
  return { mode, profile: profile.name, tenantId: identity.tenantId, version: identity.version, outputDir, requestCount: client.requestCount,
    knownCapabilities: catalog.capabilities.length, counts, complete: false,
    note: mode === 'synthetic' ? 'Synthetic demonstration only. No tenant was contacted.' : 'Metadata discovery completed. Unprobed capabilities remain unverified; no actions were executed.' };
}

function readiness(profile, identity, evidence) {
  const rows = evidence.observations.map(item => `| ${item.method} ${item.path} | ${item.availability} | ${item.reason ?? item.verification ?? 'JSON response received'} |`).join('\n');
  return `# SysTrack Explorer readiness\n\nMode: **${evidence.mode}**. ${evidence.mode === 'synthetic' ? 'All results are fabricated demonstration data; no SysTrack connection occurred.' : 'Observed API availability applies to the configured credential and observation time.'}\n\nProfile: ${profile.name}\n\nTenant: ${identity.tenantId}\n\nObserved provider version: ${identity.version}\n\nCompleted: ${evidence.completedAt}\n\n| Read | Availability | Evidence |\n| --- | --- | --- |\n${rows}\n\n${evidence.coverage.totalKnownCapabilities} capabilities remain represented in the reference graph. A successful metadata read does not establish access to related data or permission to execute an action.\n\nDiscovery is one bounded response per probe. It does not establish full schemas, pagination completeness, live device connectivity, retention, or fleet-wide coverage. HTTP 404, timeout, and network errors remain unverified.\n\nEndpoint and cloud data are distinct. Recheck identity, timestamps, parameters, and returned device identifiers before interpreting data. Refresh discovery after credentials, version, or configuration change.\n\nRemote actions are cataloged; this beta does not dispatch them. No independent AI or gateway service was called.\n`;
}

export async function readOperation({ profile, operation, params = {}, query = {}, clientOptions = {} }) {
  const route = routeForOperation(operation);
  const path = buildPath(route, params, query);
  const client = createClient(profile, clientOptions);
  const identity = await verifyIdentity(client);
  const result = path === IDENTITY_PATH ? { data: identity, observedAt: identity.observedAt, bytes: null } : await client.request(path);
  const finalIdentity = await verifyIdentity(client);
  if (identity.version !== finalIdentity.version) fail('VERSION_CHANGED', 'The provider version changed during the read; the result was withheld.');
  return { operationId: operation.id, source: { baseUrl: client.profile.baseUrl, path, tenantId: identity.tenantId, providerVersion: identity.version },
    observedAt: result.observedAt, identityVerifiedBeforeAndAfter: true, bytes: result.bytes,
    completeness: 'single-response-only', data: result.data };
}

export async function doctor() {
  const major = Number(process.versions.node.split('.')[0]);
  let catalog = false;
  let graph = false;
  try { await loadCatalog(); catalog = true; } catch { /* Report without absolute user path or parser details. */ }
  try { await loadReferenceGraph(); graph = true; } catch { /* Report only availability. */ }
  return { version: VERSION, node: process.versions.node, nodeSupported: major >= 22,
    platform: process.platform, catalog, graph, ready: major >= 22 && catalog && graph, networkTested: false, credentialsInspected: false };
}
