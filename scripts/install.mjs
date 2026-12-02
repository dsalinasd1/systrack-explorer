#!/usr/bin/env node
import { cp, lstat, mkdir, realpath, rename } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, resolve, join, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export async function install({ host, scope = 'project', target = process.cwd(), replace = false, dryRun = false }) {
  if (!['codex', 'claude'].includes(host)) throw new Error('--host must be codex or claude');
  if (!['project', 'user'].includes(scope)) throw new Error('--scope must be project or user');
  const base = scope === 'user' ? homedir() : resolve(target);
  const skillRoot = join(base, host === 'codex' ? '.agents' : '.claude', 'skills');
  const destination = join(skillRoot, 'systrack-explorer');
  const source = join(root, 'skills', 'systrack-explorer');
  const sourceReal = await realpath(source);
  const relation = relative(sourceReal, destination);
  if (!relation || (!relation.startsWith('..') && !isAbsolute(relation))) throw new Error('Installation cannot be inside its own source');
  // Reject symlinked destination ancestors so installation stays in the chosen tree.
  for (const path of [base, dirname(skillRoot), skillRoot, destination]) {
    const st = await lstat(path).catch(e => { if (e.code !== 'ENOENT') throw e; return null; });
    if (st?.isSymbolicLink()) throw new Error('Symlinked installation paths are not supported: ' + path);
  }
  const exists = await lstat(destination).then(() => true, e => { if (e.code !== 'ENOENT') throw e; return false; });
  if (exists && !replace) throw new Error('Skill already exists. Use --replace to preserve a backup and replace it.');
  if (dryRun) return { dryRun: true, host, scope, source, destination, wouldReplace: exists };
  await mkdir(skillRoot, { recursive: true });
  const staging = join(skillRoot, '.systrack-explorer-install-' + crypto.randomUUID());
  await cp(source, staging, { recursive: true, force: false, errorOnExist: true });
  let backup;
  if (exists) {
    // Outside the skills scan directory; retains the existing install without loading duplicates.
    const backupRoot = join(base, host === 'codex' ? '.agents' : '.claude', 'skill-backups');
    const backupStat = await lstat(backupRoot).catch(e => { if (e.code !== 'ENOENT') throw e; return null; });
    if (backupStat?.isSymbolicLink()) throw new Error('Backup directory must not be a symlink');
    await mkdir(backupRoot, { recursive: true });
    backup = join(backupRoot, 'systrack-explorer-' + Date.now() + '-' + crypto.randomUUID());
    await rename(destination, backup);
  }
  try { await rename(staging, destination); }
  catch (error) { if (backup) await rename(backup, destination); throw error; }
  return { installed: true, host, scope, destination, ...(backup ? { backup } : {}), next: 'Start a fresh session and ask to use SysTrack Explorer.' };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), opts = {};
  try {
    for (let i = 0; i < args.length; i++) {
      const flag = args[i];
      if (flag === '--replace') opts.replace = true;
      else if (flag === '--dry-run') opts.dryRun = true;
      else if (['--host', '--scope', '--target'].includes(flag)) {
        const value = args[++i]; if (!value || value.startsWith('--')) throw new Error('Missing value for ' + flag);
        opts[flag.slice(2)] = value;
      } else if (flag === '--help') {
        console.log('node scripts/install.mjs --host codex|claude [--scope project|user] [--target PATH] [--replace] [--dry-run]');
        process.exit(0);
      } else throw new Error('Unknown argument: ' + flag);
    }
    console.log(JSON.stringify(await install(opts), null, 2));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
