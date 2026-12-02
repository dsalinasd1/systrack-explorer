#!/usr/bin/env node
/** Rebuild the portable catalog from a local, already-authorized research export. */
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = '0.1.0-beta.1';
const DATE = '2026-11-22';
const digest = value => createHash('sha256').update(value).digest('hex');
const slug = value => String(value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const unique = list => [...new Set(list)];
const canonicalPath = path => String(path).replace(/\{[^}]+\}/g, '{}');
const keyFor = (method, path) => `${method} ${canonicalPath(path)}`;
const recordKey = record => `${keyFor(record.method, record.path)}${record.observationDiscriminator ? `|${record.observationDiscriminator}` : ''}`;
const commonUnknowns = ['current tenant entitlement', 'effective caller permissions', 'current response schema and version', 'rate and concurrency limits'];

function classifyAccess(method, path, title, explicit) {
  if (explicit === 'write' || /destructive|mutat/.test(explicit ?? '')) return 'write';
  if (/query-execution/.test(explicit ?? '') || /batch\/execute/.test(path)) return 'unknown';
  if (method === 'GET' || method === 'HEAD') {
    // Some observed GET helpers dispatch work; method alone is not a safety contract.
    if (/(?:\/|^)(?:run|execute|delete|save|reboot|condense|cancel)(?:\/|\?|$)/i.test(path)) return 'unknown';
    return 'read';
  }
  if (method === 'POST' && /\b(?:search|query)\b/i.test(title) && !/generate|execute|test|broadcast/i.test(title)) return 'read';
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return 'write';
  return 'unknown';
}

function classifyAI(path, family, title) {
  if (/^\/systrackaiapi\/conversations(?:\/[^/]+)?$/i.test(path) && /start|continue/i.test(title)) return 'required';
  if (/nlq|systrackai|aicore|natural.language/i.test(`${path} ${family} ${title}`) && !/auditapi/i.test(path)) return 'unknown';
  return 'none';
}

function locality(path, title) {
  if (/\/child(?:\/|$)|\bfrom child\b/i.test(`${path} ${title}`)) return { value: 'endpoint', basis: 'Explicit child source in reference path/title; cache and live availability still need verification.' };
  if (/\/master(?:\/|$)|\bcentral\b|\bmaster database\b/i.test(`${path} ${title}`)) return { value: 'cloud', basis: 'Central/master source in reference path/title; this is central storage on cloud and on-premises deployments.' };
  return { value: 'unknown', basis: 'No physical storage assertion derived from the API family or device identifier.' };
}

function fieldRecord(field) {
  const parts = field.descriptor ?? [];
  return { name: String(parts[0] ?? 'unknown'), type: String(parts[1] ?? 'unknown'), required: parts.includes('required'), locator: field.id ?? null };
}

function parseParameters(article) {
  return (article.parameterSections ?? []).filter(s => /^(Path|Query) parameters$/.test(s.section)).flatMap(s => s.parameters.map(p => {
    const parts = (p.descriptor ?? '').split('\n');
    return { name: parts[0], in: s.section.startsWith('Path') ? 'path' : 'query', type: p.type ?? parts[1] ?? 'unknown', required: parts.includes('required') };
  }));
}

function officialRecord(article) {
  const path = article.header?.find(value => typeof value === 'string' && value.startsWith('/'));
  if (!path || !article.url?.startsWith('https://documentation.lakesidesoftware.com/apidocs/')) throw new Error(`Missing official route/source: ${article.title}`);
  const location = locality(path, article.title);
  const fields = article.fieldDescriptors ?? [];
  return {
    id: `official:${article.url.split('/').pop()}`, title: article.title, family: article.family,
    method: article.method, path, pathStatus: 'documented-template',
    auth: unique((article.authFacts ?? []).filter(value => /-key$/i.test(value))),
    authHeader: (article.authFacts ?? []).includes('systrack-api-key') ? 'systrack-api-key' : null,
    internalOnly: article.internalOnly === true, sourceUrl: article.url, support: 'documented',
    aiDependency: classifyAI(path, article.family, article.title),
    access: classifyAccess(article.method, path, article.title), locality: location.value, localityBasis: location.basis,
    parameters: parseParameters(article), requestFields: fields.filter(f => f.id?.includes('-req-')).map(fieldRecord),
    responseFields: fields.filter(f => f.id?.includes('-resp-')).map(fieldRecord),
    responseSummary: 'Captured rendered field names and types. Locators identify documentation elements, not JSON pointers. Alternatives and unexpanded constraints may be missing.',
    responseCodes: article.responseCodes ?? [], executable: false,
    evidence: [{ kind: 'official-reference', sourceUrl: article.url, observedAt: article.observedAt ?? DATE, validation: 'documentation-read-only' }],
    unknowns: [...commonUnknowns, 'complete machine-readable request/response constraints'],
  };
}

