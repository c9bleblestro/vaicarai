export const periods={semana:'week',mes:'month',trimestre:'quarter',semestre:'half_yearly',ano:'year',total:'all_time'};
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
export const configured=()=>true;
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
export const releaseCover=x=>uuid(x)?'https://coverartarchive.org/release/'+x+'/front-250':null;
const cache=new Map(),inflight=new Map();let next=0;
export async function request(path,{query={},token,body,ttl=90000,fetcher=fetch}={}){
 const u=new URL('https://api.listenbrainz.org/1/'+path);for(const [k,v] of Object.entries(query))u.searchParams.set(k,String(v));
 if(token||fetcher!==fetch)ttl=0;
 const id=JSON.stringify([u.href,body]),hit=cache.get(id);if(ttl&&hit?.until>Date.now())return hit.data;if(ttl&&inflight.has(id))return inflight.get(id);
 const work=(async()=>{const now=Date.now(),at=Math.max(now,next);next=at+300;if(at>now)await new Promise(r=>setTimeout(r,at-now));
 let r;try{r=await fetcher(u,{method:body?'POST':'GET',headers:{'User-Agent':'SubstancySound/1.0 (https://github.com/c9bleblestro/vaicarai)',Accept:'application/json',...(body?{'Content-Type':'application/json'}:{}),...(token?{Authorization:'Token '+token}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(10000),redirect:'error'});}catch{throw Error('ListenBrainz indisponível. Tente novamente.');}
 if(r.status===204)return null;
 if(r.status===401||r.status===403)throw Error('Token inválido ou acesso não autorizado.');
 if(r.status===404)throw Error('Conta ou informação não encontrada no ListenBrainz.');
 if(r.status===429){next=Math.max(next,Date.now()+Math.min(60000,Math.max(1000,Number(r.headers.get('Retry-After')||r.headers.get('X-RateLimit-Reset-In')||5)*1000)));throw Error('Limite de consultas do ListenBrainz atingido. Tente novamente mais tarde.');}
 if(!r.ok)throw Error('ListenBrainz não disponibilizou esses dados.');
 let d;try{d=await r.json();}catch{throw Error('Resposta inválida do ListenBrainz.');}
 if(ttl){if(cache.size>=500)cache.delete(cache.keys().next().value);cache.set(id,{data:d,until:Date.now()+ttl});}return d;})();
 if(ttl)inflight.set(id,work);try{return await work;}finally{if(ttl)inflight.delete(id);}
}
export async function verifyToken(token,fetcher=fetch){
 if(!/^[a-zA-Z0-9_-]{16,128}$/.test(String(token??'').trim()))throw Error('Token inválido. Copie o token de usuário nas configurações do ListenBrainz.');
 const d=await request('validate-token',{token:token.trim(),ttl:0,fetcher});
 if(!d?.valid||typeof d.user_name!=='string'||!d.user_name.trim())throw Error('Token inválido. Confira nas configurações do ListenBrainz.');
 return d.user_name;
}
const userPath=user=>'user/'+encodeURIComponent(user);
export function mapStats(xs,k){return list(xs).map(x=>({name:String(k==='artist'?x.artist_name:k==='album'?x.release_group_name??x.release_name:x.track_name??x.recording_name??'').slice(0,180),artist:k==='artist'?'':String(x.artist_name??''),plays:count(x.listen_count),mbid:k==='artist'?(uuid(x.artist_mbid)?x.artist_mbid:null):x.recording_mbid??x.release_group_mbid??null,image:releaseCover(x.caa_release_mbid??x.release_mbid)})).filter(x=>x.name&&x.plays>0);}
export async function top(user,k,p='mes',limit=15){
 const [route,key]={artist:['artists','artists'],album:['release-groups','release_groups'],track:['recordings','recordings']}[k];
 const data=await request('stats/'+userPath(user)+'/'+route,{query:{range:periods[p]??periods.mes,count:Math.min(1000,limit)}});
 if(!data?.payload)throw Error('As estatísticas ainda não foram calculadas pelo ListenBrainz. Ouça algumas músicas e tente depois.');
 return mapStats(data.payload[key],k);
}
export function mapListen(x){const t=x?.track_metadata??{},m=t.mbid_mapping??{},a=t.additional_info??{};return {name:t.track_name,artist:t.artist_name,album:t.release_name,image:releaseCover(m.caa_release_mbid??m.release_mbid??a.release_mbid),recordingMbid:m.recording_mbid??a.recording_mbid,date:x.listened_at};}
export async function totalListens(user){return count((await request(userPath(user)+'/listen-count'))?.payload?.count);}
export async function recent(user,limit=1){
 const d=await request(userPath(user)+'/listens',{query:{count:limit},ttl:15000});return {tracks:list(d?.payload?.listens).map(mapListen)};
}
export async function nowPlaying(user){
 const d=await request(userPath(user)+'/playing-now',{ttl:10000});const t=d?.payload?.listens?.[0];if(t?.track_metadata?.track_name)return {...mapListen(t),playing:true};
 const r=await recent(user);return r.tracks[0]?{...r.tracks[0],playing:false}:null;
}
export async function personalPlays(user,track){
 const r=await top(user,'track','total',1000);const match=r.find(x=>track.recordingMbid&&x.mbid?x.mbid===track.recordingMbid:norm(x.name)===norm(track.name)&&norm(x.artist)===norm(track.artist));return match?.plays??null;
}
export async function popularity(rows){const ids=[...new Set(rows.map(x=>x.mbid).filter(uuid))];if(!ids.length)return [];
 const data=await request('popularity/artist',{body:{artist_mbids:ids},ttl:3600000});const map=new Map(list(data).filter(x=>x.total_user_count!=null).map(x=>[x.artist_mbid,count(x.total_user_count)]));return rows.filter(x=>map.has(x.mbid)).map(x=>({...x,listeners:map.get(x.mbid)})).sort((a,b)=>b.listeners-a.listeners);}
export async function listeningStreak(user){const dates=[];let cursor;for(let page=0;page<20;page++){const d=await request(userPath(user)+'/listens',{query:{count:100,...(cursor?{max_ts:cursor}:{})},ttl:60000});const xs=list(d?.payload?.listens);for(const x of xs)if(x.listened_at)dates.push(Number(x.listened_at));const last=xs.at(-1)?.listened_at;if(!last||xs.length<100||last===cursor)break;cursor=last;if(Date.now()/1000-cursor>86400*100)break;}return streak(dates);}
