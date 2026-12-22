import test from 'node:test';
import assert from 'node:assert/strict';
import {propertyId,documentIndex,classify,ProjectApi,scan,approve,applyPlan,linkBody,csv,propertySetsFromHeader,loadLayerCatalog,loadPropertyCodes,assertCatalogContext} from './core.js';
import {demoHost} from './demo.js';
const config={layer:'EXEMPEL_VÄGG',pset:'BIP',property:'Element_mark',codeFilter:''};
async function fixture(){const host=demoHost(),calls=[],original=host.makeApiRequest;host.makeApiRequest=async options=>{calls.push(options);return original(options);};const api=new ProjectApi(host,'1');const plan=await scan(api,config);return {host,calls,api,plan};}
test('virtual target preserves original UTF-8 property value, including zeros and spaces',()=>{
  const id=propertyId('BIP','Element_mark',' VV001 Å ');
  assert.equal(Buffer.from(id,'base64url').toString('utf8'),'ifcelement~BIP~Element_mark~str~ VV001 Å ');
  assert.ok(!/[+/=]/.test(id));
});
test('PDF matching preserves leading zeros and detects collisions across all folders',()=>{
  const docs=[['1',' VV001.PDF','A'],['2','vv001.pdf','A/Sub'],['3','VV1.pdf','AB'],['4','VV001.dwg','A']].map(([id,filename,path])=>({id,attributes:{filename,path}}));
  const index=documentIndex(docs);assert.equal(index.get('vv001').length,2);assert.equal(index.get('vv1').length,1);
  assert.equal(classify('VV001',index.get('vv001'),[],config).status,'ambiguous');
});
test('a code filters exact property values, searches all folders and creates one shared property attachment',async()=>{
  const host=demoHost(),calls=[],original=host.makeApiRequest;
  host.makeApiRequest=async options=>{
    calls.push(options);const result=await original(options);
    if(options.url.includes('/export/json')&&!new URL(options.url,'https://test.invalid').searchParams.get('page[skip]').match(/^[1-9]/)){
      const first=result.data[0];result.data.push({...first,GUID:'ANOTHER-GUID'});
    }
    if(options.url.includes('/v2/documents')&&result.data.length)result.data[0].attributes.path='Annan/mapp';
    return result;
  };
  const api=new ProjectApi(host,'1'),plan=await scan(api,{...config,codeFilter:' vägg-101 '});
  assert.equal(plan.rows.length,1);assert.equal(plan.rows[0].value,'VÄGG-101');assert.equal(plan.rows[0].elementCount,2);
  assert.equal(plan.matchingObjectCount,2);assert.equal(plan.rows[0].document.path,'Annan/mapp');
  const result=await applyPlan(api,approve(plan,[plan.rows[0].objectId]));assert.equal(result.results[0].status,'created');
  const writes=calls.filter(c=>c.method==='POST'&&c.url.endsWith('/v2/attachments'));assert.equal(writes.length,1);
  assert.equal(Buffer.from(writes[0].body.data.relationships['parent-ifc-object'].data.id,'base64url').toString('utf8'),'ifcelement~BIP~Element_mark~str~VÄGG-101');
  const exact=await scan(api,{...config,codeFilter:'VÄGG-10'});assert.equal(exact.rows.length,0);
});
test('scan is read-only except ephemeral search and classifies all review states',async()=>{
  const {plan,calls}=await fixture();
  assert.deepEqual(plan.rows.map(r=>r.status),['ready','exists','ready','ambiguous','removed','missing']);
  assert.equal(plan.rows.length,6);
  assert.ok(calls.filter(c=>c.method==='POST').every(c=>c.url.endsWith('/ifc-searches')));
  assert.deepEqual(calls.find(c=>c.method==='POST').body.rules[0][0],{buildingId:'100',propKey:'Layer',operator:'=',propValue:config.layer});
  assert.ok(calls.filter(c=>c.url.includes('/export/json')).every(c=>new URL(c.url,'https://test.invalid').searchParams.get('queue')==='searchResultTableView'));
  assert.equal(calls.filter(c=>c.url.includes('/v2/attachments')).length,6);
});
test('scan ignores other buildings and apply refuses a changed building',async()=>{
  const {api,host,plan,calls}=await fixture(),orig=host.makeApiRequest;
  host.makeApiRequest=async o=>o.url.endsWith('/v2/buildings')?{data:[{id:'100'},{id:'200'}]}:orig(o);
  calls.length=0;await scan(api,config);assert.equal(calls.filter(c=>c.method==='POST').length,1);
  host.getBuildingId=async()=> '200';await assert.rejects(applyPlan(api,approve(plan,[plan.rows[0].objectId])),/Byggnaden har bytts/);
});
test('approval cannot include existing or unknown rows and is independent of later UI mutations',async()=>{
  const {plan}=await fixture();
  assert.throws(()=>approve(plan,[plan.rows[1].objectId]));assert.throws(()=>approve(plan,['unknown']));
  const approved=approve(plan,[plan.rows[0].objectId]);plan.rows[0].value='changed';assert.equal(approved.rows[0].value,'VÄGG-101');
});
test('apply creates only approved mappings on property values and verifies without duplicate re-creation',async()=>{
  const {api,plan,calls}=await fixture(),approved=approve(plan,plan.rows.filter(r=>r.status==='ready').map(r=>r.objectId));
  const result=await applyPlan(api,approved);
  assert.equal(result.results.length,2);assert.ok(result.results.every(r=>r.status==='created'));
  const writes=calls.filter(c=>c.url.endsWith('/v2/attachments')&&c.method==='POST');assert.equal(writes.length,2);
  for(const w of writes){assert.equal(w.body.data.attributes.category,'document');assert.ok(approved.rows.some(r=>r.objectId===w.body.data.relationships['parent-ifc-object'].data.id));}
  const again=await scan(api,config);assert.equal(again.rows.filter(r=>r.status==='ready').length,0);
  const repeated=await applyPlan(api,approved);assert.ok(repeated.results.every(r=>r.status==='exists'));assert.equal(calls.filter(c=>c.url.endsWith('/v2/attachments')&&c.method==='POST').length,2);
});
test('project switch blocks writes and document changes fail preflight for entire batch',async()=>{
  const {host,api,plan,calls}=await fixture(),approved=approve(plan,[plan.rows[0].objectId]);
  host.getProjectId=async()=> '2';await assert.rejects(applyPlan(api,approved),/Projektet har bytts/);
  host.getProjectId=async()=> '1';const orig=api.documents.bind(api);api.documents=async()=>{const docs=await orig();docs[0].attributes.revision='B';return docs;};
  await assert.rejects(applyPlan(api,approved),/har ändrats/);assert.equal(calls.filter(c=>c.write||c.url.endsWith('/v2/attachments')&&c.method==='POST').length,0);
});
test('lost write response is resolved by readback, never retried',async()=>{
  const {api,plan,host,calls}=await fixture(),orig=host.makeApiRequest;
  host.makeApiRequest=async options=>{const result=await orig(options);if(options.method==='POST'&&options.url.endsWith('/v2/attachments'))throw Error('lost response');return result;};
  const result=await applyPlan(api,approve(plan,[plan.rows[0].objectId]));
  assert.equal(result.results[0].status,'created');assert.equal(result.results[0].recoveredResponse,true);assert.equal(calls.filter(c=>c.method==='POST'&&c.url.endsWith('/v2/attachments')).length,1);
});
test('unverified write stops remaining rows and is reported as uncertain',async()=>{
  const {api,plan,host,calls}=await fixture(),orig=host.makeApiRequest;
  host.makeApiRequest=async o=>{if(o.method==='POST'&&o.url.endsWith('/v2/attachments')){calls.push(o);throw Error('offline');}return orig(o);};
  const approved=approve(plan,plan.rows.filter(r=>r.status==='ready').map(r=>r.objectId)),result=await applyPlan(api,approved);
  assert.equal(result.results.length,1);assert.equal(result.results[0].status,'uncertain');assert.equal(result.approvedCount,2);
  assert.equal(calls.filter(c=>c.method==='POST'&&c.url.endsWith('/v2/attachments')).length,1);
});
test('wrong parent attachments fail closed, and removed links are never restored',async()=>{
  const {api,plan,host,calls}=await fixture(),approved=approve(plan,[plan.rows[0].objectId]),orig=host.makeApiRequest;
  host.makeApiRequest=async o=>o.url.includes('/v2/attachments')?{data:[{id:'bad',...linkBody('wrong-parent','1').data}]}:orig(o);
  await assert.rejects(api.attachments(plan.rows[0]),/parametervärde/);
  assert.equal((await applyPlan(api,approved)).results[0].status,'uncertain');
  assert.equal(calls.filter(c=>c.method==='POST'&&c.url.endsWith('/v2/attachments')).length,0);
});
test('pagination repetition is detected and CSV escapes spreadsheet formulas',async()=>{
  const api=new ProjectApi({getProjectId:async()=> '1',makeApiRequest:async()=>({data:[{id:'1'}]})},'1');
  await assert.rejects(api.pages('/v2/documents'),/upprepade/);
  assert.ok(csv([{value:'=1+1',status:'missing'}]).includes('"\'=1+1"'));
});
test('host clone failures identify the failed operation without leaking response data',async()=>{
  const api=new ProjectApi({getProjectId:async()=> '1',makeApiRequest:async()=>{throw Error("Failed to execute 'postMessage' on 'MessagePort': XMLHttpRequest object could not be cloned.");}},'1');
  await assert.rejects(api.request('/v2/buildings'),error=>error.message.includes('GET /v2/buildings')&&error.message.includes('HTTP-status saknas'));
});
test('property lists use the complete union header, deduplicate fields and skip built-in fields',()=>{
  const sets=propertySetsFromHeader([{id:'GUID'},{id:'Layer'},{id:'BIP~Element_mark',datatype:'str',pset:true},{id:'BIP~Element_mark'}, {id:'BIP~OnlyOnAnotherObject'},{id:'Skanska~TypeID'}, {id:'bad~key~str'},null]);
  assert.deepEqual(sets,[{name:'BIP',properties:['Element_mark','OnlyOnAnotherObject']},{name:'Skanska',properties:['TypeID']}]);
  assert.throws(()=>propertySetsFromHeader(null),/Parameterlistan saknas/);
});
test('catalog and codes are scoped to the chosen layer and do not create attachments',async()=>{
  const host=demoHost(),calls=[],orig=host.makeApiRequest;
  host.makeApiRequest=async o=>{calls.push(o);return orig(o);};const api=new ProjectApi(host,'1');
  const walls=await loadLayerCatalog(api,'EXEMPEL_VÄGG');assert.deepEqual(walls.sets.map(s=>s.name),['BIP','Pset_WallCommon']);
  assert.deepEqual(await loadPropertyCodes(api,walls,'BIP','Element_mark'),['VÄGG-101','VÄGG-102','VÄGG-103','VÄGG-104','VÄGG-105','VÄGG-106']);
  const vent=await loadLayerCatalog(api,'EXEMPEL_VENT');assert.deepEqual(vent.sets,[{name:'Skanska',properties:['ProductCode','TypeID']}]);
  assert.deepEqual(await loadPropertyCodes(api,vent,'Skanska','TypeID'),['TD201','TD202']);
  await assert.rejects(loadPropertyCodes(api,vent,'BIP','Element_mark'),/Välj en parameter/);
  assert.ok(calls.filter(c=>c.method==='POST').every(c=>c.url.endsWith('/ifc-searches')));
  assert.equal(calls.filter(c=>c.url.includes('/v2/attachments')).length,0);
});
test('stale building context and incomplete catalog responses fail closed',async()=>{
  const host=demoHost(),api=new ProjectApi(host,'1'),catalog=await loadLayerCatalog(api,'EXEMPEL_VÄGG');
  host.getBuildingId=async()=> '200';await assert.rejects(assertCatalogContext(api,catalog),/Projekt eller byggnad har bytts/);
  host.getBuildingId=async()=> '100';const orig=host.makeApiRequest;
  host.makeApiRequest=async o=>{const r=await orig(o);if(o.url.includes('/export/json'))delete r.header;return r;};
  await assert.rejects(loadLayerCatalog(api,'EXEMPEL_VÄGG'),/Parameterlistan saknas/);
});
