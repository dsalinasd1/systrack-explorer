import { join } from 'node:path';
import { ExplorerError, DEFAULT_STATE_DIR, validateProfile, initProfile, loadProfile, createClient,
  loadCatalog, loadReferenceGraph, discoveryPlan, discover } from './runtime.mjs';

// Configuration comes from the selected host, never from repository files or chat.
export async function connect({ name = 'cloud', stateDir = DEFAULT_STATE_DIR, plan = false,
  env = process.env, clientOptions = {} } = {}) {
  const missing = ['SYSTRACK_BASE_URL', 'SYSTRACK_TENANT_ID'].filter(key => typeof env[key] !== 'string' || !env[key].trim());
  if (missing.length) throw new ExplorerError('CONNECTION_CONFIG_REQUIRED',
    'Set the listed environment variables in the host settings. Put SYSTRACK_API_KEY in the host secret settings, never in chat.', { missing });
  if (name === 'demo') throw new ExplorerError('RESERVED_PROFILE_NAME', 'The demo profile name is reserved for synthetic results. Choose another name.');
  const desired = validateProfile({ schemaVersion: 1, name, baseUrl: env.SYSTRACK_BASE_URL.trim(),
    tenantId: env.SYSTRACK_TENANT_ID.trim(), credential: { kind: 'systrack-api-key', env: 'SYSTRACK_API_KEY' } });
  let existing;
  try { existing = await loadProfile(name, stateDir); }
  catch (error) { if (error.code !== 'PROFILE_NOT_FOUND') throw error; }
  const checkBinding = profile => {
    if (profile.baseUrl !== desired.baseUrl || profile.tenantId !== desired.tenantId || profile.credential.env !== desired.credential.env) {
      throw new ExplorerError('CONNECTION_PROFILE_MISMATCH',
        'The saved profile uses different connection settings. Restore the intended settings or use --profile with a new name. Existing state was preserved.');
    }
  };
  if (existing) checkBinding(existing);
  const catalog = await loadCatalog();
  if (plan) return { ...discoveryPlan(desired, catalog), synthetic: false, profileExists: Boolean(existing), credentialStored: false };
  // Validate credential availability before creating a profile. This makes no requests.
  createClient(desired, { ...clientOptions, env });
  let profileCreated = false;
  if (!existing) {
    try {
      existing = (await initProfile({ name, baseUrl: desired.baseUrl, tenantId: desired.tenantId,
        keyEnv: desired.credential.env, stateDir })).profile;
      profileCreated = true;
    } catch (error) {
      if (error.code !== 'PROFILE_EXISTS') throw error;
      existing = await loadProfile(name, stateDir);
      checkBinding(existing);
    }
  }
  const result = await discover({ profile: existing, catalog, referenceGraph: await loadReferenceGraph(),
    stateDir, clientOptions: { ...clientOptions, env } });
  return { ...result, profileCreated, credentialStored: false, readinessPath: join(result.outputDir, 'READINESS.md') };
}
