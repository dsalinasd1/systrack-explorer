#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { VERSION, ExplorerError, DEFAULT_STATE_DIR, initProfile, loadProfile, loadCatalog, loadReferenceGraph, loadEnvironmentGraph,
  discover, discoveryPlan, readOperation, doctor, routeForOperation } from './runtime.mjs';
import { DEMO_PROFILE, DEMO_ENV, demoFetch } from './demo.mjs';
import { connect } from './connection.mjs';
import { requestSession } from './session.mjs';

const HELP = `SysTrack Explorer ${VERSION}

Commands (Node.js 22 or newer):
  help
  doctor
  setup [--profile NAME] [--state-dir DIR] [--port PORT] [--host ADDRESS] [--public-url HTTPS_PREVIEW_ORIGIN]
  setup --demo [--state-dir DIR] [--port PORT]
  setup status [--profile NAME] [--state-dir DIR]
  setup wait [--profile NAME] [--state-dir DIR] [--timeout-seconds SECONDS]
  connect [--profile NAME] [--state-dir DIR] [--plan]
  init --profile NAME --base-url HTTPS_ORIGIN --tenant-id UUID --key-env ENV_NAME [--state-dir DIR]
  catalog search TERM
  catalog show OPERATION_ID
  graph neighbors NODE_ID [--profile NAME] [--state-dir DIR]
  discover --profile NAME [--state-dir DIR] [--plan]
  discover --demo [--state-dir DIR]
  read --profile NAME --operation OPERATION_ID [--params JSON_FILE] [--query JSON_FILE] [--state-dir DIR]

setup opens a connection form and keeps the API key in the running session's memory. Never pass a key as a CLI argument.
read and discover use an active form session, or the profile's named environment variable.
connect refreshes an active form session, or reads SYSTRACK_BASE_URL, SYSTRACK_TENANT_ID, and SYSTRACK_API_KEY from host settings.
The default private state directory is ~/.systrack-explorer. Discovery does not execute actions or invoke AI.
The demo is fully synthetic, requires no credentials, and makes no network requests.
`;

function parseArgs(args) {
  const flags = {};
  const words = [];
  const booleanFlags = new Set(['demo', 'plan', 'help', 'version']);
  for (let index = 0; index < args.length; index++) {
    const value = args[index];
    if (!value.startsWith('--')) { words.push(value); continue; }
    const name = value.slice(2);
    if (Object.hasOwn(flags, name)) throw new ExplorerError('DUPLICATE_FLAG', 'Each flag may be supplied only once.');
    if (booleanFlags.has(name)) flags[name] = true;
    else {
      if (index + 1 >= args.length || args[index + 1].startsWith('--')) throw new ExplorerError('MISSING_FLAG_VALUE', 'A flag is missing its value.');
      flags[name] = args[++index];
    }
  }
  return { flags, words };
}

function allowed(flags, names) {
  if (Object.keys(flags).some(key => !names.includes(key))) throw new ExplorerError('UNKNOWN_FLAG', 'An unsupported flag was supplied. Run help for supported options.');
}

function required(flags, name) {
  if (typeof flags[name] !== 'string' || !flags[name]) throw new ExplorerError('REQUIRED_ARGUMENT', `Provide --${name}.`);
  return flags[name];
}

async function inputJson(path) {
  if (!path) return {};
  let text;
  try { text = await readFile(path, 'utf8'); } catch { throw new ExplorerError('INPUT_FILE_UNREADABLE', 'A parameter/query JSON file could not be read.'); }
  if (Buffer.byteLength(text) > 64 * 1024) throw new ExplorerError('INPUT_FILE_TOO_LARGE', 'Parameter/query files must be smaller than 64 KiB.');
  try { return JSON.parse(text); } catch { throw new ExplorerError('INPUT_FILE_INVALID', 'A parameter/query file is not valid JSON.'); }
}

