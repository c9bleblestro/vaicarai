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

export const clean=(v,max=180)=>String(typeof v==='string'?v:'').trim().replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,max);
export function spotifyCover(id){return /^[0-9a-f]{40,64}$/i.test(id??'')?'https://i.scdn.co/image/'+id:null;}
export function parseListen(x,{now=Date.now(),source='app',playing=false}={}){
 const m=x?.track_metadata??{},a=m.additional_info??{},name=clean(m.track_name),artist=clean(m.artist_name),album=clean(m.release_name);
 const time=playing?Math.floor(now/1000):Number(x?.listened_at);
 if(!name||!artist||!Number.isInteger(time)||time<1104537600||time>Math.floor(now/1000)+60)return null;
 return {name,artist,album,time,image:releaseCover(a.release_mbid),source};
}
export function parseImport(x){
 if(x?.track_metadata)return parseListen(x,{source:'import'});
 const name=clean(x?.master_metadata_track_name??x?.trackName??x?.name??x?.track?.name??x?.track),artist=clean(x?.master_metadata_album_artist_name??x?.artistName??x?.artist?.name??x?.artist?.['#text']??x?.artist),album=clean(x?.master_metadata_album_album_name??x?.album?.['#text']??x?.album?.name??x?.album);
 if(!name||!artist||x?.skipped===true)return null;
 const ms=x?.ms_played??x?.msPlayed;
 if(ms!=null&&(!Number.isFinite(Number(ms))||Number(ms)<30000))return null;
 let ts=x?.ts??x?.endTime??x?.date?.uts??x?.listened_at??x?.timestamp;
 if(typeof ts==='string'&&/^\d{10}$/.test(ts))ts=Number(ts);
 const time=typeof ts==='number'?Math.floor(ts>1e12?ts/1000:ts):Math.floor(Date.parse(/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(ts??'')?ts.replace(' ','T')+':00Z':ts)/1000);
 return parseListen({listened_at:time,track_metadata:{track_name:name,artist_name:artist,release_name:album}},{source:'import'});
}
export function presenceTrack(p,now=Date.now()){
 const a=p?.activities?.find(v=>String(v.name).toLowerCase()==='spotify'&&Number(v.type)===2);if(!a)return null;
 const start=Number(a.timestamps?.start),end=Number(a.timestamps?.end);
 if(!a.details||!a.state||!Number.isFinite(start)||!Number.isFinite(end)||end<=start||end<now-5000||start>now+5000||end-start>24*3600000)return null;
 const name=clean(a.details),artist=clean(a.state),album=clean(a.assets?.largeText??a.assets?.large_text),image=spotifyCover(String(a.assets?.largeImage??a.assets?.large_image??'').replace(/^spotify:/,''));
 if(!name||!artist)return null;
 return {name,artist,album,image,time:Math.floor(start/1000),start,end,source:'discord',key:String(a.syncId??a.sync_id??'')+':'+start+':'+norm(name)+':'+norm(artist)};
}
export function qualifyingDuration(track){return Math.min(240000,(track.end-track.start)/2);}
export function periodDays(p){return {semana:7,mes:30,trimestre:90,semestre:180,ano:365}[p]??null;}

// Display-only fallback when Discord supplies metadata but no usable timestamps.
export function visibleSpotify(p,now=Date.now()){
 const track=presenceTrack(p,now);if(track)return {...track,playing:true};
 const a=p?.activities?.find(v=>String(v.name).toLowerCase()==='spotify'&&Number(v.type)===2);
 if(!a)return null;const name=clean(a.details),artist=clean(a.state);if(!name||!artist)return null;
 if(a.timestamps?.end&&Number(a.timestamps.end)<now-5000)return null;
 return {name,artist,album:clean(a.assets?.largeText??a.assets?.large_text),image:spotifyCover(String(a.assets?.largeImage??a.assets?.large_image??'').replace(/^spotify:/,'')),playing:true,source:'discord'};
}

export function rawPresence(data,guild){
 if(!data?.user?.id||!guild)return null;
 return {guild,userId:data.user.id,user:{bot:data.user.bot===true},status:data.status??'unknown',activities:Array.isArray(data.activities)?data.activities:[]};
}
export function rpcDiagnostic(p,now=Date.now()){
 const activity=visibleSpotify(p,now);
 return {status:p?.status??'unknown',received:!!p,activity:!!activity,metadata:activity?{name:activity.name,artist:activity.artist}:null,timestamps:!!presenceTrack(p,now),types:(p?.activities??[]).map(a=>Number(a.type)).filter(Number.isFinite)};
}
