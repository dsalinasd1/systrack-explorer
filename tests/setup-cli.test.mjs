import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { install } from '../scripts/install.mjs';

const execute = promisify(execFile);

test('a copied skill launches the form and supports session reads with no credential environment', { timeout: 30_000 }, async t => {
  const workspace = await mkdtemp(join(tmpdir(), 'systrack-form-cli-'));
  const target = join(workspace, 'installation'), stateDir = join(workspace, 'private-state'), cwd = join(workspace, 'empty');
  await mkdir(cwd);
  const { destination } = await install({ host: 'codex', target });
  const cli = join(destination, 'scripts', 'explorer.mjs');
  const cloud = join(destination, 'scripts', 'cloud.mjs');
  const env = Object.fromEntries(['SystemRoot', 'SYSTEMROOT', 'WINDIR', 'SystemDrive', 'PATH', 'Path', 'TEMP', 'TMP', 'ComSpec']
    .filter(name => process.env[name]).map(name => [name, process.env[name]]));
  const child = spawn(process.execPath, [cli, 'setup', '--demo', '--port', '0', '--state-dir', stateDir],
    { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], shell: false, windowsHide: true });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = new Promise(resolve => child.once('exit', resolve));
      child.kill(); await exited;
    }
  });
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += chunk; });
  const startup = await new Promise((resolve, reject) => {
    let stdout = '';
    const timer = setTimeout(() => reject(new Error('Setup startup timed out.')), 10_000);
    child.stdout.on('data', chunk => {
      stdout += chunk;
      try { const value = JSON.parse(stdout); clearTimeout(timer); resolve(value); }
      catch { if (stdout.length > 32 * 1024) { clearTimeout(timer); reject(new Error('Invalid setup startup response.')); } }
    });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', () => { clearTimeout(timer); reject(new Error('Setup exited before startup: ' + stderr)); });
  });
  assert.equal(startup.state, 'form-ready');
  assert.equal(startup.mode, 'synthetic');
  assert.equal(startup.apiKeyStorage, 'session-memory');
  const url = new URL(startup.url), origin = url.origin, token = new URLSearchParams(url.hash.slice(1)).get('setup');
  const page = await fetch(origin);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Connect SysTrack/);
  const run = async args => JSON.parse((await execute(process.execPath, [cloud, ...args, '--state-dir', stateDir],
    { cwd, env, timeout: 10_000, windowsHide: true })).stdout);
  let waitFinished = false;
  const waitingForForm = run(['setup', 'wait', '--profile', 'demo', '--timeout-seconds', '5']).then(value => { waitFinished = true; return value; });
  await delay(200);
  assert.equal(waitFinished, false);
  const submitted = await fetch(origin + '/api/connect', { method: 'POST', headers: { 'Content-Type': 'application/json',
    Origin: origin, 'X-Setup-Token': token }, body: '{}' });
  assert.equal(submitted.status, 202);
  const status = await waitingForForm;
  assert.equal(status.state, 'connected', JSON.stringify(status));
  assert.equal(status.result.mode, 'synthetic');
  const read = await run(['read', '--profile', 'demo', '--operation', 'observed:tenant-identity']);
  assert.equal(read.mode, 'synthetic');
  assert.equal(read.identityVerifiedBeforeAndAfter, true);
  const discovery = await run(['discover', '--profile', 'demo']);
  assert.equal(discovery.mode, 'synthetic');
  const reused = await run(['setup', '--demo', '--port', '0']);
  assert.equal(reused.url, startup.url);
  assert.equal(stderr, '');
});
