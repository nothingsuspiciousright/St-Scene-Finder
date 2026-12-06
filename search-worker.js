import { terms, clean, match, snippets, rows, normalize, stem } from './search-core.js';
import { addWords, possible, valid } from './search-index.js';
import { record, ordered, phraseRank } from './search-groups.js';
const memory=new Map(), summaries=new Map(), catalogs=new Map();
const MAX_CACHE=12, MAX_RESULTS=600, CATALOG_TTL=60000;
let active, results=[], resultId=0, dbPromise, clearing=Promise.resolve(), storageError='';
const prefix=account=>JSON.stringify(account)+'|';
const keyFor=(account,c)=>prefix(account)+JSON.stringify([c.group,c.ownerId,c.file]);
const pause=()=>new Promise(r=>setTimeout(r,0));
function check(signal){if(signal.aborted)throw new DOMException('Aborted','AbortError')}
function db(){
    if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
        const req=indexedDB.open('sola-scene-finder-v1',2);
        req.onupgradeneeded=()=>{const d=req.result;if(!d.objectStoreNames.contains('chats'))d.createObjectStore('chats',{keyPath:'key'});if(!d.objectStoreNames.contains('summaries'))d.createObjectStore('summaries',{keyPath:'key'})};
        req.onsuccess=()=>{req.result.onversionchange=()=>req.result.close();resolve(req.result)};
        req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('Index upgrade blocked by another tab'));
    }).catch(e=>{storageError=String(e.message||e);return null});
    return dbPromise;
}
async function transaction(stores,mode,fn){
    const d=await db();if(!d)throw Error(storageError||'IndexedDB unavailable');
    return new Promise((res,rej)=>{const t=d.transaction(stores,mode);let result;try{result=fn(t)}catch(e){try{t.abort()}catch{}rej(e);return}t.oncomplete=()=>res(typeof result==='function'?result():result);t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||Error('Index transaction aborted'))});
}
async function loadSummaries(account){
    try{
        const entries=await transaction(['summaries'],'readonly',t=>{const r=t.objectStore('summaries').getAll(IDBKeyRange.bound(prefix(account),prefix(account)+'\uffff'));return()=>r.result});
        for(const s of entries||[])if(!summaries.has(s.key)||summaries.get(s.key).time<s.time)summaries.set(s.key,s);
    }catch(e){storageError=String(e.message||e)}
}
async function readData(key,persist){
    let item=memory.get(key);
    if(!item&&persist){try{item=await transaction(['chats'],'readonly',t=>{const r=t.objectStore('chats').get(key);return()=>r.result})}catch(e){storageError=String(e.message||e)}}
    if(item){memory.delete(key);memory.set(key,item);while(memory.size>MAX_CACHE)memory.delete(memory.keys().next().value)}
    return item;
}
async function build(key,data,persist,signal,time){
    // Timestamp before fetching: a concurrent edit must invalidate this snapshot.
    const bits=new Uint8Array(4096);
    for(let i=0;i<data.length;i++){
        if(i%64===0){await pause();check(signal)}
        const text=data[i].text;
        for(const section of ['all','story','recap'])addWords(bits,clean(text,section),normalize,stem);
    }
    check(signal);
    const summary={key,version:2,time,bits},item={key,time,data};
    summaries.set(key,summary);memory.delete(key);memory.set(key,item);
    while(memory.size>MAX_CACHE)memory.delete(memory.keys().next().value);
    if(persist){try{await transaction(['chats','summaries'],'readwrite',t=>{t.objectStore('chats').put(item);t.objectStore('summaries').put(summary)})}catch(e){storageError=String(e.message||e)}}
    return item;
}
async function clearCache(account){
    for(const map of [memory,summaries,catalogs])for(const k of map.keys())if(k.startsWith(prefix(account)))map.delete(k);
    await transaction(['chats','summaries'],'readwrite',t=>{for(const store of ['chats','summaries'])t.objectStore(store).delete(IDBKeyRange.bound(prefix(account),prefix(account)+'\uffff'))});
}
async function post(url,body,headers,signal){
    const r=await fetch(url,{method:'POST',headers,body:JSON.stringify(body),credentials:'same-origin',cache:'no-store',signal});
    if(!r.ok)throw Error(url+' '+r.status);return r.json();
}
async function catalogFor(m,signal){
    const current=m.current;
    if(m.scope==='chat')return {catalog:current?[current]:[],failed:0};
    let catalog=[],failed=0,listed=0;
    const add=(owner,file)=>catalog.push({group:owner.group,ownerId:owner.ownerId,avatar:owner.avatar,name:owner.name,file:String(file)});
    for(const owner of m.owners){
        check(signal);
        try{
            if(owner.group){for(const f of owner.chats||[])add(owner,f)}
            else{
                const k=prefix(m.account)+owner.ownerId;let entry=catalogs.get(k);
                if(m.force||!entry||Date.now()-entry.time>CATALOG_TTL){
                    const list=await post('/api/characters/chats',{avatar_url:owner.avatar,simple:true},m.headers,signal);
                    if(list?.error){listed++;continue}
                    if(!Array.isArray(list)&&(!list||typeof list!=='object'))throw Error('Invalid list');
                    entry={time:Date.now(),files:Object.values(list).map(e=>e?.file_id??e?.file_name?.replace(/\.jsonl$/,'')).filter(Boolean)};
                    catalogs.set(k,entry);
                }
                for(const f of entry.files)add(owner,f);
            }
        }catch(e){if(signal.aborted)throw e;failed++}
        listed++;if(listed%5===0||listed===m.owners.length)postMessage({type:'progress',id:m.id,text:'Reading library '+listed+'/'+m.owners.length});
    }
    if(current)catalog.unshift(current);
    return {catalog:[...new Map(catalog.map(c=>[keyFor(m.account,c),c])).values()],failed};
}
async function search(m,signal){
    await clearing.catch(()=>{});check(signal);storageError='';
    const query=terms(m.query),current=m.current,persist=!!m.account&&m.persist;
    let total=0,failed=0,scanned=0,reused=0,indexed=0,skipped=0,changed=false,truncated=false;
    const groups=new Map();
    results=[];resultId=m.id;
    if(!query.length){postMessage({type:'done',id:m.id,total:0,failed:0,scanned:0,stored:0});return}
    if(persist)await loadSummaries(m.account);
    check(signal);
    const listing=await catalogFor(m,signal),catalog=listing.catalog;failed=listing.failed;
    const progress=()=>{
        if(changed){results=ordered(groups);changed=false;
            postMessage({type:'preview',id:m.id,items:results.slice(0,30)});
        }
        postMessage({type:'progress',id:m.id,text:'Searching '+scanned+'/'+catalog.length+' chats · '+groups.size+' scenes / '+total+' matches · '+reused+' cached · '+indexed+' indexed'});
    };
    for(const c of catalog){
        check(signal);const k=keyFor(m.account,c);
        try{
            const live=current&&keyFor(m.account,current)===k;let data;
            if(live)data=m.live;
            else{
                let summary=summaries.get(k);const dirty=m.dirty?.[k]||0;
                if(!m.force&&valid(summary,dirty)){
                    if(!possible(summary.bits,query,m.morph,stem)){reused++;skipped++;scanned++;if(scanned%8===0||scanned===catalog.length)progress();continue}
                    const cached=await readData(k,persist);
                    if(cached&&cached.time===summary.time){data=cached.data;reused++}
                }
                if(!data){
                    const snapshotTime=Date.now();
                    const raw=await post(c.group?'/api/chats/group/get':'/api/chats/get',c.group?{id:c.file}:{ch_name:c.name,file_name:c.file,avatar_url:c.avatar},m.headers,signal);
                    check(signal);data=rows(raw,c.group);
                    await build(k,data,persist,signal,snapshotTime);indexed++;
                }
            }
            check(signal);
            for(let i=0;i<data.length;i++){
                if(i%128===0){await pause();check(signal)}
                const row=data[i];if(m.role!=='all'&&row.role!==m.role)continue;
                const text=clean(row.text,m.section);if(!match(text,query,m.morph))continue;
                total++;
                const before=groups.size;
                const g=record(groups,c,row,snippets(text,query,m.morph),phraseRank(text,m.query),MAX_RESULTS);
                if(!g||(before===MAX_RESULTS&&groups.size===before&&g.locations.length===1))truncated=true;
                if(g)changed=true;
            }
        }catch(e){if(signal.aborted)throw e;failed++}
        scanned++;
        if(changed||scanned%8===0||scanned===catalog.length)progress();
    }
    check(signal);progress();results=ordered(groups);
    postMessage({type:'done',id:m.id,total,failed,scanned,stored:results.length,reused,indexed,skipped,truncated,items:results.slice(0,30),storageError:persist?storageError:''});
}
self.onmessage=async({data:m})=>{
    if(m.type==='cancel'){active?.abort();return}
    if(m.type==='invalidateCatalog'){for(const k of catalogs.keys())if(k.startsWith(prefix(m.account)))catalogs.delete(k);return}
    if(m.type==='page'){if(m.id===resultId)postMessage({type:'page',id:m.id,items:results.slice(m.offset,m.offset+30)});return}
    if(m.type==='clear'){active?.abort();clearing=clearing.catch(()=>{}).then(()=>clearCache(m.account));try{await clearing;postMessage({type:'cleared',id:m.id})}catch(e){postMessage({type:'error',id:m.id,text:'Cache not cleared: '+String(e.message||e)})}return}
    if(m.type!=='search')return;
    active?.abort();const controller=new AbortController();active=controller;
    try{await search(m,controller.signal)}catch(e){if(!controller.signal.aborted)postMessage({type:'error',id:m.id,text:String(e.message||e)})}
};