function privateRecord({ method, path, family, title, file, source, effect, query, response }) {
  method = method ?? 'UNKNOWN';
  path = typeof path === 'string' && path ? path : 'UNKNOWN';
  // Static expressions are retained as evidence, never evaluated or turned into runnable URLs.
  const pathStatus = /^\/[A-Za-z0-9]/.test(path) && !/[\[\]`+]/.test(path) ? 'observed-template' : 'unresolved-expression';
  const location = locality(path, title ?? '');
  // Unknown/dynamic routes cannot be equated just because their captured text is the same.
  const discriminator = pathStatus === 'unresolved-expression' ? `${file}:${source?.characterOffset ?? title}` : null;
  return {
    id: `observed:${digest(`${keyFor(method, path)}${discriminator ? `|${discriminator}` : ''}`).slice(0,20)}`, title: title || `${family}: ${method} ${path}`,
    family, method, path, pathStatus, auth: ['native-session-unverified'], authHeader: null,
    ...(discriminator ? { observationDiscriminator: discriminator } : {}),
    internalOnly: false, sourceUrl: null, support: 'observed-private',
    aiDependency: classifyAI(path, family, title), access: classifyAccess(method, path, title, effect),
    locality: location.value, localityBasis: location.basis,
    parameters: [...path.matchAll(/\{([A-Za-z][A-Za-z0-9_]*)\}/g)].map(m => ({ name: m[1], in: 'path', type: 'unknown', required: true })),
    requestFields: [], responseFields: [],
    responseSummary: response ? String(response).slice(0,300) : 'Private client observation; server response contract remains unverified.',
    responseCodes: [], executable: false,
    evidence: [{ kind: 'static-client-analysis', sourceFile: file, observedAt: DATE, validation: 'not-runtime-tested', ...(source?.characterOffset != null ? { sourceOffset: source.characterOffset } : {}) }],
    unknowns: [...commonUnknowns, 'supported integration contract', 'authentication header and API-key compatibility', 'complete request/response schema', ...(pathStatus === 'unresolved-expression' ? ['dynamic path composition'] : [])],
  };
}

const credentialNotes = {
  'SysTrack-API-Read-Only-key': 'Direct SysTrack data reads where the specific endpoint documents this credential.',
  'SysTrack-API-Read-Write-key': 'Direct SysTrack reads and explicitly documented writes; a successful read does not verify write permission.',
  'Audit-API-key': 'Audit service access; separate from general telemetry access.',
  'Ingest-API-key': 'External device/user metadata schema and CSV ingestion operations.',
  'SysTrack-AI-Partner-key': 'SysTrack AI service access; operation-specific licensing and AI dependency still apply.',
  'Data-Egress-Read-Only-key': 'Retrieve signed export download URLs for configured Data Egress exports.',
  'Geolocation-Read-Write-key': 'Read and manage custom geolocation mappings.',
  'native-session-unverified': 'Observed native application session; do not substitute an API key without verification.',
};

export async function buildCatalog(sourceDirectory, outputDirectory = join(projectRoot, 'skills/systrack-explorer/catalog')) {
  const sourceRoot = resolve(sourceDirectory);
  const load = async file => JSON.parse(await readFile(join(sourceRoot, file), 'utf8'));
  const articles = await load('official-reference/endpoint-contracts.json');
  const capabilities = articles.map(officialRecord);
  const byOperation = new Map(capabilities.map(c => [keyFor(c.method, c.path), c]));
  const observations = { examined: 0, matchedOfficial: 0, mergedPrivate: 0, privateAdded: 0 };
  function addPrivate(input) {
    observations.examined++;
    const item = privateRecord(input);
    const existing = byOperation.get(recordKey(item));
    if (existing) {
      if (existing.support === 'documented') observations.matchedOfficial++; else observations.mergedPrivate++;
      for (const evidence of item.evidence) if (!existing.evidence.some(e => JSON.stringify(e) === JSON.stringify(evidence))) existing.evidence.push(evidence);
      existing.observedIn = unique([...(existing.observedIn ?? []), input.family]);
      return existing;
    }
    capabilities.push(item); byOperation.set(recordKey(item), item); observations.privateAdded++;
    return item;
  }
  const workflows = [];
  const configureFile = 'screens/native-static-api-map.json';
  const configure = await load(configureFile);
  for (const helper of configure.apiHelpers ?? []) for (const request of helper.requests ?? []) addPrivate({ method: request.method, path: request.endpointTemplate, family: 'Configure', title: `Configure: ${helper.name}`, file: configureFile, source: helper.source });
  const sreFile = 'screens/native-sre-api-map.json';
  const sre = await load(sreFile);
  for (const request of sre.requests ?? []) addPrivate({ method: request.method, path: request.pathTemplate, family: 'SRE', title: `SRE: ${request.method} ${request.pathTemplate}`, file: sreFile, source: request.source, effect: request.sideEffectClass });
  for (const request of sre.sharedWidgetRequests ?? []) {
    // Only quoted literal bases/endpoints can be resolved without executing vendor JavaScript.
    const literal = expression => typeof expression === 'string' && /^"[^"\\]*"$/.test(expression) ? JSON.parse(expression) : null;
    const base = request.apiBaseExpression == null ? '/api/' : literal(request.apiBaseExpression);
    const endpoint = literal(request.endpointExpression);
    const path = base != null && endpoint != null ? base + endpoint : `UNRESOLVED:${request.apiBaseExpression ?? '/api/'}:${request.endpointExpression ?? 'unknown'}`;
    addPrivate({ method: request.method, path, family: 'SRE shared widgets', title: `Shared widget: ${request.method} ${path}`, file: sreFile, source: request.source });
  }
  const rpFile = 'screens/native-resolve-prevent-api-map.json';
  const resolvePrevent = await load(rpFile);
  for (const request of resolvePrevent.requests ?? []) addPrivate({ method: request.method, path: request.pathTemplate, family: request.source?.file?.includes('prevent') ? 'Prevent' : 'Resolve', title: `${request.source?.file?.includes('prevent') ? 'Prevent' : 'Resolve'}: ${request.helper ?? request.contextFunction ?? request.pathTemplate ?? 'unresolved request'}`, file: rpFile, source: request.source });
  const builderFile = 'screens/dashboard-builder-api-map.json';
  const builder = await load(builderFile);
  for (const api of builder.apis ?? []) addPrivate({ method: api.method, path: api.path, family: 'Dashboard Builder', title: `Dashboard Builder: ${api.id}`, file: builderFile, source: { characterOffset: api.sourceOffsetUtf16 }, effect: api.effect, response: api.contract?.response });

  const identity = privateRecord({ method: 'GET', path: '/api/access', family: 'Tenant identity', title: 'Read tenant identity and version', file: 'gateway/nlq-mcp/src/client.mjs' });
  identity.id = 'observed:tenant-identity'; identity.auth = ['SysTrack-API-Read-Only-key', 'SysTrack-API-Read-Write-key']; identity.authHeader = 'systrack-api-key';
  identity.responseFields = [{ name: 'customerId', type: 'string (uuid)', locator: 'data[0].customerId' }, { name: 'versionnumber', type: 'string', locator: 'data[0].versionnumber' }];
  identity.responseSummary = 'Gateway adapter requires exactly one data row with customerId and versionnumber.';
  identity.evidence = [{ kind: 'gateway-adapter-contract', sourceFile: 'nlq-mcp/src/client.mjs', observedAt: DATE, validation: 'adapter-and-schema-inspected' }, { kind: 'gateway-adapter-contract', sourceFile: 'nlq-mcp/src/contracts.mjs', observedAt: DATE, validation: 'adapter-and-schema-inspected' }];
  identity.unknowns = [...commonUnknowns, 'vendor supported status for this identity route'];
  const oldIdentity = byOperation.get(keyFor('GET', '/api/access'));
  if (oldIdentity) capabilities.splice(capabilities.indexOf(oldIdentity), 1);
  capabilities.push(identity); byOperation.set(keyFor('GET', '/api/access'), identity);

  for (const [app, file, data] of [['Configure', configureFile, configure], ['SRE', sreFile, sre]]) {
    for (const flow of data.capabilityFlows ?? []) {
      const routes = [...(flow.paths ?? []), ...(flow.method && flow.path ? [`${flow.method} ${flow.path}`] : [])].filter(s => typeof s === 'string');
      const operationIds = routes.map(route => { const match = /^(GET|POST|PUT|PATCH|DELETE|HEAD) (.+)$/.exec(route); return match ? byOperation.get(keyFor(match[1], match[2]))?.id : undefined; }).filter(Boolean);
      workflows.push({ id: `workflow:${slug(app)}:${flow.id}`, title: `${app}: ${flow.id.replaceAll('-', ' ')}`, capabilityIds: unique(operationIds), unmappedRoutes: routes.filter(route => { const match = /^(\S+) (.+)$/.exec(route); return !match || !byOperation.has(keyFor(match[1],match[2])); }), evidence: { sourceFile: file, observedAt: DATE, kind: 'static-workflow-analysis' }, status: 'reference-only', executable: false });
    }
  }
  capabilities.sort((a,b) => a.id.localeCompare(b.id));
  const catalog = { schemaVersion: 1, version: VERSION, sourceDate: DATE, scope: 'Known product reference capabilities; tenant availability is discovered separately.', capabilities };
  const graph = makeGraph(capabilities, workflows);
  const coverage = {
    schemaVersion: 1, version: VERSION, sourceDate: DATE, officialEndpointArticles: articles.length,
    internalOnlyOfficialEndpoints: capabilities.filter(c => c.support === 'documented' && c.internalOnly).length,
    privateCapabilities: capabilities.filter(c => c.support === 'observed-private').length,
    totalCapabilities: capabilities.length, observations, workflowReferences: workflows.length,
    nodes: graph.nodes.length, edges: graph.edges.length,
    renderedRequestFields: capabilities.reduce((n,c) => n+c.requestFields.length,0),
    renderedResponseFields: capabilities.reduce((n,c) => n+c.responseFields.length,0),
    unresolvedPrivatePaths: capabilities.filter(c => c.pathStatus === 'unresolved-expression').length,
    families: unique(capabilities.map(c => c.family)).sort(),
    liveTenantVerification: false,
    limitations: [
      'Covers all 200 endpoint articles in the captured reference menu, not every API that may exist in SysTrack.',
      'Private client observations are metadata; matching routes do not prove support, API-key acceptance, or safe execution.',
      'Field descriptors are a partial rendered contract, not a complete OpenAPI or JSON Schema specification.',
      'Endpoint physical schemas, effective collection configuration, retention, units and joins need tenant-specific discovery.',
      'No customer telemetry, device inventory, tenant identifiers, credentials, or Demo schema snapshot is distributed.',
      'Catalog executable=false means reference data grants no execution authority; runtime uses a separately reviewed allowlist.',
    ],
  };
  const credentials = { schemaVersion: 1, sourceDate: DATE, credentials: Object.entries(credentialNotes).map(([id, purpose]) => ({ id, purpose, secretStorage: 'host-environment-reference-only', documentedEndpointCount: capabilities.filter(c => c.support === 'documented' && c.auth.includes(id)).length })) };
  await mkdir(outputDirectory, { recursive: true });
  for (const [name, value] of Object.entries({ capabilities: catalog, graph, coverage, credentials, workflows: { schemaVersion:1, workflows } })) await writeFile(join(outputDirectory, `${name}.json`), JSON.stringify(value, null, 2)+'\n', 'utf8');
  await writeFile(join(outputDirectory,'README.md'), catalogReadme(coverage), 'utf8');
  return coverage;
}

export function makeGraph(capabilities, workflows = []) {
  const nodes = new Map(), edges = new Map();
  const node = record => { if (!nodes.has(record.id)) nodes.set(record.id, record); return record.id; };
  const edge = (source,target,type,properties={}) => { const id = `${source}|${type}|${target}`; if (!edges.has(id)) edges.set(id,{source,target,type,...properties}); };
  for (const capability of capabilities) {
    node({ id: capability.id, kind: 'capability', label: capability.title, support: capability.support, internalOnly: capability.internalOnly, access: capability.access, aiDependency: capability.aiDependency, executable: false });
    const operationId = node({ id:`api:${digest(recordKey(capability)).slice(0,20)}`,kind:'api-operation',label:`${capability.method} ${capability.path}`,method:capability.method,path:capability.path });
    edge(capability.id,operationId,'implemented_by_reference');
    const familyId = node({id:`family:${slug(capability.family)}`,kind:'capability-family',label:capability.family}); edge(capability.id,familyId,'belongs_to');
    const datasetId = node({id:`data-domain:${slug(capability.family)}`,kind:'data-domain',label:capability.family,physicalSchemaKnown:false}); edge(capability.id,datasetId,capability.access==='write'?'may_change':'uses');
    const locationId = node({id:`location:${capability.locality}`,kind:'data-location',label:capability.locality==='cloud'?'Central store (cloud tenant or on-premises master)':capability.locality});
    edge(capability.id,locationId,'source_locality',{evidence:capability.localityBasis});
    for (const auth of capability.auth) { const authId=node({id:`credential:${slug(auth)}`,kind:'credential-type',label:auth}); edge(capability.id,authId,'accepts_credential_alternative'); }
    for (const requirement of ['tenant-identity','effective-permissions', ...(capability.aiDependency==='required'?['external-ai-service']:[]), ...(capability.internalOnly?['internal-integration-eligibility']:[])]) {
      const prerequisiteId=node({id:`prerequisite:${requirement}`,kind:'prerequisite',label:requirement.replaceAll('-',' ')}); edge(capability.id,prerequisiteId,'requires_verification');
    }
    for (const evidence of capability.evidence) {
      const identity = evidence.sourceUrl ?? evidence.sourceFile;
      const evidenceId=node({id:`evidence:${digest(identity).slice(0,20)}`,kind:'evidence-source',label:identity,observedAt:evidence.observedAt,...(evidence.sourceUrl?{url:evidence.sourceUrl}:{})}); edge(capability.id,evidenceId,'supported_by',{kind:evidence.kind});
    }
    for (const [direction,fields] of [['request',capability.requestFields],['response',capability.responseFields]]) {
      if (!fields.length) continue;
      const schemaId=node({id:`schema:${capability.id}:${direction}`,kind:'rendered-schema',label:`${capability.title} ${direction}`,complete:false}); edge(capability.id,schemaId,direction==='request'?'accepts':'returns');
      for (const field of fields) { const fieldId=node({id:`field:${digest(`${schemaId}:${field.locator}`).slice(0,24)}`,kind:'schema-field',label:field.name,type:field.type,locator:field.locator,required:field.required??false}); edge(schemaId,fieldId,'has_field'); }
    }
    if (capability.access==='write') { const verificationId=node({id:'verification:post-action-state',kind:'verification',label:'Observe completion and independently verify intended state'});edge(capability.id,verificationId,'verify_after'); }
  }
  for (const workflow of workflows) {node({id:workflow.id,kind:'workflow',label:workflow.title,status:workflow.status});for(const capabilityId of workflow.capabilityIds)edge(workflow.id,capabilityId,'includes_capability');}
  return { schemaVersion:1,version:VERSION,sourceDate:DATE,scope:'Portable reference graph; tenant observations are separate overlays.',nodes:[...nodes.values()].sort((a,b)=>a.id.localeCompare(b.id)),edges:[...edges.values()].sort((a,b)=>`${a.source}|${a.type}|${a.target}`.localeCompare(`${b.source}|${b.type}|${b.target}`)) };
}

function catalogReadme(coverage) { return `# SysTrack Explorer reference catalog\n\nVersion ${VERSION}. Source snapshot: ${DATE}.\n\nThis catalog contains ${coverage.officialEndpointArticles} captured official endpoint articles and ${coverage.privateCapabilities} additional observed capabilities. It records ${coverage.renderedRequestFields} request fields and ${coverage.renderedResponseFields} response fields. The graph has ${coverage.nodes} nodes and ${coverage.edges} relationships.\n\n- \`capabilities.json\`: operation contracts, credential alternatives, evidence and unknowns.\n- \`graph.json\`: capability, API, credential, source, schema, workflow and verification relationships.\n- \`credentials.json\`: credential purpose, with no secret values.\n- \`workflows.json\`: observed workflow references; unmapped routes remain explicit.\n- \`coverage.json\`: counts and limitations.\n\n## Evidence rules\n\nDocumented, internal-only, observed-private, implemented and available-now are separate facts. All catalog records have \`executable: false\`: importing metadata does not enable an operation. The runtime owns a separate allowlist. A private route matching an official path keeps both evidence sources without adopting native UI credentials.\n\nParameter and field types are captured rendered descriptors, not complete JSON Schema. Field locators are documentation element IDs unless a specific adapter contract says otherwise; they are not automatically JSON pointers. Central/cloud locality means the central store, which may be an on-premises master. Unknown locality remains unknown. No joins are inferred from matching field names.\n\n## Rebuild\n\nMaintainers with the retained research export can run:\n\n\`\`\`text\nnode scripts/build-catalog.mjs --source <sre-capability-catalog-directory>\n\`\`\`\n\nThe script uses only approved metadata fields. It does not execute vendor code, query a tenant, or require the gateway to run. Private observation provenance retains source filenames and offsets while omitting environment URLs and capture data. End users use the bundled catalog; the source research directory is not required.\n`; }

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args=process.argv.slice(2), index=args.indexOf('--source');
  if (index<0 || !args[index+1]) {console.error('Usage: node scripts/build-catalog.mjs --source <research-directory> [--output <catalog-directory>]');process.exitCode=2;}
  else {const out=args.indexOf('--output');try {console.log(JSON.stringify(await buildCatalog(args[index+1],out>=0?resolve(args[out+1]):undefined),null,2));}catch(error){console.error(error.message);process.exitCode=1;}}
}
