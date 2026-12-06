import { terms, clean, match, snippets, rows } from './search-core.js';
const memory = new Map(), TTL=300000, MAX_CACHE=24, MAX_RESULTS=600;
let active, results=[], resultId=0, dbPromise;
function db(){
    if(!dbPromise) dbPromise=new Promise((resolve,reject)=>{
        const req=indexedDB.open('sola-scene-finder-v1',1);
        req.onupgradeneeded=()=>req.result.createObjectStore('chats',{keyPath:'key'});
        req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
    }).catch(()=>null);
    return dbPromise;
}
async function readCache(key,persist){
    let item=memory.get(key);
    if(!item&&persist){try{const d=await db();if(d)item=await new Promise((res,rej)=>{const r=d.transaction('chats').objectStore('chats').get(key);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)})}catch{}}
    return item&&Date.now()-item.time<TTL?item:null;
}
async function writeCache(key,data,persist){
    const item={key,time:Date.now(),data};memory.delete(key);memory.set(key,item);
    while(memory.size>MAX_CACHE)memory.delete(memory.keys().next().value);
    if(persist){try{const d=await db();if(d)await new Promise((res,rej)=>{const t=d.transaction('chats','readwrite');t.objectStore('chats').put(item);t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error)})}catch{}}
}
async function clearCache(account){
    for(const k of memory.keys())if(k.startsWith(JSON.stringify(account)+'|'))memory.delete(k);
    try{const d=await db();if(d)await new Promise((res,rej)=>{const t=d.transaction('chats','readwrite'),r=t.objectStore('chats').openCursor();r.onsuccess=()=>{const c=r.result;if(c){if(c.key.startsWith(JSON.stringify(account)+'|'))c.delete();c.continue()}};t.oncomplete=res;t.onerror=()=>rej(t.error)})}catch{}
}
async function post(url,body,headers,signal){
    const r=await fetch(url,{method:'POST',headers,body:JSON.stringify(body),credentials:'same-origin',cache:'no-store',signal});
    if(!r.ok)throw Error(url+' '+r.status);
    return r.json();
}
const pause=()=>new Promise(r=>setTimeout(r,0));
function check(signal){if(signal.aborted)throw new DOMException('Aborted','AbortError')}
async function search(m,signal){
    let found=[],total=0,failed=0,scanned=0,listed=0,catalog=[];
    const query=terms(m.query), current=m.current, persist=!!m.account&&m.persist;
    if(!query.length){postMessage({type:'done',id:m.id,total:0,failed:0,scanned:0,items:[]});return}
    const add=(owner,file)=>catalog.push({...owner,file:String(file)});
    if(m.scope==='chat'){if(current)catalog.push(current)}
    else for(const owner of m.owners){
        check(signal);
        try{
            if(owner.group){for(const f of owner.chats||[])add(owner,f)}
            else{
                const list=await post('/api/characters/chats',{avatar_url:owner.avatar,simple:true},m.headers,signal);
                if(list?.error)continue;
                if(!Array.isArray(list)&&(!list||typeof list!=='object'))throw Error('Invalid list');
                for(const entry of Object.values(list)){const file=entry?.file_id??entry?.file_name?.replace(/\.jsonl$/,'');if(file)add(owner,file)}
            }
        }catch(e){if(signal.aborted)throw e;failed++}
        listed++;postMessage({type:'progress',id:m.id,text:'Reading library '+listed+'/'+m.owners.length});
    }
    if(current&&!catalog.some(c=>c.group===current.group&&c.ownerId===current.ownerId&&c.file===current.file))catalog.unshift(current);
    const unique=new Map(catalog.map(c=>[JSON.stringify([c.group,c.ownerId,c.file]),c]));catalog=[...unique.values()];
    for(const c of catalog){
        check(signal);
        const k=JSON.stringify(m.account)+'|'+JSON.stringify([c.group,c.ownerId,c.file]);
        try{
            const live=current&&c.group===current.group&&c.ownerId===current.ownerId&&c.file===current.file;
            let data;
            if(live)data=m.live;
            else{
                const cached=m.force?null:await readCache(k,persist);
                if(cached)data=cached.data;
                else{
                    const raw=await post(c.group?'/api/chats/group/get':'/api/chats/get',c.group?{id:c.file}:{ch_name:c.name,file_name:c.file,avatar_url:c.avatar},m.headers,signal);
                    check(signal);data=rows(raw,c.group);await writeCache(k,data,persist);
                }
            }
            for(let i=0;i<data.length;i++){
                if(i%64===0){await pause();check(signal)}
                const row=data[i];if(m.role!=='all'&&row.role!==m.role)continue;
                const text=clean(row.text,m.section);
                if(!match(text,query,m.morph))continue;
                total++;
                if(found.length<MAX_RESULTS)found.push({owner:c,id:row.id,role:row.role,name:row.name,date:row.date,snippets:snippets(text,query,m.morph)});
            }
        }catch(e){if(signal.aborted)throw e;failed++}
        scanned++;if(scanned%3===0||scanned===catalog.length)postMessage({type:'progress',id:m.id,text:'Searching '+scanned+'/'+catalog.length+' chats · '+total+' matches'});
    }
    check(signal);results=found;resultId=m.id;
    postMessage({type:'done',id:m.id,total,failed,scanned,stored:found.length,items:found.slice(0,30)});
}
self.onmessage=async({data:m})=>{
    if(m.type==='cancel'){active?.abort();return}
    if(m.type==='page'){if(m.id===resultId)postMessage({type:'page',id:m.id,items:results.slice(m.offset,m.offset+30)});return}
    if(m.type==='clear'){active?.abort();await clearCache(m.account);postMessage({type:'cleared',id:m.id});return}
    if(m.type!=='search')return;
    active?.abort();const controller=new AbortController();active=controller;
    try{await search(m,controller.signal)}catch(e){if(!controller.signal.aborted)postMessage({type:'error',id:m.id,text:String(e.message||e)})}
};
