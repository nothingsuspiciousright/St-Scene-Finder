import { getContext } from '../../../extensions.js';
import { showMoreMessages, isGenerating } from '../../../../script.js';
import { openGroupById } from '../../../group-chats.js';
import { getCurrentUserHandle } from '../../../user.js';
import { clean, terms, match, normalize } from './search-core.js';

const ctx=()=>getContext(), NS='solaSceneFinder';
let worker, input, popup, list, controls, output, status, scope, role, section, morph, persistent, next, settingsBox;
let seq=0,timer,loaded=0,stored=0,composing=false,opening=false,force=false,searchContext='',lastQuery='';
let expanded=new Set();
const cfg=()=>{const s=ctx().extensionSettings;return s[NS]??=({enabled:true,persist:false})};
const dirtyMemory=new Map();
function journalKey(){return 'sola-scene-finder-dirty:'+account()}
function readDirty(){
    let saved={};try{saved=JSON.parse(localStorage.getItem(journalKey())||'{}')||{}}catch{}
    return {...saved,...Object.fromEntries(dirtyMemory.get(account())||[])};
}
function markDirty(){
    const c=current();if(!c)return;
    const a=account(),k=JSON.stringify(a)+'|'+JSON.stringify([c.group,c.ownerId,c.file]),time=Date.now()+2000;
    if(!dirtyMemory.has(a))dirtyMemory.set(a,new Map());
    dirtyMemory.get(a).set(k,time);
    if(cfg().persist){try{const saved=readDirty();localStorage.setItem(journalKey(),JSON.stringify(saved))}catch{}}
}
function ensureWorker(){
    if(worker)return true;
    try{worker=new Worker(new URL('./search-worker.js',import.meta.url),{type:'module'});worker.onmessage=onMessage;worker.onerror=e=>{status.textContent='Search worker failed: '+e.message;worker.terminate();worker=null};return true}
    catch(e){status.textContent='Search worker unavailable: '+e.message;return false}
}
const make=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e};
function button(label,fn,parent){const b=make('button','menu_button sf-button',label);b.type='button';b.addEventListener('click',fn);parent.append(b);return b}
function select(values,parent,label){const s=make('select','text_pole sf-select');s.setAttribute('aria-label',label);for(const [value,name] of values)s.append(new Option(name,value));s.addEventListener('change',()=>queue());parent.append(s);return s}
function current(){
    const c=ctx(),file=c.getCurrentChatId();if(file==null||file==='')return null;
    if(c.groupId){const g=c.groups.find(x=>String(x.id)===String(c.groupId));return g?{group:true,ownerId:String(g.id),name:g.name,file:String(file)}:null}
    const ch=c.characters[c.characterId];return ch?{group:false,ownerId:ch.avatar,avatar:ch.avatar,name:ch.name,file:String(file)}:null;
}
function owners(){
    const c=ctx(),cur=current();
    if(scope.value==='chat')return [];
    if(scope.value==='character'){
        if(!cur)return [];
        if(cur.group){const g=c.groups.find(x=>String(x.id)===cur.ownerId);return g?[{...cur,chats:g.chats||[]}]:[]}
        return [cur];
    }
    return [...c.characters.filter(x=>x?.avatar).map(x=>({group:false,ownerId:x.avatar,avatar:x.avatar,name:x.name})),...c.groups.map(g=>({group:true,ownerId:String(g.id),name:g.name,chats:g.chats||[]}))];
}
function account(){return getCurrentUserHandle()}
function stop(){clearTimeout(timer);seq++;worker?.postMessage({type:'cancel'});next.hidden=true}
function reset(){
    stop();popup.classList.remove('sf-active');output.replaceChildren();status.textContent='';loaded=stored=0;lastQuery='';
}
function queue(immediate=false){
    if(!cfg().enabled||!input.value.trim()){reset();return}
    stop();popup.classList.add('sf-active');output.replaceChildren();expanded.clear();loaded=stored=0;
    status.textContent='Searching…';const id=seq;
    timer=setTimeout(()=>run(id),immediate?0:380);
}
function run(id){
    if(id!==seq||!cfg().enabled)return;
    if(!ensureWorker())return;
    const c=ctx(),cur=current();searchContext=JSON.stringify(cur);lastQuery=input.value;
    const live=c.chat.map((m,id)=>({id,role:m.is_user?'user':m.is_system?'system':'assistant',name:String(m.name??''),date:String(m.send_date??''),text:String(m.mes??'')}));
    worker.postMessage({type:'search',id,query:lastQuery,scope:scope.value,owners:owners(),current:cur,live,headers:c.getRequestHeaders(),role:role.value,section:section.value,morph:morph.checked,persist:cfg().persist,account:account(),dirty:readDirty(),force});force=false;
}
function onMessage({data:m}){
    if(m.id!==seq)return;
    if(m.type==='progress'){status.textContent=m.text;return}
    if(m.type==='preview'){renderFirst(m.items||[]);return}
    if(m.type==='error'){status.textContent=m.text;return}
    if(m.type==='cleared'){status.textContent='Local index cleared.';return}
    if(m.type==='done'){
        stored=m.stored??loaded;renderFirst(m.items||[]);
        status.textContent=stored+(m.truncated?'+':'')+' scenes · '+m.total+' matches · '+m.scanned+' chats · '+(m.reused||0)+' cached · '+(m.indexed||0)+' indexed'+(m.failed?' · '+m.failed+' read errors':'')+(m.truncated?' · result limit reached':'')+(m.storageError?' · Storage warning: '+m.storageError:'');
        next.hidden=loaded>=stored;next.disabled=false;
    }
    if(m.type==='page'){append(m.items||[]);next.hidden=loaded>=stored;next.disabled=false}
}
function highlighted(parent,text){
    // Safe text-only output. Highlight literal query fragments without HTML injection.
    const q=terms(lastQuery).map(t=>t.text).filter(Boolean),n=normalize(text);
    if(n.length!==text.length){parent.append(document.createTextNode(text));return}
    const hits=[];for(const term of q){let from=0;while(from<n.length){const i=n.indexOf(term,from);if(i<0)break;hits.push([i,i+term.length]);from=i+term.length}}
    hits.sort((a,b)=>a[0]-b[0]);let pos=0;
    for(const [a,b] of hits){if(a<pos)continue;parent.append(document.createTextNode(text.slice(pos,a)),make('mark','sf-hit',text.slice(a,b)));pos=b}
    parent.append(document.createTextNode(text.slice(pos)));
}
function renderFirst(items){
    const scroll=output.scrollTop;
    output.replaceChildren();loaded=0;append(items);
    output.scrollTop=scroll;
}
function append(items){
    const frag=document.createDocumentFragment();
    for(const r of items){
        const card=make('div','sf-scene');
        const b=make('button','sf-result');b.type='button';
        const top=make('div','sf-result-top'),name=make('span','sf-result-title',r.owner.name+' · '+r.owner.file),num=make('span','sf-result-num','#'+r.id);
        top.append(name,num);b.append(top);
        for(const snippet of r.snippets){const p=make('div','sf-snippet');highlighted(p,snippet);b.append(p)}
        b.append(make('div','sf-result-meta',(r.rank?'Exact phrase · ':'')+(r.name||r.role)+' · Open scene ↗'));
        b.addEventListener('click',()=>jump(r,b));card.append(b);
        const locations=r.locations||[r];
        if(locations.length>1){
            const id=JSON.stringify([r.owner.group,r.owner.ownerId,r.owner.file,r.id]);
            const details=make('details','sf-copies');details.open=expanded.has(id);
            details.addEventListener('toggle',()=>{if(details.open)expanded.add(id);else expanded.delete(id)});
            details.append(make('summary','sf-copy-summary',locations.length+' copies · Choose chat'));
            for(const loc of locations){
                const link=make('button','sf-copy-link',loc.owner.file+' · #'+loc.id+' ↗');link.type='button';
                link.addEventListener('click',()=>jump(loc,link));details.append(link);
            }
            card.append(details);
        }
        frag.append(card);loaded++;
    }
    output.append(frag);
}
const yieldUI=()=>new Promise(r=>setTimeout(r,16));
function same(a,b){return !!a&&!!b&&a.group===b.group&&a.ownerId===b.ownerId&&a.file===b.file}
async function jump(r,b){
    if(opening||isGenerating())return globalThis.toastr?.warning('Wait for generation to finish.','Scene Finder');
    opening=true;b.disabled=true;
    try{
        const c=ctx(),target=r.owner;let cur=current();
        if(!same(cur,target)){
            if(target.group){
                const g=c.groups.find(x=>String(x.id)===target.ownerId);if(!g)throw Error('Group not found');
                if(String(c.groupId)!==target.ownerId)await openGroupById(g.id);
                if(String(ctx().groupId)!==target.ownerId)throw Error('Group switch failed');
                if(String(ctx().getCurrentChatId())!==target.file)await ctx().openGroupChat(g.id,target.file);
            }else{
                const id=c.characters.findIndex(ch=>ch.avatar===target.avatar);if(id<0)throw Error('Character not found');
                if(ctx().groupId||ctx().characters[ctx().characterId]?.avatar!==target.avatar)await ctx().selectCharacterById(id,{switchMenu:false});
                if(ctx().groupId||ctx().characters[ctx().characterId]?.avatar!==target.avatar)throw Error('Character switch failed');
                if(String(ctx().getCurrentChatId())!==target.file)await ctx().openCharacterChat(target.file);
            }
        }
        if(!same(current(),target))throw Error('Chat switch failed');
        const msg=ctx().chat[r.id];
        if(!msg||!match(clean(msg.mes,section.value),terms(lastQuery),morph.checked)){
            force=true;throw Error('Message changed since indexing. Refresh search.');
        }
        stop();
        document.querySelector('#select_chat_cross')?.click();
        const selector='#chat .mes[mesid="'+r.id+'"]';
        let node=document.querySelector(selector);
        while(!node){
            if(!same(current(),target)||isGenerating())throw Error('Navigation interrupted');
            const first=Number(document.querySelector('#chat .mes')?.getAttribute('mesid'));
            if(!Number.isFinite(first)||first<=r.id)throw Error('Message could not be rendered');
            await showMoreMessages(Math.min(25,first-r.id));await yieldUI();
            const after=Number(document.querySelector('#chat .mes')?.getAttribute('mesid'));
            if(!(after<first))throw Error('Unable to load older messages');
            node=document.querySelector(selector);
        }
        const chat=document.querySelector('#chat');
        if(chat){chat.scrollTop+=node.getBoundingClientRect().top-chat.getBoundingClientRect().top}
        node.classList.add('sf-target');setTimeout(()=>node.classList.remove('sf-target'),2400);
    }catch(e){globalThis.toastr?.warning(String(e.message||e),'Scene Finder')}
    finally{opening=false;b.disabled=false}
}
function mount(){
    input=document.querySelector('#select_chat_search');popup=document.querySelector('#select_chat_popup');list=document.querySelector('#select_chat_div');
    if(!input||!popup||!list||controls)return;
    controls=make('div','sf-controls');const head=make('div','sf-heading','✧ SCENE FINDER');controls.append(head);
    const bar=make('div','sf-bar');controls.append(bar);
    scope=select([['chat','This chat'],['character','Character'],['all','All chats']],bar,'Search scope');scope.value='character';
    role=select([['all','All messages'],['user','User'],['assistant','Model'],['system','System']],bar,'Message role');
    section=select([['all','Whole message'],['story','Story'],['recap','Recap']],bar,'Message section');
    const small=make('div','sf-bar');controls.append(small);
    const label=make('label','sf-label');morph=make('input');morph.type='checkbox';morph.checked=true;morph.addEventListener('change',()=>queue());label.append(morph,document.createTextNode(' Word forms'));small.append(label);
    button('Refresh',()=>{force=true;queue(true)},small);
    button('Settings',()=>{settingsBox.hidden=!settingsBox.hidden},small);
    settingsBox=make('div','sf-bar');settingsBox.hidden=true;controls.append(settingsBox);
    const cacheLabel=make('label','sf-label');persistent=make('input');persistent.type='checkbox';persistent.checked=cfg().persist;persistent.addEventListener('change',()=>{cfg().persist=persistent.checked;ctx().saveSettingsDebounced();if(persistent.checked){force=true;try{localStorage.setItem(journalKey(),JSON.stringify(readDirty()))}catch{}}else{stop();if(ensureWorker())worker.postMessage({type:'clear',id:seq,account:account()})}queue()});cacheLabel.append(persistent,document.createTextNode(' Store index on device'));settingsBox.append(cacheLabel);
    button('Clear cache',()=>{stop();output.replaceChildren();loaded=stored=0;if(!ensureWorker())return;worker.postMessage({type:'clear',id:seq,account:account()});status.textContent='Clearing local index…'},settingsBox);
    button('Native search',()=>{cfg().enabled=false;ctx().saveSettingsDebounced();reset();controls.hidden=true;enableButton.hidden=false;input.dispatchEvent(new Event('input',{bubbles:true}))},settingsBox);
    const enableButton=button('✧ Enable Scene Finder',()=>{cfg().enabled=true;ctx().saveSettingsDebounced();controls.hidden=false;enableButton.hidden=true;queue()},popup);
    enableButton.hidden=cfg().enabled;
    controls.hidden=!cfg().enabled;
    status=make('div','sf-status');status.setAttribute('aria-live','polite');controls.append(status);
    output=make('div','sf-output');output.setAttribute('role','list');
    next=button('More results',()=>{next.disabled=true;worker?.postMessage({type:'page',id:seq,offset:loaded})},controls);next.hidden=true;
    list.before(controls);list.after(output);output.after(next);
    // Capture at document level before jQuery's target listener.
    document.addEventListener('input',e=>{
        if(e.target!==input||!cfg().enabled)return;
        if(input.value.trim()){e.stopImmediatePropagation();if(!composing&&!e.isComposing)queue()}
        else reset();
    },true);
    input.addEventListener('compositionstart',()=>{composing=true});
    input.addEventListener('compositionend',()=>{composing=false;if(cfg().enabled)queue()});
    document.querySelector('#select_chat_cross')?.addEventListener('click',()=>{if(!opening)reset()});
    document.addEventListener('click',e=>{if(e.target.closest?.('#option_select_chat')&&cfg().enabled)reset()},true);
    // Native opening clears the field without firing input; only observe popup visibility.
    const shadow=document.querySelector('#shadow_select_chat_popup');
    if(shadow)new MutationObserver(()=>{if(getComputedStyle(shadow).display==='none'&&!opening)reset();else if(!input.value.trim()&&!opening)reset()}).observe(shadow,{attributes:true,attributeFilter:['style','class']});
    const c=ctx();c.eventSource.on(c.eventTypes.CHAT_CHANGED,()=>{if(!opening&&popup.classList.contains('sf-active'))queue()});
    for(const event of ['MESSAGE_SENT','MESSAGE_RECEIVED','MESSAGE_EDITED','MESSAGE_DELETED','MESSAGE_SWIPED','MESSAGE_UPDATED','MESSAGE_SWIPE_DELETED','GENERATION_ENDED']){
        if(c.eventTypes[event])c.eventSource.on(c.eventTypes[event],markDirty);
    }
    for(const event of ['CHAT_CREATED','CHAT_DELETED','CHAT_RENAMED','GROUP_CHAT_CREATED','GROUP_CHAT_DELETED','CHARACTER_DELETED','CHARACTER_RENAMED','GROUP_UPDATED']){
        if(c.eventTypes[event])c.eventSource.on(c.eventTypes[event],()=>worker?.postMessage({type:'invalidateCatalog',account:account()}));
    }
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
