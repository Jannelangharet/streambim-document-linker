export const labels = {ready:'Redo att koppla',exists:'Redan kopplad',missing:'Dokument saknas',ambiguous:'Flera dokument',removed:'Tidigare borttagen',created:'Verifierad',skipped:'Hoppades över',uncertain:'Behöver kontrolleras'};
export const normalize = value => String(value).trim().toLocaleLowerCase('sv-SE');
export const deleted = row => Boolean(row.attributes?.['is-deleted'] || row.attributes?.['deleted-date'] || row.attributes?.['deleted-at']);
export function base64(value) { return btoa(String.fromCharCode(...new TextEncoder().encode(value))); }
export function propertyId(pset,property,value) { return base64(`ifcelement~${pset}~${property}~str~${value}`).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,''); }
export function validateConfig(c) {
  for (const key of ['layer','pset','property']) if (!c[key]?.trim()) throw Error('Fyll i lager, parametergrupp och parameter.');
  if ([c.pset,c.property].some(s=>/[~|]/.test(s))) throw Error('Parameternamnet får inte innehålla ~ eller |.');
  return {layer:c.layer.trim(),pset:c.pset.trim(),property:c.property.trim(),codeFilter:(c.codeFilter||'').trim()};
}
export function documentIndex(documents) {
  const index = new Map();
  for (const doc of documents) {
    const a=doc.attributes||{}, filename=a.filename;
    if (deleted(doc) || typeof filename!=='string' || !/\.pdf$/i.test(filename)) continue;
    const path=String(a.path||'');
    const key=normalize(filename.slice(0,-4));
    const item={id:String(doc.id),filename,path,revision:a.revision??null};
    if (!index.has(key)) index.set(key,[]);
    if (!index.get(key).some(d=>d.id===item.id)) index.get(key).push(item);
  }
  return index;
}
export function activeLinks(attachments, documentId) { return attachments.filter(a=>!deleted(a)&&String(a.relationships?.['linked-document']?.data?.id)===documentId); }
export function classify(value, candidates, attachments, config) {
  let status='missing'; const document=candidates.length===1?candidates[0]:null;
  if(candidates.length>1) status='ambiguous';
  else if(document) {
    const matches=attachments.filter(a=>String(a.relationships?.['linked-document']?.data?.id)===document.id);
    status=matches.some(a=>!deleted(a))?'exists':matches.length?'removed':'ready';
  }
  return {value,objectId:propertyId(config.pset,config.property,value),status,document,candidates};
}
export function linkBody(objectId, documentId) {
  const relationships={
    'parent-ifc-object':{data:{id:objectId,type:'ifc-objects'}},
    'linked-document':{data:{id:documentId,type:'documents'}}
  };
  for(const name of ['parent-topic','parent-topic-comment','parent-topic-viewpoint','parent-workflow','parent-checklist-item','parent-checklist-item-instance','parent-project','parent-checklist','parent-topic-report-template']) relationships[name]={data:null};
  return {data:{type:'attachments',attributes:{'is-deleted':false,category:'document',url:''},relationships}};
}
export class ProjectApi {
  constructor(host,projectId){ if(!/^\d+$/.test(String(projectId))) throw Error('Ogiltigt projekt-ID.'); this.host=host;this.projectId=String(projectId);this.base=`/project-${this.projectId}/api/v1`; }
  async assertProject(){if(String(await this.host.getProjectId())!==this.projectId) throw Error('Projektet har bytts. Öppna widgeten igen och testkör på nytt.');}
  async request(path, {query,body,write=false}={}) {
    await this.assertProject();
    const search=path==='/ifc-searches';
    if (body && !search && !(write&&path==='/v2/attachments')) throw Error('Otillåten skrivoperation.');
    const plain=path.startsWith('/ifc-searches');
    const method=body?'POST':'GET';
    let raw;
    try {
      raw=await this.host.makeApiRequest({url:this.base+path+(query?'?'+new URLSearchParams(query):''),method,...(body?{body}:{}),accept:plain?'application/json':'application/vnd.api+json',contentType:plain?'application/json':'application/vnd.api+json'});
    } catch (error) {
      const cloneFailure=/could not be cloned|DataCloneError|postMessage/i.test(error?.message||'');
      throw new Error(`API-anrop misslyckades: ${method} ${path}. ${cloneFailure?'StreamBIM kunde inte överföra API-felet till widgeten. HTTP-status saknas; adress, behörighet eller anropsformat behöver kontrolleras.':'StreamBIM svarade med ett fel. Kontrollera anslutning och behörighet.'}`,{cause:error});
    }
    const result=typeof raw==='string'?JSON.parse(raw):raw;
    if(!result || result.errors) throw Error('StreamBIM kunde inte slutföra API-anropet. Kontrollera din behörighet.');
    return result;
  }
  async pages(path,query={}) {
    const all=[],seen=new Set();
    for(let page=0;page<1000;page++){
      const {data}=await this.request(path,{query:{...query,'page[limit]':200,'page[skip]':all.length}});
      if(!Array.isArray(data)) throw Error('Oväntat listsvar från StreamBIM.');
      if(!data.length) return all;
      const signature=JSON.stringify(data); if(seen.has(signature)) throw Error('API upprepade samma sida. Testkörningen stoppades.');
      seen.add(signature);all.push(...data);
    }
    throw Error('För många resultatsidor. Begränsa urvalet.');
  }
  documents(){return this.pages('/v2/documents',{'filter[isDeleted]':'false'});}
  async attachments(row){
    // This endpoint ignores pagination: read the complete property-value collection.
    const {data}=await this.request('/v2/attachments',{query:{'filter[object]':row.objectId,'filter[building]':row.buildingIds[0],withDeletedAttachments:'true'}});
    if(!Array.isArray(data)||data.some(a=>a.relationships?.['parent-ifc-object']?.data?.id!==row.objectId)) throw Error('Bilagornas parametervärde kunde inte verifieras.');
    return data;
  }
}
export async function layerSearch(api,layer){
  if(typeof layer!=='string'||!layer.trim()) throw Error('Välj ett lager.');
  const buildingId=String(await api.host.getBuildingId());
  if(!/^\d+$/.test(buildingId)) throw Error('Aktuell byggnad kunde inte verifieras.');
  const {data}=await api.request('/v2/buildings');
  if(!Array.isArray(data)||!data.some(b=>String(b.id)===buildingId)) throw Error('Aktuell byggnad finns inte i projektet.');
  const {searchId}=await api.request('/ifc-searches',{body:{rules:[[{buildingId,propKey:'Layer',operator:'=',propValue:layer}]]}});
  if(!searchId) throw Error('StreamBIM returnerade inget sök-ID.');
  return {projectId:api.projectId,buildingId,layer,searchId};
}
export function propertySetsFromHeader(header){
  if(!Array.isArray(header)) throw Error('Parameterlistan saknas i svaret från StreamBIM.');
  const sets=new Map();
  for(const field of header){
    const id=typeof field==='string'?field:field?.id;
    if(typeof id!=='string') continue;
    const parts=id.split('~');
    if(parts.length!==2||!parts[0]||!parts[1]||parts.some(p=>p.includes('|'))) continue;
    const [pset,property]=parts;
    if(!sets.has(pset)) sets.set(pset,new Set());sets.get(pset).add(property);
  }
  return [...sets].sort(([a],[b])=>a.localeCompare(b,'sv')).map(([name,properties])=>({name,properties:[...properties].sort((a,b)=>a.localeCompare(b,'sv'))}));
}
export async function assertCatalogContext(api,catalog){
  await api.assertProject();
  if(api.projectId!==catalog.projectId||String(await api.host.getBuildingId())!==catalog.buildingId) throw Error('Projekt eller byggnad har bytts. Uppdatera valen.');
}
export async function loadLayerCatalog(api,layer){
  const scope=await layerSearch(api,layer);
  const result=await api.request('/ifc-searches/export/json',{query:{searchId:scope.searchId,fieldUnion:'true',jobFields:'false',fieldLimit:0,'page[limit]':1,'page[skip]':0,queue:'searchResultTableView'}});
  await assertCatalogContext(api,scope);
  if(!Array.isArray(result.data)) throw Error('Kunde inte läsa lagrets parametrar.');
  if(result.data.some(row=>row.Layer!==layer)) throw Error('Parameterlistans lager kunde inte verifieras.');
  return {...scope,sets:result.data.length?propertySetsFromHeader(result.header):[]};
}
export async function loadPropertyCodes(api,catalog,pset,property){
  await assertCatalogContext(api,catalog);
  if(!catalog.sets.some(s=>s.name===pset&&s.properties.includes(property))) throw Error('Välj en parameter från listan.');
  const field=`${pset}~${property}`;
  const rows=await api.pages('/ifc-searches/export/json',{searchId:catalog.searchId,fieldNames:base64(`GUID|Layer|${field}`),fieldUnion:'true',jobFields:'false',fieldLimit:0,queue:'searchResultTableView'});
  const values=new Set();let nonTextCount=0;
  for(const row of rows){
    if(row.Layer!==catalog.layer) throw Error('Kodlistans lager kunde inte verifieras.');
    const value=row[field];
    if(value===null||value===undefined||value==='') continue;
    if(typeof value==='string') values.add(value);else nonTextCount++;
  }
  await assertCatalogContext(api,catalog);
  if(nonTextCount) throw Error('Välj en textparameter för att matcha PDF-namn.');
  return [...values].sort((a,b)=>a.localeCompare(b,'sv',{numeric:true}));
}
export async function scan(api,rawConfig,progress=()=>{},stopped=()=>false){
  const config={...validateConfig(rawConfig),buildingId:String(await api.host.getBuildingId())},groups=new Map();let objectCount=0,emptyCount=0;
  if(!/^\d+$/.test(config.buildingId)) throw Error('Aktuell byggnad kunde inte verifieras. Öppna widgeten igen.');
  const {data:allBuildings}=await api.request('/v2/buildings');
  if(!Array.isArray(allBuildings)) throw Error('Inga byggnader kunde läsas i projektet.');
  const buildings=allBuildings.filter(b=>String(b.id)===config.buildingId);
  if(!buildings.length) throw Error('Aktuell byggnad finns inte i projektets byggnadslista.');
  for(const building of buildings){
    if(stopped()) throw Error('Testkörningen avbröts.');
    progress('Läser valt lager i aktuell byggnad …');
    const {searchId}=await api.request('/ifc-searches',{body:{rules:[[{buildingId:String(building.id),propKey:'Layer',operator:'=',propValue:config.layer}]]}});
    if(!searchId) throw Error('StreamBIM returnerade inget sök-ID.');
    const field=`${config.pset}~${config.property}`;
    const rows=await api.pages('/ifc-searches/export/json',{searchId,fieldNames:base64(`GUID|Layer|${field}`),fieldUnion:'true',jobFields:'false',fieldLimit:0,queue:'searchResultTableView'});
    for(const row of rows){
      if(!Object.hasOwn(row,'Layer')) throw Error('Lagertillhörighet saknas i API-svaret.');
      if(row.Layer!==config.layer) continue;
      const value=row[field]; objectCount++;
      if(value===null||value===undefined||value===''){emptyCount++;continue;}
      if(typeof value!=='string'||!row.GUID) throw Error('Parametern måste innehålla text och objektet måste ha GUID.');
      if(config.codeFilter && normalize(value)!==normalize(config.codeFilter)) continue;
      if(!groups.has(value)) groups.set(value,{guids:new Set(),buildingIds:new Set()});
      groups.get(value).guids.add(`${building.id}:${row.GUID}`);groups.get(value).buildingIds.add(String(building.id));
    }
  }
  if(!objectCount) throw Error('Inga objekt hittades i exakt det angivna lagret i aktuell byggnad.');
  progress('Läser PDF-dokument i alla mappar …'); const index=documentIndex(await api.documents()),rows=[];
  for(const [value,g] of [...groups].sort(([a],[b])=>a.localeCompare(b,'sv'))){
    if(stopped()) throw Error('Testkörningen avbröts.');
    const scope={objectId:propertyId(config.pset,config.property,value),buildingIds:[...g.buildingIds].sort()};
    const row={...classify(value,index.get(normalize(value))||[],await api.attachments(scope),config),buildingIds:scope.buildingIds,elementCount:g.guids.size};
    rows.push(row);progress(`Kontrollerar kopplingar: ${rows.length} av ${groups.size}`);
  }
  return {projectId:api.projectId,config,createdAt:new Date().toISOString(),objectCount,emptyCount,matchingObjectCount:rows.reduce((n,r)=>n+r.elementCount,0),rows};
}
export function approve(plan,selected){
  const ids=new Set(selected),rows=plan.rows.filter(r=>ids.has(r.objectId));
  if(!rows.length||rows.length!==ids.size||rows.some(r=>r.status!=='ready')) throw Error('Välj endast granskade rader som är redo att koppla.');
  return structuredClone({...plan,rows});
}
export async function applyPlan(api,approved,progress=()=>{},stopped=()=>false){
  if(api.projectId!==approved.projectId) throw Error('Godkännandet gäller ett annat projekt.');
  if(String(await api.host.getBuildingId())!==approved.config.buildingId) throw Error('Byggnaden har bytts. Testkör på nytt.');
  await api.assertProject();
  const index=documentIndex(await api.documents()),results=[];
  // Validate ALL documents before the first write. New duplicate/revision => re-run review.
  for(const row of approved.rows){
    if(row.status!=='ready'||row.objectId!==propertyId(approved.config.pset,approved.config.property,row.value)) throw Error('Ogiltig granskningsplan.');
    if(approved.config.codeFilter && normalize(row.value)!==normalize(approved.config.codeFilter)) throw Error('Raden matchar inte den godkända koden. Testkör på nytt.');
    const docs=index.get(normalize(row.value))||[];
    if(docs.length!==1||JSON.stringify(docs[0])!==JSON.stringify(row.document)) throw Error(`Dokumentet för ${row.value} har ändrats. Testkör på nytt.`);
  }
  for(const row of approved.rows){
    if(stopped()) break;
    let before;
    try { before=await api.attachments(row); }
    catch { results.push({...row,status:'uncertain',note:'Kontrollen före skrivning misslyckades; denna rad skrevs inte.'});progress(results);break; }
    const state=classify(row.value,[row.document],before,approved.config);
    if(state.status!=='ready'){results.push({...row,status:state.status});progress(results);continue;}
    let failed=false;
    try { await api.request('/v2/attachments',{body:linkBody(row.objectId,row.document.id),write:true}); }
    catch { failed=true; /* Never retry a write: the server may have committed it. */ }
    let matches=[];
    try { matches=activeLinks(await api.attachments(row),row.document.id); } catch { /* Unknown outcome: stop. */ }
    const verified=matches.length===1;
    results.push({...row,status:verified?'created':'uncertain',attachmentId:verified?String(matches[0].id):null,recoveredResponse:failed&&verified});progress(results);
    if(!verified) break;
  }
  // Final independent read-back of each successful mapping.
  for(const row of results.filter(r=>r.status==='created')){
    try{const matches=activeLinks(await api.attachments(row),row.document.id);if(matches.length!==1||String(matches[0].id)!==row.attachmentId) row.status='uncertain';}
    catch{row.status='uncertain';}
  }
  progress(results);return {projectId:approved.projectId,config:approved.config,finishedAt:new Date().toISOString(),approvedCount:approved.rows.length,results};
}
export function csv(rows){
  const cell=v=>'"'+String(v??'').replace(/^[\s]*[=+@-]/,"'$&").replaceAll('"','""')+'"';
  return '\uFEFF'+[['Parametervärde','Status','PDF','Sökväg','Antal objekt'],...rows.map(r=>[r.value,labels[r.status],r.document?.filename||r.candidates?.map(d=>d.filename).join(' | '),r.document?.path,r.elementCount])].map(r=>r.map(cell).join(';')).join('\r\n');
}