export async function runCli(args, { print = value => console.log(typeof value === 'string' ? value : JSON.stringify(value, null, 2)) } = {}) {
  const { flags, words } = parseArgs(args);
  if (flags.help || words[0] === 'help' || args.length === 0) { print(HELP); return 0; }
  if (flags.version) { print(VERSION); return 0; }
  if (Number(process.versions.node.split('.')[0]) < 22) throw new ExplorerError('UNSUPPORTED_NODE', 'Install Node.js 22 or newer.');
  const stateDir = flags['state-dir'] ?? DEFAULT_STATE_DIR;
  switch (words[0]) {
    case 'setup': {
      if (words[1] === 'status' || words[1] === 'wait') {
        const waiting = words[1] === 'wait';
        allowed(flags, ['profile', 'state-dir', ...(waiting ? ['timeout-seconds'] : [])]);
        const seconds = Number(flags['timeout-seconds'] ?? 900);
        if (waiting && (!Number.isInteger(seconds) || seconds < 1 || seconds > 1800)) throw new ExplorerError('INVALID_TIMEOUT', 'Use a wait timeout from 1 to 1800 seconds.');
        const deadline = performance.now() + seconds * 1000;
        while (true) {
          const result = await requestSession({ profileName: flags.profile ?? 'cloud', stateDir, action: 'status', timeoutMs: 5000 });
          if (!result || !waiting || result.state === 'connected' || result.state === 'error') {
            print(result ?? { state: 'not-running', profile: flags.profile ?? 'cloud', next: 'Run setup to open the connection form.' });
            return waiting && result?.state !== 'connected' ? 1 : 0;
          }
          if (performance.now() >= deadline) {
            print({ state: 'waiting', profile: flags.profile ?? 'cloud', next: 'The form session is still open. Use setup wait or setup status to continue.' });
            return 2;
          }
          await delay(500);
        }
      }
      if (words.length !== 1) throw new ExplorerError('INVALID_COMMAND', 'Use setup, setup status, or setup wait.');
      allowed(flags, ['profile', 'state-dir', 'port', 'host', 'public-url', 'demo']);
      if (flags.demo && flags.profile) throw new ExplorerError('CONFLICTING_MODE', 'Use either a live profile or --demo.');
      if (flags.port && !/^\d{1,5}$/.test(flags.port)) throw new ExplorerError('INVALID_PORT', 'Provide a valid listener port.');
      const { startSetup } = await import('./setup-server.mjs');
      const setup = await startSetup({ profileName: flags.demo ? 'demo' : (flags.profile ?? 'cloud'), stateDir,
        port: flags.port ? Number(flags.port) : 3000, host: flags.host ?? '127.0.0.1',
        publicUrl: flags['public-url'], mode: flags.demo ? 'synthetic' : 'live' });
      print({ state: 'form-ready', profile: setup.profileName, mode: setup.mode, url: setup.url,
        expiresAt: setup.expiresAt, apiKeyStorage: 'session-memory', next: 'Open the form, enter the connection details, and select Connect and discover.' });
      if (setup.server) {
        for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
          setup.close().finally(() => { process.exitCode = signal === 'SIGINT' ? 130 : 143; });
        });
      }
      return 0;
    }
    case 'connect': {
      allowed(flags, ['profile', 'state-dir', 'plan']);
      if (!flags.plan) {
        const session = await requestSession({ profileName: flags.profile ?? 'cloud', stateDir, action: 'discover' });
        if (session !== null) { print(session); return 0; }
      }
      print(await connect({ name: flags.profile ?? 'cloud', stateDir, plan: Boolean(flags.plan) }));
      return 0;
    }
    case 'doctor': {
      allowed(flags, []);
      const result = await doctor(); print(result); return result.ready ? 0 : 1;
    }
    case 'init': {
      allowed(flags, ['profile', 'base-url', 'tenant-id', 'key-env', 'state-dir']);
      print(await initProfile({ name: required(flags, 'profile'), baseUrl: required(flags, 'base-url'), tenantId: required(flags, 'tenant-id'), keyEnv: required(flags, 'key-env'), stateDir }));
      return 0;
    }
    case 'catalog': {
      allowed(flags, []);
      const catalog = await loadCatalog();
      if (words[1] === 'search') {
        const term = words.slice(2).join(' ').toLowerCase();
        if (!term) throw new ExplorerError('SEARCH_TERM_REQUIRED', 'Provide a capability search term.');
        const matches = catalog.capabilities.filter(item => [item.id, item.title, item.family, item.path, item.locality, ...(item.auth ?? [])].some(value => String(value).toLowerCase().includes(term)));
        print({ total: matches.length, shown: Math.min(matches.length, 50), capabilities: matches.slice(0, 50).map(item => ({ id: item.id, title: item.title, method: item.method,
          path: item.path, support: item.support, internalOnly: item.internalOnly, aiDependency: item.aiDependency,
          executableInBeta: (() => { try { routeForOperation(item); return true; } catch { return false; } })() })) });
      } else if (words[1] === 'show' && words[2]) {
        const operation = catalog.capabilities.find(item => item.id === words[2]);
        if (!operation) throw new ExplorerError('CAPABILITY_NOT_FOUND', 'The capability identifier is not in this release.');
        print({ ...operation, executableInBeta: (() => { try { routeForOperation(operation); return true; } catch { return false; } })() });
      } else throw new ExplorerError('INVALID_COMMAND', 'Use catalog search TERM or catalog show OPERATION_ID.');
      return 0;
    }
    case 'graph': {
      allowed(flags, ['profile', 'state-dir']);
      if (words[1] !== 'neighbors' || !words[2]) throw new ExplorerError('INVALID_COMMAND', 'Use graph neighbors NODE_ID.');
      const graph = flags.profile ? await loadEnvironmentGraph(flags.profile, stateDir) : await loadReferenceGraph();
      const node = graph.nodes.find(item => item.id === words[2]);
      if (!node) throw new ExplorerError('NODE_NOT_FOUND', 'The node identifier is not in the reference graph.');
      const edges = graph.edges.filter(item => item.source === node.id || item.target === node.id);
      const visible = edges.slice(0, 200);
      const ids = new Set(visible.flatMap(item => [item.source, item.target]));
      print({ scope: graph.scope ?? 'reference', mode: graph.mode ?? 'reference', observedAt: graph.observedAt ?? null,
        node, totalRelationships: edges.length, shownRelationships: visible.length, edges: visible, nodes: graph.nodes.filter(item => ids.has(item.id)) });
      return 0;
    }
    case 'discover': {
      allowed(flags, ['profile', 'state-dir', 'plan', 'demo']);
      if (flags.demo && flags.profile) throw new ExplorerError('CONFLICTING_MODE', 'Use either a live profile or --demo.');
      if (!flags.demo && !flags.plan) {
        const session = await requestSession({ profileName: required(flags, 'profile'), stateDir, action: 'discover' });
        if (session !== null) { print(session); return 0; }
      }
      const profile = flags.demo ? DEMO_PROFILE : await loadProfile(required(flags, 'profile'), stateDir);
      const catalog = await loadCatalog();
      if (flags.plan) { print({ ...discoveryPlan(profile, catalog), synthetic: Boolean(flags.demo) }); return 0; }
      print(await discover({ profile, catalog, referenceGraph: await loadReferenceGraph(), stateDir,
        ...(flags.demo ? { mode: 'synthetic', clientOptions: { env: DEMO_ENV, fetchImpl: demoFetch } } : {}) }));
      return 0;
    }
    case 'read': {
      allowed(flags, ['profile', 'operation', 'params', 'query', 'state-dir']);
      const catalog = await loadCatalog();
      const operation = catalog.capabilities.find(item => item.id === required(flags, 'operation'));
      if (!operation) throw new ExplorerError('CAPABILITY_NOT_FOUND', 'The capability identifier is not in this release.');
      const params = await inputJson(flags.params), query = await inputJson(flags.query);
      const session = await requestSession({ profileName: required(flags, 'profile'), stateDir, action: 'read', operationId: operation.id, params, query });
      if (session !== null) { print(session); return 0; }
      const profile = await loadProfile(required(flags, 'profile'), stateDir);
      print(await readOperation({ profile, operation, params, query }));
      return 0;
    }
    default: throw new ExplorerError('INVALID_COMMAND', 'Unknown command. Run help for supported commands.');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { process.exitCode = await runCli(process.argv.slice(2)); }
  catch (error) {
    const safe = error instanceof ExplorerError ? { error: error.code, message: error.message, ...error.details }
      : { error: 'LOCAL_ERROR', message: 'The operation could not complete. Check installation, file access, and available disk space.' };
    console.error(JSON.stringify(safe)); process.exitCode = 1;
  }
}
