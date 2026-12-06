import { normalize } from './search-core.js';

// Compare the entire original message, not just its matching excerpt.
// The owner, message index and role keep unrelated repetitions separate.
export function groupKey(owner,row) {
    return JSON.stringify([owner.group,owner.ownerId,row.id,row.role,String(row.text??'').replace(/\r\n/g,'\n')]);
}
export function phraseRank(text,query) {
    const q=String(query??'').trim().replace(/^["«]|["»]$/g,'');
    return q && normalize(text).includes(normalize(q)) ? 1 : 0;
}
export function record(groups,owner,row,preview,rank,limit=600) {
    const key=groupKey(owner,row);
    let g=groups.get(key);
    const location={owner,id:row.id,role:row.role,name:row.name,date:row.date};
    if(g){
        if(!g.locations.some(x=>x.owner.file===owner.file))g.locations.push(location);
        return g;
    }
    if(groups.size>=limit){
        // Keep exact phrases visible even if the broad-match limit was reached.
        if(!rank)return null;
        const weak=[...groups].findLast(([,v])=>!v.rank);
        if(!weak)return null;
        groups.delete(weak[0]);
    }
    g={...location,snippets:preview,rank,locations:[location]};
    groups.set(key,g);return g;
}
export function ordered(groups){return [...groups.values()].sort((a,b)=>b.rank-a.rank)}
