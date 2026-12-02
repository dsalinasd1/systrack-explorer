import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, lstat, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { install } from '../scripts/install.mjs';
import { releaseFiles, zip } from '../scripts/package.mjs';

test('ZIP preserves hidden manifests, contents, and excludes customer state', async () => {
  const entries = await releaseFiles(), bytes = zip(entries); let offset = 0; const found = [];
  while (bytes.readUInt32LE(offset) === 0x04034b50) {
    const size = bytes.readUInt32LE(offset + 18), nameSize = bytes.readUInt16LE(offset + 26), extra = bytes.readUInt16LE(offset + 28);
    const name = bytes.subarray(offset + 30, offset + 30 + nameSize).toString();
    const begin = offset + 30 + nameSize + extra;
    const data = inflateRawSync(bytes.subarray(begin, begin + size));
    assert.deepEqual(data, entries.find(e => e.name === name).data); found.push(name); offset = begin + size;
  }
  assert.equal(found.length, entries.length);
  assert.ok(found.includes('.claude-plugin/plugin.json'));
  assert.ok(found.includes('.codex-plugin/plugin.json'));
  assert.ok(found.includes('skills/systrack-explorer/SKILL.md'));
  assert.ok(found.includes('PHONE-START.md'));
  assert.ok(found.includes('skills/systrack-explorer/scripts/cloud.mjs'));
  assert.ok(found.includes('skills/systrack-explorer/scripts/connection.mjs'));
  assert.ok(found.includes('skills/systrack-explorer/scripts/setup-server.mjs'));
  assert.ok(found.includes('skills/systrack-explorer/scripts/session.mjs'));
  assert.ok(found.includes('skills/systrack-explorer/assets/setup/index.html'));
  assert.ok(found.includes('skills/systrack-explorer/assets/setup/app.js'));
  assert.ok(found.includes('skills/systrack-explorer/assets/setup/style.css'));
  assert.ok(found.includes('scripts/validate.mjs'));
  assert.ok(found.includes('tests/packaging.test.mjs'));
  assert.ok(!found.some(f => /^profiles\/|^dist\/|\.local\.json$|^\.env$/.test(f)));
  assert.deepEqual(zip(entries), bytes);
});

for (const privateDirectory of ['profiles', 'sessions']) test(`release refuses private ${privateDirectory} nested under an otherwise included skill`, async () => {
  const target = await mkdtemp(join(tmpdir(), 'systrack-explorer-package-'));
  for (const entry of await releaseFiles()) {
    const path = join(target, entry.name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, entry.data);
  }
  const privatePath = join(target, 'skills/systrack-explorer', privateDirectory, 'customer.json');
  await mkdir(dirname(privatePath), { recursive: true });
  await writeFile(privatePath, '{"syntheticPrivateState":true}');
  await assert.rejects(releaseFiles(target), /Private state or credentials cannot be packaged/);
});

for (const host of ['codex', 'claude']) test(`installer preserves existing ${host} skills and supports explicit replacement`, async () => {
  const target = await mkdtemp(join(tmpdir(), 'systrack-explorer-install-'));
  const dry = await install({ host, target, dryRun: true });
  await assert.rejects(lstat(dry.destination), { code: 'ENOENT' });
  const first = await install({ host, target });
  const contents = await readFile(join(first.destination, 'SKILL.md'), 'utf8');
  await assert.rejects(install({ host, target }), /already exists/);
  const second = await install({ host, target, replace: true });
  assert.equal(await readFile(join(second.backup, 'SKILL.md'), 'utf8'), contents);
  assert.equal(await readFile(join(second.destination, 'SKILL.md'), 'utf8'), contents);
});
