import {createHash} from 'node:crypto';
export const periods={semana:'7day',mes:'1month',trimestre:'3month',semestre:'6month',ano:'12month',total:'overall'};
export const norm=s=>String(s??'').normalize('NFKC').trim().toLowerCase();
export const list=x=>Array.isArray(x)?x:x?[x]:[];
export const count=x=>Math.max(0,Number(x)||0);
export const artist=x=>typeof x==='string'?x:x?.name??x?.['#text']??'';
export const image=x=>list(x?.image).slice().reverse().find(v=>/^https:\/\/(?:lastfm\.freetls\.fastly\.net|lastfm-img2\.akamaized\.net|userserve-ak\.last\.fm)\//i.test(v?.['#text']??'')&&!v['#text'].includes('2a96cbd8b46e442fc41c2b86b821562f'))?.['#text']??null;
export const rows=(xs,k)=>list(xs).filter(x=>x?.name).map(x=>({name:String(x.name).slice(0,180),artist:k==='artist'?'':artist(x.artist),plays:count(x.playcount),image:image(x)}));
export function similarity(a,b){const aa=new Map(a.map(x=>[norm(x.name),x])),bb=new Map(b.map(x=>[norm(x.name),x]));let dot=0,na=0,nb=0;const shared=[];for(const [k,x] of aa){na+=x.plays;if(bb.has(k)){dot+=Math.sqrt(x.plays*bb.get(k).plays);shared.push({name:x.name,plays:Math.min(x.plays,bb.get(k).plays)});}}for(const x of bb.values())nb+=x.plays;return {score:na&&nb?Math.min(100,Math.round(100*dot/Math.sqrt(na*nb))):0,shared:shared.sort((x,y)=>y.plays-x.plays)};}
export function rankArtist(members,name){return members.flatMap(u=>{const a=u.artists.find(x=>norm(x.name)===norm(name));return a?[{userId:u.userId,name:u.name,artist:a.name,plays:a.plays}]:[];}).sort((a,b)=>b.plays-a.plays||a.userId.localeCompare(b.userId));}
export function crowns(members){const map=new Map();for(const u of members)for(const a of u.artists){const k=norm(a.name),v=map.get(k);if(!v||a.plays>v.plays)map.set(k,{artist:a.name,userId:u.userId,plays:a.plays,tied:false});else if(a.plays===v.plays&&v.userId!==u.userId)v.tied=true;}return map;}
const day=d=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(d);
export function streak(dates,now=new Date()){const set=new Set(dates.filter(x=>Number(x)>0).map(x=>day(new Date(Number(x)*1000))));let t=now.getTime(),n=0;if(!set.has(day(now)))t-=86400000;while(set.has(day(new Date(t)))){n++;t-=86400000;}return n;}
export const configured=()=>Boolean(process.env.LASTFM_API_KEY?.trim()&&process.env.LASTFM_API_SECRET?.trim());
const cache=new Map(),pending=new Map();let next=0;
export async function api(method,params={},signed=false,ttl=90000){
 const key=process.env.LASTFM_API_KEY?.trim();if(!key)throw Error('Substancy Sound aguarda a configuração do Last.fm.');
 const q={method,api_key:key,...params};if(signed){const secret=process.env.LASTFM_API_SECRET?.trim();if(!secret)throw Error('Autorização Last.fm não configurada.');q.api_sig=createHash('md5').update(Object.keys(q).sort().map(k=>k+q[k]).join('')+secret).digest('hex');ttl=0;}
 const id=JSON.stringify([method,params]),hit=cache.get(id);if(ttl&&hit?.until>Date.now())return hit.value;if(ttl&&pending.has(id))return pending.get(id);
 const u=new URL('https://ws.audioscrobbler.com/2.0/');for(const [k,v] of Object.entries({...q,format:'json'}))u.searchParams.set(k,String(v));
 const work=(async()=>{const now=Date.now(),at=Math.max(now,next);next=at+250;if(at>now)await new Promise(r=>setTimeout(r,at-now));let res,d;try{res=await fetch(u,{signal:AbortSignal.timeout(10000),redirect:'error'});d=await res.json();}catch{throw Error('Last.fm indisponível. Tente novamente.');}if(d.error===14)throw Error('Autorize no Last.fm antes de confirmar.');if(d.error===10||d.error===26)throw Error('Chave Last.fm inválida ou suspensa.');if(d.error===29||res.status===429)throw Error('Limite de consultas Last.fm atingido.');if(!res.ok||d.error)throw Error('O Last.fm não disponibilizou esses dados.');if(ttl){if(cache.size>=500)cache.delete(cache.keys().next().value);cache.set(id,{value:d,until:Date.now()+ttl});}return d;})();
 if(ttl)pending.set(id,work);try{return await work;}finally{if(ttl)pending.delete(id);}
}
export async function top(user,k,p='mes',limit=15){const [method,outer,inner]={artist:['user.gettopartists','topartists','artist'],album:['user.gettopalbums','topalbums','album'],track:['user.gettoptracks','toptracks','track']}[k];return rows((await api(method,{user,period:periods[p]??periods.mes,limit}))[outer]?.[inner],k);}
export async function recent(user,limit=1,page=1){const r=(await api('user.getrecenttracks',{user,limit,page},false,15000)).recenttracks;return {tracks:list(r?.track),pages:count(r?.['@attr']?.totalPages),total:count(r?.['@attr']?.total)};}
export async function listeningStreak(user){const dates=[];for(let page=1;page<=10;page++){const r=await recent(user,200,page);for(const t of r.tracks)if(t.date?.uts)dates.push(Number(t.date.uts));if(page>=r.pages||!r.tracks.length)break;}return streak(dates);}
