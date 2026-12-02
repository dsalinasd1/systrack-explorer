#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const EXPLORER = fileURLToPath(new URL('./explorer.mjs', import.meta.url));
const PROXY_NAMES = ['HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy'];

// NODE_USE_ENV_PROXY was introduced in Node 24.0.0 and backported to
// 22.21.0. The similarly named CLI flag was added later, in 24.5.0.
// https://nodejs.org/api/cli.html#node_use_env_proxy1
export function supportsEnvironmentProxy(version = process.versions.node) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(version);
  if (!match) return false;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  return major >= 24 || (major === 22 && minor >= 21);
}

export function cloudEnvironment(env = process.env, version = process.versions.node) {
  const proxyConfigured = PROXY_NAMES.some(name => typeof env[name] === 'string' && env[name].trim().length > 0);
  if (proxyConfigured && !supportsEnvironmentProxy(version)) {
    const error = new Error('Cloud proxy support requires Node.js 22.21 or Node.js 24 or newer. Install a current Node.js 24 LTS release.');
    error.code = 'PROXY_RUNTIME_UNSUPPORTED';
    throw error;
  }
  // Startup opt-in must reach a new Node process. Do not alter proxy origins,
  // NO_PROXY, TLS trust, placeholder credentials, or the surrounding policy.
  return proxyConfigured ? { ...env, NODE_USE_ENV_PROXY: '1' } : { ...env };
}

export function launchCloud(args, { env = process.env, version = process.versions.node, spawnImpl = spawn } = {}) {
  const childEnv = cloudEnvironment(env, version);
  return new Promise((resolvePromise, reject) => {
    let child;
    try {
      child = spawnImpl(process.execPath, [EXPLORER, ...args], {
        env: childEnv, stdio: 'inherit', shell: false, windowsHide: true,
      });
    } catch {
      reject(Object.assign(new Error('Could not start SysTrack Explorer.'), { code: 'CLOUD_START_FAILED' }));
      return;
    }
    child.once('error', () => reject(Object.assign(new Error('Could not start SysTrack Explorer.'), { code: 'CLOUD_START_FAILED' })));
    child.once('exit', (code, signal) => {
      if (signal) { resolvePromise(signal === 'SIGINT' ? 130 : signal === 'SIGTERM' ? 143 : 1); return; }
      resolvePromise(Number.isInteger(code) ? code : 1);
    });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { process.exitCode = await launchCloud(process.argv.slice(2)); }
  catch (error) {
    console.error(JSON.stringify({ error: error.code === 'PROXY_RUNTIME_UNSUPPORTED' ? error.code : 'CLOUD_START_FAILED',
      message: error.code === 'PROXY_RUNTIME_UNSUPPORTED' ? error.message : 'Could not start SysTrack Explorer.' }));
    process.exitCode = 1;
  }
}
