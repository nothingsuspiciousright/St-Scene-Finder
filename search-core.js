export function normalize(s){return String(s??"").normalize("NFKC").replace(/[\u2800\u00a0\u200b\u200c\u200d\ufeff]/g," ").replace(/[\u0301\u0341]/g,"").replace(/\s+/g," ").trim().toLowerCase().replace(/ё/g,"е")}

export function clean(s,section="all"){let t=String(s??"");if(section==="story"){let parts=[...t.matchAll(/<ru(?:\s[^>]*)?>([\s\S]*?)<\/ru>/gi)];t=parts.length?parts.map(x=>x[1]).join(" "):t.replace(/<en(?:\s[^>]*)?>[\s\S]*?<\/en>/gi,"")}else if(section==="recap"){t=[...t.matchAll(/<en(?:\s[^>]*)?>([\s\S]*?)<\/en>/gi)].map(x=>x[1]).join(" ")}return t.replace(/<[^>\n]+>/g," ").replace(/[\u2800\u00a0\u200b\u200c\u200d\ufeff]/g," ").replace(/\s+/g," ").trim()}

export function terms(q){return [...String(q??"").matchAll(/"([^"]+)"|«([^»]+)»|([^\s"]+)/gu)].map(m=>({text:normalize(m[1]??m[2]??m[3]),phrase:!!(m[1]??m[2])})).filter(x=>x.text)}

export function stem(w){if(!/^[а-я]{4,}$/u.test(w))return w;return w.replace(/(?:иями|ями|ами|ого|ему|ому|ыми|ими|иях|ах|ях|ов|ев|ей|ия|ую|юю|ая|яя|ое|ее|ые|ие|ам|ям|ом|ем|ою|ею|а|я|ы|и|е|у|ю|о)$/u,"")}

export function locations(s,term,morph){let a=[];let n=normalize(s);if(term.phrase){let i=n.indexOf(term.text);if(i>=0)a.push([i,i+term.text.length]);return a}for(const m of n.matchAll(/[\p{L}\p{N}_]+/gu)){let w=m[0];if(w===term.text||(morph&&stem(term.text).length>=3&&/^[а-я]+$/u.test(term.text)&&stem(w)===stem(term.text)))a.push([m.index,m.index+w.length])}if(!a.length&&!/^[\p{L}\p{N}_]+$/u.test(term.text)){let i=n.indexOf(term.text);if(i>=0)a.push([i,i+term.text.length])}return a}

export function match(s,query,morph=true){return query.length>0&&query.every(t=>locations(s,t,morph).length>0)}

export function snippets(s,query,morph=true){let n=normalize(s);let ranges=query.map(t=>locations(s,t,morph)[0]).filter(Boolean).sort((a,b)=>a[0]-b[0]);let blocks=[];for(let [a,b] of ranges){let start=Math.max(0,a-65),end=Math.min(n.length,b+85),last=blocks.at(-1);if(last&&start<=last[1]&&end-last[0]<=320)last[1]=Math.max(last[1],end);else blocks.push([start,end])}return blocks.slice(0,6).map(([a,b])=>(a?"…":"")+s.slice(a,b)+(b<n.length?"…":""))}

export function rows(data,group){if(!Array.isArray(data))throw Error("Invalid chat response");let messages=group?(data[0]&&Object.hasOwn(data[0],"chat_metadata")?data.slice(1):data):data.slice(1);return messages.map((m,id)=>({id,role:m?.is_user?"user":m?.is_system?"system":"assistant",name:String(m?.name??""),date:String(m?.send_date??""),text:String(m?.mes??"")}))}
