import {propertyId,linkBody} from './core.js';
// Synthetic data only. No project data or credentials.
export function demoHost(){
  const docs=[['1','VÄGG-101.pdf'],['2','VÄGG-102.pdf'],['3','VÄGG-103.pdf'],['4','VÄGG-104.pdf'],['5','vägg-104.PDF'],['6','VÄGG-105.pdf'],['7','TD201.pdf'],['8','TD202.pdf']].map(([id,filename])=>({id,attributes:{filename,path:'Exempel/Ritningar',revision:'A'}}));
  const links=[['102','2',false],['105','6',true]].map(([n,id,removed])=>({id:'demo-'+n,...linkBody(propertyId('BIP','Element_mark','VÄGG-'+n),id).data,attributes:{'is-deleted':removed}}));
  const walls=[101,102,103,104,105,106].map(n=>({GUID:'DEMO-GUID-'+n,Layer:'EXEMPEL_VÄGG','BIP~Element_mark':'VÄGG-'+n,'Pset_WallCommon~FireRating':'EI60'}));
  const vent=[201,202].map(n=>({GUID:'DEMO-VENT-'+n,Layer:'EXEMPEL_VENT','Skanska~TypeID':'TD'+n,'Skanska~ProductCode':'PRODUKT-'+n}));
  const layers={'EXEMPEL_VÄGG':walls,'EXEMPEL_VENT':vent},searches=new Map();let next=100,searchNumber=0;
  return {getProjectId:async()=> '1',getBuildingId:async()=> '100',getLayers:async()=>({'EXEMPEL_VÄGG':true,'EXEMPEL_VENT':false}),makeApiRequest:async({url,method,body})=>{
    const u=new URL(url,'https://demo.invalid'),p=u.pathname;
    if(p.endsWith('/v2/buildings'))return {data:[{id:'100'}]};
    if(p.endsWith('/ifc-searches')){const searchId='synthetic-'+(++searchNumber);searches.set(searchId,body.rules[0][0].propValue);return {searchId};}
    if(p.endsWith('/export/json')){
      const rows=layers[searches.get(u.searchParams.get('searchId'))]||[];
      const encoded=u.searchParams.get('fieldNames');
      const fields=encoded?new TextDecoder().decode(Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))).split('|'):[...new Set(rows.flatMap(r=>Object.keys(r)))];
      const skip=Number(u.searchParams.get('page[skip]')||0),limit=Number(u.searchParams.get('page[limit]')||200);
      return {header:fields.map(id=>({id,...(id.includes('~')?{pset:true,datatype:'str'}:{})})),data:rows.slice(skip,skip+limit).map(r=>Object.fromEntries(fields.filter(f=>Object.hasOwn(r,f)).map(f=>[f,r[f]])))};
    }
    if(p.endsWith('/v2/documents'))return {data:Number(u.searchParams.get('page[skip]'))?[]:structuredClone(docs)};
    if(p.endsWith('/v2/attachments')){
      if(method==='POST'){const row={...structuredClone(body.data),id:String(next++)};links.push(row);return {data:row};}
      return {data:structuredClone(links.filter(a=>a.relationships['parent-ifc-object'].data.id===u.searchParams.get('filter[object]')))};
    }
    throw Error('Okänd demooperation.');
  }};
}
