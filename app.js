import {ProjectApi,scan,approve,applyPlan,labels,csv} from './core.js?v=0.1.4';
import {demoHost} from './demo.js?v=0.1.4';
const $=id=>document.getElementById(id);
let api,plan,approved,report,busy=false,stop=false,isDemo=false,consumed=false;
const selected=new Set();
function node(tag,text,className){const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(className)el.className=className;return el;}
function message(text,error=false){$('message').hidden=false;$('message').className=error?'error':'';$('message').textContent=text;}
function setBusy(value){busy=value;for(const e of $('settings').elements)e.disabled=value;$('scan').textContent='Testkör matchning →';$('export').disabled=value;$('filter').disabled=value;$('prepare').disabled=value||!selected.size||consumed;$('all').disabled=value||consumed;$('consent').disabled=value;$('apply').disabled=value||!$('consent').checked;$('cancel').disabled=value;}
function invalidate(){plan=null;approved=null;report=null;selected.clear();consumed=false;$('review').hidden=true;$('confirm').hidden=true;$('result').hidden=true;$('message').hidden=true;$('step2').classList.remove('active');$('step3').classList.remove('active');}
function download(filename,content,type){const url=URL.createObjectURL(new Blob([content],{type})),a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}
function render(){
  if(!plan)return;
  const rows=plan.rows,filter=$('filter').value;
  $('stats').replaceChildren(...[
    [rows.filter(r=>r.status==='ready').length,'Redo att koppla'],[rows.filter(r=>r.status==='exists').length,'Redan kopplade'],[rows.filter(r=>r.status==='missing').length,'Dokument saknas'],[rows.filter(r=>['ambiguous','removed','uncertain'].includes(r.status)).length,'Behöver granskas']
  ].map(([n,title])=>{const el=node('div',undefined,'stat');el.append(node('strong',n),node('span',title));return el;}));
  $('scope').textContent=`${rows.length} unika parametervärden · ${plan.matchingObjectCount} objekt med valda värden · ${plan.objectCount} undersökta objekt i lagret. ${plan.config.codeFilter?'Kod att matcha: '+plan.config.codeFilter+'. ':''}PDF-dokument söks i alla mappar. ${plan.emptyCount} objekt saknar värde. Byggnad ${plan.config.buildingId}. Testkörd ${new Date(plan.createdAt).toLocaleString('sv-SE')}.`;
  $('rows').replaceChildren(...rows.filter(r=>filter==='all'||r.status===filter).map(row=>{
    const tr=node('tr'),pick=node('td'),checkbox=node('input');checkbox.type='checkbox';checkbox.disabled=busy||consumed||row.status!=='ready';checkbox.checked=selected.has(row.objectId);checkbox.setAttribute('aria-label',`Välj ${row.value}`);
    checkbox.addEventListener('change',()=>{checkbox.checked?selected.add(row.objectId):selected.delete(row.objectId);$('confirm').hidden=true;approved=null;selectionState();});pick.append(checkbox);
    const value=node('td'),doc=node('td'),status=node('td');value.append(node('strong',row.value));
    if(row.document){doc.append(node('span',row.document.filename),node('small',row.document.path||'Sökväg saknas'));}
    else doc.textContent=row.candidates?.length?row.candidates.map(d=>`${d.filename} (${d.path||d.id})`).join(' / '):'—';
    status.append(node('span',labels[row.status]||row.status,'status '+row.status));tr.append(pick,value,doc,node('td',row.elementCount),status);return tr;
  }));
  selectionState();
}
function selectionState(){const ready=plan?.rows.filter(r=>r.status==='ready')||[];$('selected').textContent=`${selected.size} av ${ready.length} valda`;$('prepare').disabled=busy||consumed||!selected.size;$('all').checked=ready.length>0&&ready.every(r=>selected.has(r.objectId));$('all').indeterminate=selected.size>0&&!$('all').checked;}
$('settings').addEventListener('input',()=>{if(!busy)invalidate();});
$('settings').addEventListener('submit',async e=>{
  e.preventDefault();if(busy)return;invalidate();setBusy(true);stop=false;
  const config=Object.fromEntries(new FormData($('settings'))); // Disabled controls are excluded: read explicit names below.
  for(const name of ['layer','pset','property','codeFilter'])config[name]=$('settings').elements.namedItem(name).value;
  try{plan=await scan(api,config,text=>message(text),()=>stop);$('review').hidden=false;$('step2').classList.add('active');render();message(plan.rows.length?'Testkörning klar. Granska träffarna och välj de kopplingar du vill skapa.':plan.config.codeFilter?`Inga parametervärden matchar koden ${plan.config.codeFilter} i valt lager. Kontrollera kod och parameter.`:'Inga ifyllda parametervärden hittades i valt lager. Kontrollera parametergrupp och parameter.');}
  catch(error){message(error.message||'Testkörningen misslyckades.',true);}
  finally{setBusy(false);render();}
});
$('filter').addEventListener('change',render);
$('all').addEventListener('change',()=>{selected.clear();if($('all').checked)for(const r of plan.rows)if(r.status==='ready')selected.add(r.objectId);approved=null;$('confirm').hidden=true;render();});
$('export').addEventListener('click',()=>download('streambim-matchning.csv',csv(plan.rows),'text/csv;charset=utf-8'));
$('prepare').addEventListener('click',()=>{
  try{approved=approve(plan,[...selected]);$('confirm').hidden=false;$('consent').checked=false;$('apply').disabled=true;$('confirmationText').textContent=`${isDemo?'DEMO · ':''}${$('project').textContent}: skapa ${approved.rows.length} kopplingar på ${approved.config.pset}.${approved.config.property}. Urval: ${approved.config.layer}. Kopplingarna gäller dessa parametervärden i hela projektet.`;$('apply').textContent=`${isDemo?'Simulera':'Skapa'} ${approved.rows.length} kopplingar`;$('confirm').scrollIntoView({behavior:'smooth',block:'center'});}
  catch(error){message(error.message,true);}
});
$('consent').addEventListener('change',()=>{$('apply').disabled=!$('consent').checked||busy;});
$('cancel').addEventListener('click',()=>{$('confirm').hidden=true;approved=null;});
$('apply').addEventListener('click',async()=>{
  if(busy||!approved||!$('consent').checked||consumed)return;
  const snapshot=approved;consumed=true;selected.clear();setBusy(true);render();$('confirm').hidden=true;
  try{
    report=await applyPlan(api,snapshot,rows=>message(`${isDemo?'Simulerar':'Kopplar och verifierar'}: ${rows.length} av ${snapshot.rows.length} …`),()=>stop);
    for(const result of report.results){const row=plan.rows.find(r=>r.objectId===result.objectId);Object.assign(row,result);}
    const verified=report.results.filter(r=>r.status==='created').length,uncertain=report.results.filter(r=>r.status==='uncertain').length;
    const complete=report.results.length===snapshot.rows.length&&!uncertain;
    $('resultTitle').textContent=`${isDemo?'Demo klar: ':''}${verified} kopplingar verifierade`;
    $('resultText').textContent=`${complete?'Körningen är klar.':'Körningen stoppades och behöver granskas.'} ${verified} av ${snapshot.rows.length} godkända kopplingar skapades och verifierades på rätt parametervärde. ${report.results.filter(r=>['exists','removed'].includes(r.status)).length} hoppades över efter ny kontroll. ${uncertain} har okänt eller avvikande resultat. ${snapshot.rows.length-report.results.length} kördes inte.${isDemo?' Allt simulerades med exempeldata.':''}`;
    $('result').hidden=false;$('step3').classList.add('active');message(complete?'Körningen är färdig. Hämta rapporten för detaljer.':'Läs rapporten och kontrollera avvikande rader innan du kör igen.',!complete);$('result').scrollIntoView({behavior:'smooth',block:'center'});
  }catch(error){message('Körningen stoppades: '+(error.message||'API-fel')+' Testkör igen och kontrollera eventuella befintliga kopplingar.',true);}
  finally{approved=null;setBusy(false);render();}
});
$('downloadReport').addEventListener('click',()=>download('streambim-verifiering.json',JSON.stringify({...report,demo:isDemo},null,2),'application/json'));
async function setup(host,demo=false){
  isDemo=demo;api=new ProjectApi(host,await host.getProjectId());await api.assertProject();
  let name=`Projekt ${api.projectId}`;
  if(demo)name='Demoprojekt';else try{const raw=await host.makeApiRequest({url:`/mgw/api/v3/projects/${api.projectId}`});const p=typeof raw==='string'?JSON.parse(raw):raw;name=p.data?.attributes?.description||name;}catch{/* ID remains authoritative. */}
  $('project').textContent=`${name} · ID ${api.projectId}`;
  $('connection').textContent=demo?'Exempeldata · DEMO':'Ansluten till StreamBIM';$('connection').className='pill '+(demo?'demo':'connected');
  try{const layers=await host.getLayers();$('layers').replaceChildren(...Object.keys(layers).sort().map(layer=>{const option=node('option');option.value=layer;return option;}));}catch{/* Exact layer name can be entered manually. */}
  if(demo)$('layer').value='EXEMPEL_VÄGG';$('welcome').hidden=true;$('workspace').hidden=false;
}
$('demo').addEventListener('click',async()=>{await setup(demoHost(),true);});
async function init(){
  if(window.self===window.top){$('connection').textContent='Öppnad utanför StreamBIM';$('welcome').hidden=false;return;}
  try{
    const referrer=new URL(document.referrer);
    if(referrer.protocol!=='https:'||!(referrer.hostname==='streambim.com'||referrer.hostname.endsWith('.streambim.com')))throw Error('Öppna widgeten från en betrodd StreamBIM-adress.');
    await Promise.race([window.StreamBIM.connectToParent(window.parent,{}),new Promise((_,reject)=>setTimeout(()=>reject(Error('StreamBIM svarade inte inom 15 sekunder. Kontrollera widgetadressen och att den har aktiverats.')),15000))]);
    await setup(window.StreamBIM.API);
  }catch(error){$('connection').textContent='Ingen projektanslutning';$('connectError').textContent=error.message||'Kunde inte ansluta till StreamBIM.';$('welcome').hidden=false;}
}
window.addEventListener('beforeunload',()=>{stop=true;});
init();
