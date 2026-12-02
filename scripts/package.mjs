#!/usr/bin/env node
import { readFile, readdir, mkdir, writeFile, lstat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import { dirname, resolve, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const allow = ['plugin.json', '.claude-plugin/plugin.json', '.codex-plugin/plugin.json', '.gitignore', '.gitattributes', 'package.json', 'README.md', 'START-HERE.md', 'PHONE-START.md', 'CHANGELOG.md', 'AGENTS.md', 'CLAUDE.md', 'examples', 'skills', 'scripts', 'tests'];
export async function releaseFiles(root = ROOT) {
  const entries = [];
  async function walk(path) {
    const name = relative(root, path).replaceAll('\\', '/');
    if (/(?:^|\/)(?:profiles|environments|sessions|captures|node_modules|dist|\.git|\.systrack-explorer|\.demo-state)(?:\/|$)/i.test(name) ||
        (name !== 'skills/systrack-explorer/catalog/credentials.json' && /(?:^|\/)(?:\.env(?:\..*)?|.*\.local\.json|id_rsa|id_ed25519|credentials(?:\..*)?|token(?:\..*)?)$/i.test(name))) {
      throw new Error('Private state or credentials cannot be packaged: ' + name);
    }
    const info = await lstat(path);
    if (info.isSymbolicLink()) throw new Error('Release cannot contain symlinks');
    if (info.isDirectory()) { for (const name of (await readdir(path)).sort()) await walk(join(path, name)); }
    else if (info.isFile()) entries.push({ name, data: await readFile(path) });
  }
  for (const path of allow) await walk(join(root, path));
  return entries.sort((a, b) => a.name.localeCompare(b.name, 'en'));
}
const crcTable = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = (n & 1) ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function crc32(data) { let crc = 0xffffffff; for (const byte of data) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8); return (crc ^ 0xffffffff) >>> 0; }
export function zip(entries) {
  const files = [], central = []; let offset = 0;
  for (const { name, data } of entries) {
    if (name.startsWith('/') || name.includes('..') || name.includes('\\')) throw new Error('Invalid archive path');
    const filename = Buffer.from(name), packed = deflateRawSync(data), crc = crc32(data);
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x800, 6); local.writeUInt16LE(8, 8);
    local.writeUInt16LE(0x21, 12); local.writeUInt32LE(crc, 14); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(filename.length, 26);
    const directory = Buffer.alloc(46); directory.writeUInt32LE(0x02014b50); directory.writeUInt16LE(20, 4); directory.writeUInt16LE(20, 6); directory.writeUInt16LE(0x800, 8); directory.writeUInt16LE(8, 10);
    directory.writeUInt16LE(0x21, 14); directory.writeUInt32LE(crc, 16); directory.writeUInt32LE(packed.length, 20); directory.writeUInt32LE(data.length, 24); directory.writeUInt16LE(filename.length, 28); directory.writeUInt32LE(offset, 42);
    files.push(local, filename, packed); central.push(directory, filename); offset += local.length + filename.length + packed.length;
  }
  const directorySize = central.reduce((n, b) => n + b.length, 0), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(directorySize, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...files, ...central, end]);
}
export async function packageRelease(root = ROOT) {
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const files = await releaseFiles(root);
  const manifest = { name: pkg.name, version: pkg.version, files: files.map(({ name, data }) => ({ path: name, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') })) };
  files.push({ name: 'RELEASE-MANIFEST.json', data: Buffer.from(JSON.stringify(manifest, null, 2) + '\n') });
  const bytes = zip(files), filename = `${pkg.name}-${pkg.version}.zip`, output = join(root, 'dist');
  await mkdir(output, { recursive: true });
  await writeFile(join(output, filename), bytes);
  const checksum = createHash('sha256').update(bytes).digest('hex');
  await writeFile(join(output, 'SHA256SUMS.txt'), `${checksum}  ${filename}\n`);
  await writeFile(join(output, 'RELEASE-MANIFEST.json'), JSON.stringify(manifest, null, 2) + '\n');
  return { archive: join(output, filename), sha256: checksum, bytes: bytes.length, files: files.length };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { console.log(JSON.stringify(await packageRelease(), null, 2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
