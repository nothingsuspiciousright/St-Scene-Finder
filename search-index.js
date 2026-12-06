export function hashes(word){let a=2166136261,b=0x9e3779b9;for(let i=0;i<word.length;i++){const c=word.charCodeAt(i);a=Math.imul(a^c,16777619);b=Math.imul(b^c,2246822519)}return [a>>>0,(b|1)>>>0]}

export function put(bits,word){const [a,b]=hashes(word);for(let i=0;i<4;i++){const n=((a+Math.imul(i,b))>>>0)%(bits.length*8);bits[n>>>3]|=1<<(n&7)}}

export function has(bits,word){const [a,b]=hashes(word);for(let i=0;i<4;i++){const n=((a+Math.imul(i,b))>>>0)%(bits.length*8);if(!(bits[n>>>3]&(1<<(n&7))))return false}return true}

export function addWords(bits,text,normalize,stem){for(const m of normalize(text).matchAll(/[\p{L}\p{N}_]+/gu)){const w=m[0];put(bits,'w:'+w);const st=stem(w);if(/^[а-я]+$/u.test(w)&&st.length>=3)put(bits,'s:'+st)}}

export function possible(bits,query,morph,stem){if(!bits||!bits.length)return true;return query.every(t=>{if(t.phrase||!/^[\p{L}\p{N}_]+$/u.test(t.text))return true;if(has(bits,'w:'+t.text))return true;const st=stem(t.text);return !!(morph&&/^[а-я]+$/u.test(t.text)&&st.length>=3&&has(bits,'s:'+st))})}

export function valid(summary,dirty){return !!summary&&summary.version===2&&summary.time>=Number(dirty||0)}
