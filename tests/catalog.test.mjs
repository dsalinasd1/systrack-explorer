import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { makeGraph } from '../scripts/build-catalog.mjs';

const read = async name => JSON.parse(await readFile(new URL(`../skills/systrack-explorer/catalog/${name}.json`,import.meta.url),'utf8'));

test('catalog preserves all official articles and private evidence without enabling execution',async()=>{
  const {capabilities}=await read('capabilities');
  assert.equal(capabilities.filter(c=>c.support==='documented').length,200);
  assert.equal(capabilities.filter(c=>c.support==='documented'&&c.internalOnly).length,14);
  assert.ok(capabilities.filter(c=>c.support==='observed-private').length>100);
  assert.equal(new Set(capabilities.map(c=>c.id)).size,capabilities.length);
  for(const c of capabilities){
    assert.equal(c.executable,false);
    assert.ok(['none','required','unknown'].includes(c.aiDependency));
    assert.ok(['read','write','unknown'].includes(c.access));
    assert.ok(['endpoint','cloud','mixed','unknown'].includes(c.locality));
    assert.ok(Array.isArray(c.auth)); assert.ok(c.evidence.length);
    if(c.support==='documented')assert.match(c.sourceUrl,/^https:\/\/documentation\.lakesidesoftware\.com\/apidocs\//);
  }
});

test('graph is deterministic, linked and has no dangling edge',async()=>{
  const {capabilities}=await read('capabilities'),{workflows}=await read('workflows'),graph=await read('graph');
  assert.deepEqual(makeGraph(capabilities,workflows),graph);
  const ids=new Set(graph.nodes.map(n=>n.id)); assert.equal(ids.size,graph.nodes.length);
  for(const e of graph.edges){assert.ok(ids.has(e.source),e.source);assert.ok(ids.has(e.target),e.target);}
  for(const c of capabilities)assert.ok(ids.has(c.id));
  for(const kind of ['credential-type','api-operation','schema-field','workflow','verification','evidence-source'])assert.ok(graph.nodes.some(n=>n.kind===kind),kind);
});

test('discovery routes have explicit credential and source contracts',async()=>{
  const {capabilities}=await read('capabilities');
  for(const path of ['/api/groups','/api/inventory','/api/inventory/metadata','/api/sensors/definitions','/api/sensoractions','/api/surveys']){
    const c=capabilities.find(c=>c.method==='GET'&&c.path===path&&c.support==='documented');
    assert.ok(c,path);assert.equal(c.internalOnly,false);assert.equal(c.authHeader,'systrack-api-key');assert.ok(c.auth.includes('SysTrack-API-Read-Only-key'));assert.equal(c.aiDependency,'none');
  }
  const identity=capabilities.find(c=>c.id==='observed:tenant-identity');assert.equal(identity.path,'/api/access');assert.equal(identity.support,'observed-private');
});

test('action and AI capabilities remain distinguishable from reads',async()=>{
  const {capabilities}=await read('capabilities');
  const run=capabilities.find(c=>c.path==='/api/sensoractions/run'&&c.support==='documented');assert.equal(run.access,'write');assert.equal(run.aiDependency,'none');assert.ok(run.requestFields.length);
  const conversation=capabilities.find(c=>c.path==='/systrackaiapi/conversations'&&c.method==='POST');assert.equal(conversation.aiDependency,'required');
  const child=capabilities.find(c=>c.path==='/api/inventory/child/{systemId}'&&c.support==='documented');assert.equal(child.locality,'endpoint');
  const master=capabilities.find(c=>c.path==='/api/inventory/master/{systemId}'&&c.support==='documented');assert.equal(master.locality,'cloud');
});

test('portable catalog has no tenant captures, private origins, or machine paths',async()=>{
  for(const name of ['capabilities','graph','coverage','credentials','workflows']){
    const value=JSON.stringify(await read(name));
    assert.doesNotMatch(value,/insiders\.lakesidesoftware\.com|C:\\\\Users|LSCAP[A-Z0-9]+|profiles\.local\.json|"(?:apiKey|secret|password|token)"\s*:\s*"[^"]+"/);
    assert.doesNotMatch(value,/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  }
});
