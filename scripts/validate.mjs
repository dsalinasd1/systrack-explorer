#!/usr/bin/env node
import { readFile, access } from 'node:fs/promises';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { releaseFiles } from './package.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const fail = message => { throw new Error(message); };
async function validate() {
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const manifest = JSON.parse(await readFile(join(root, 'plugin.json'), 'utf8'));
  if (manifest.$schema !== 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json') fail('Portable plugin schema declaration is required');
  for (const path of ['plugin.json', '.claude-plugin/plugin.json', '.codex-plugin/plugin.json']) {
    const data = JSON.parse(await readFile(join(root, path), 'utf8'));
    if (data.name !== pkg.name || data.version !== pkg.version) fail('Manifest identity/version mismatch: ' + path);
  }
  if (Object.keys(pkg.dependencies ?? {}).length) fail('Beta runtime is intended to remain dependency-free');
  const entries = await releaseFiles(), names = new Set(entries.map(x => x.name));
  const forbidden = /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_[A-Za-z0-9_]{30,}|C:\\\\?Users\\\\?danadmin|https:\/\/insiders\.lakesidesoftware\.com/i;
  let skills = 0, markdownLinks = 0;
  for (const { name, data } of entries) {
    const content = data.toString('utf8');
    if (forbidden.test(content)) fail('Release contains a private source path, private origin, or credential-like value: ' + name);
    if (/\/SKILL\.md$/.test(name)) {
      skills++;
      if (!/^---\r?\nname: systrack-explorer\r?\ndescription: [^\n]+\r?\n---/.test(content)) fail('Invalid skill frontmatter: ' + name);
    }
    if (name.endsWith('.json')) JSON.parse(content);
    if (name.endsWith('.md')) {
      for (const match of content.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
        let target = match[1].replace(/^<|>$/g, '').split('#')[0];
        if (!target || /^https?:|^mailto:/.test(target)) continue;
        if (/^[a-z]+:|^\//i.test(target)) fail('Nonportable link in ' + name + ': ' + target);
        target = decodeURIComponent(target);
        await access(resolve(root, dirname(name), target)).catch(() => fail('Broken link in ' + name + ': ' + target));
        markdownLinks++;
      }
    }
  }
  if (skills !== 1) fail('Expected one complete portable skill');
  for (const name of ['skills/systrack-explorer/scripts/explorer.mjs', 'skills/systrack-explorer/catalog/graph.json']) if (!names.has(name)) fail('Missing release component: ' + name);
  const coverage = JSON.parse(await readFile(join(root, 'skills/systrack-explorer/catalog/coverage.json'), 'utf8'));
  console.log(JSON.stringify({ valid: true, version: pkg.version, releaseFiles: entries.length, skills, markdownLinks, capabilities: coverage.totalCapabilities, graphNodes: coverage.nodes, graphEdges: coverage.edges }, null, 2));
}
validate().catch(error => { console.error(error.message); process.exitCode = 1; });
