import {propertyId,linkBody} from './core.js';
// Entirely synthetic data. No customer information or credentials.
export function demoHost(){
  const docs=[['1','VÄGG-101.pdf'],['2','VÄGG-102.pdf'],['3','VÄGG-103.pdf'],['4','VÄGG-104.pdf'],['5','vägg-104.PDF'],['6','VÄGG-105.pdf']].map(([id,filename])=>({id,attributes:{filename,path:'Exempel/Ritningar',revision:'A'}}));
  const links=[['102','2',false],['105','6',true]].map(([n,id,removed])=>({id:'demo-'+n,...linkBody(propertyId('BIP','Element_mark','VÄGG-'+n),id).data,attributes:{'is-deleted':removed}}));
  let next=100;
  return {getProjectId:async()=> '1',getBuildingId:async()=> '100',getLayers:async()=>({'EXEMPEL_VÄGG':true}),makeApiRequest:async({url,method,body})=>{
    const u=new URL(url,'https://demo.invalid'),p=u.pathname;
    if(p.endsWith('/v2/buildings')) return {data:[{id:'100'}]};
    if(p.endsWith('/ifc-searches')) return {searchId:'synthetic'};
    if(p.endsWith('/export/json')){
      const field=atob(u.searchParams.get('fieldNames')).split('|')[2];
      return {data:Number(u.searchParams.get('page[skip]'))?[]:[101,102,103,104,105,106].map((n)=>({GUID:'DEMO-GUID-'+n,Layer:'EXEMPEL_VÄGG',[field]:'VÄGG-'+n}))};
    }
    if(p.endsWith('/v2/documents')) return {data:Number(u.searchParams.get('page[skip]'))?[]:structuredClone(docs)};
    if(p.endsWith('/v2/attachments')) {
      if(method==='POST'){const row={...structuredClone(body.data),id:String(next++)};links.push(row);return {data:row};}
      return {data:structuredClone(links.filter(a=>a.relationships['parent-ifc-object'].data.id===u.searchParams.get('filter[object]')))};
    }
    throw Error('Okänd demooperation.');
  }};
}
