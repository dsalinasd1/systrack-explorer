import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connect } from '../skills/systrack-explorer/scripts/connection.mjs';

const tenant = '00000000-0000-4000-8000-000000000002';
const secret = 'synthetic-host-placeholder';
const env = { SYSTRACK_BASE_URL: 'https://tenant.example', SYSTRACK_TENANT_ID: tenant, SYSTRACK_API_KEY: secret };
const state = () => mkdtemp(join(tmpdir(), 'systrack-connect-test-'));
const syntheticFetch = async url => Response.json({ data: url.pathname === '/api/access'
  ? [{ customerId: tenant, versionnumber: '0.0.0' }]
  : [], status: [] });

test('connection plan needs no secret, does no network I/O, and writes no state', async () => {
  const stateDir = await state();
  const result = await connect({ stateDir, plan: true, env: { ...env, SYSTRACK_API_KEY: undefined },
    clientOptions: { fetchImpl: () => assert.fail('plan must not contact the tenant') } });
  assert.equal(result.maximumRequests, 8);
  assert.equal(result.profileExists, false);
  assert.equal(result.writes, false);
  assert.deepEqual(await readdir(stateDir), []);
});

test('connect initializes once, refreshes on repeat, and never persists the secret', async () => {
  const stateDir = await state();
  let calls = 0;
  const clientOptions = { fetchImpl: async (url, options) => {
    calls++;
    assert.equal(options.headers['systrack-api-key'], secret);
    return syntheticFetch(url);
  } };
  const first = await connect({ stateDir, env, clientOptions });
  const originalProfile = await readFile(join(stateDir, 'profiles/cloud.json'), 'utf8');
  const second = await connect({ stateDir, env, clientOptions });
  assert.equal(first.profileCreated, true);
  assert.equal(second.profileCreated, false);
  assert.equal(second.requestCount, 8);
  assert.equal(calls, 16);
  assert.equal(await readFile(join(stateDir, 'profiles/cloud.json'), 'utf8'), originalProfile);
  assert.equal(originalProfile.includes(secret), false);
  assert.equal(JSON.stringify(second).includes(secret), false);
  assert.match(await readFile(second.readinessPath, 'utf8'), /SysTrack Explorer readiness/);
});

test('changed host configuration does not silently switch the saved tenant', async () => {
  const stateDir = await state();
  await connect({ stateDir, env, clientOptions: { fetchImpl: syntheticFetch } });
  const before = await readFile(join(stateDir, 'profiles/cloud.json'), 'utf8');
  for (const changed of [{ SYSTRACK_BASE_URL: 'https://different.example' },
    { SYSTRACK_TENANT_ID: '00000000-0000-4000-8000-000000000003' }]) {
    await assert.rejects(connect({ stateDir, env: { ...env, ...changed },
      clientOptions: { fetchImpl: () => assert.fail('must reject before network I/O') } }), { code: 'CONNECTION_PROFILE_MISMATCH' });
  }
  assert.equal(await readFile(join(stateDir, 'profiles/cloud.json'), 'utf8'), before);
});

test('missing or malformed connection settings fail without disclosing values or writing profiles', async () => {
  const stateDir = await state();
  await assert.rejects(connect({ stateDir, env: {} }), error => {
    assert.equal(error.code, 'CONNECTION_CONFIG_REQUIRED');
    assert.deepEqual(error.details.missing, ['SYSTRACK_BASE_URL', 'SYSTRACK_TENANT_ID']);
    return true;
  });
  await assert.rejects(connect({ stateDir, env: { ...env, SYSTRACK_API_KEY: undefined } }), { code: 'CREDENTIAL_UNAVAILABLE' });
  await assert.rejects(connect({ stateDir, env: { ...env, SYSTRACK_BASE_URL: `https://user:${secret}@tenant.example` } }), error => {
    assert.equal(error.code, 'INVALID_ORIGIN');
    assert.equal(error.message.includes(secret), false);
    return true;
  });
  assert.deepEqual(await readdir(stateDir), []);
});

test('bootstrap retains the runtime tenant identity check', async () => {
  const stateDir = await state();
  let calls = 0;
  await assert.rejects(connect({ stateDir, env, clientOptions: { fetchImpl: async () => {
    calls++;
    return Response.json({ data: [{ customerId: '00000000-0000-4000-8000-000000000003', versionnumber: '0.0.0' }] });
  } } }), { code: 'TENANT_MISMATCH' });
  assert.equal(calls, 1);
  assert.deepEqual(await readdir(stateDir), ['profiles']);
});
