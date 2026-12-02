// Synthetic fixtures are intentionally small and contain no captured tenant data.
export const DEMO_PROFILE = Object.freeze({ schemaVersion: 1, name: 'demo', baseUrl: 'https://systrack-demo.invalid',
  tenantId: '00000000-0000-4000-8000-000000000001', credential: { kind: 'systrack-api-key', env: 'SYSTRACK_EXPLORER_DEMO_KEY' }, createdAt: null });
export const DEMO_ENV = Object.freeze({ SYSTRACK_EXPLORER_DEMO_KEY: 'synthetic-demo-placeholder' });
export async function demoFetch(url, options) {
  if (url.origin !== DEMO_PROFILE.baseUrl || options.method !== 'GET') throw new Error('Synthetic fixture request rejected.');
  const responses = {
    '/api/access': { data: [{ customerId: DEMO_PROFILE.tenantId, versionnumber: '0.0.0' }], status: [] },
    '/api/groups': { data: [{ id: 'Synthetic Group', name: 'Synthetic Group' }], status: [] },
    '/api/inventory': { data: [{ className: 'SyntheticHardware' }], status: [] },
    '/api/inventory/metadata': { data: [{ className: 'SyntheticHardware', fieldName: 'MemoryMiB', type: 'integer', unit: 'MiB' }], status: [] },
    '/api/sensors/definitions': { data: [{ id: 'synthetic-sensor', name: 'Synthetic memory sensor' }], status: [] },
    '/api/sensoractions': { data: [{ id: 'synthetic-action', name: 'Synthetic action — never executed', parameters: [] }], status: [] },
    '/api/surveys': { data: [], status: [] },
  };
  return Object.hasOwn(responses, url.pathname) ? Response.json(responses[url.pathname]) : Response.json({ error: 'No synthetic fixture' }, { status: 404 });
}
