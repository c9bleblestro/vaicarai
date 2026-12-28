import { resolveRequestLink, validFmRequest } from './fmLinks.js';
import { lookupCatalog, spotifyEmbed, rememberSpotify, spotifyReferences } from './fmCatalog.js';
import { trackPlatform, discoverCollection, validTrackUrl, readTrackMetadata, fmSourceError, discoverFmTracks } from './fmAudio.js';
import { searchSoundCloudCandidates } from './musicManager.js';

const clean=v=>String(v??'').trim();
const normalize=v=>clean(v).normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const tokens=v=>normalize(v).split(/\s+/).filter(Boolean);
const meaningful=v=>tokens(v).filter(t=>!['official','audio','video','lyrics','lyric','hd','hq','topic','music','visualizer','oficial','clipe','feat','ft','letra'].includes(t));
const contains=(value,part)=>(' '+normalize(value)+' ').includes(' '+normalize(part)+' ');
const versions=/\b(remix|mix|extended|edit|bootleg|flip|remake|cover|karaoke|sped up|speed up|slowed|nightcore|instrumental|live|acoustic|ao vivo|acustico|mashup|reverb|8d|bass boosted|versao)\b/;
const versionMatches=(target,candidate)=>{
  const tags=normalize(candidate).match(new RegExp(versions,'g'))??[];
  return tags.every(tag=>contains(target,tag));
};
export function safeArtworkUrl(value){
  try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&u.href.length<=2048?u.href:null;}catch{return null;}
}
function coverSize(value){
  const url=safeArtworkUrl(value);if(!url)return null;
  const u=new URL(url);
  if(u.hostname.endsWith('.mzstatic.com'))u.pathname=u.pathname.replace(/\d+x\d+bb(?=\.)/,'600x600bb');
  if(u.hostname.endsWith('.sndcdn.com'))u.pathname=u.pathname.replace(/-(?:large|t\d+x\d+)(?=\.)/,'-t500x500');
  return u.href;
}
async function json(url){
  const r=await fetch(url,{signal:AbortSignal.timeout(4000),redirect:'error'});
  if(!r.ok)throw new Error('Metadados indisponíveis.');
  return r.json();
}
async function catalogSearch(query){
  const url=new URL('https://itunes.apple.com/search');
  url.search=new URLSearchParams({term:query,entity:'song',country:'BR',limit:'20'});
  return (await json(url)).results??[];
}
export function matchCatalog(results,track){
  const title=normalize(track.title),artist=normalize(track.uploader);
  if(!title||!artist)return null;
  return results.find(r=>{
    const t=normalize(r.trackName),a=normalize(r.artistName);
    if(!t||!a||!versionMatches(title,r.trackName)||!versionMatches(t,track.title))return false;
    // A capa só entra se faixa E artista forem compatíveis com a fonte tocada.
    const titleOk=title===t||(contains(title,t)&&meaningful(track.title).every(w=>tokens(t+' '+a).includes(w)||['feat','ft','ft.','ft','official','audio','video'].includes(w)));
    const artistOk=artist===a||contains(artist,a)||(contains(title,a)&&contains(title,t));
    return titleOk&&artistOk;
  })??null;
}
function editDistance(a,b){
  if(Math.abs(a.length-b.length)>2)return 3;
  let row=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++){
    const next=[i];
    for(let j=1;j<=b.length;j++)next[j]=Math.min(row[j]+1,next[j-1]+1,row[j-1]+Number(a[i-1]!==b[j-1]));
    row=next;
  }return row[b.length];
}
function similarity(a,b){
  if(a===b)return 1;
  if(a.length>48||b.length>48)return 0;
  if(a.length>=3&&b.startsWith(a))return .78;
  if(a.length>=4&&b.length>=4&&editDistance(a,b)<=(a.length>=7?2:1))return .72;
  return 0;
}
export function candidateScore(query,track){
  const target=[...new Set(meaningful(query))],title=meaningful(track.title),artist=meaningful(track.uploader),candidate=[...new Set([...title,...artist])];
  if(!target.length||!candidate.length||!versionMatches(query,track.title))return -1;
  const matches=target.map(t=>Math.max(0,...candidate.map(c=>similarity(t,c))));
  const coverage=matches.reduce((a,b)=>a+b,0)/target.length;
  if(coverage<.64||!target.some(t=>title.some(c=>similarity(t,c)>0)))return -1;
  const exact=matches.every(m=>m===1);
  const titleMatches=target.filter(t=>title.includes(t)).length;
  return Math.round(coverage*100)+(exact?35:0)+(normalize(query)===normalize(track.title)?25:0)+(titleMatches?8:0)-Math.min(15,Math.max(0,candidate.length-target.length));
}
function strictMatch(query,track){
  const target=meaningful(query),all=meaningful(track.title+' '+track.uploader);
  return target.length>0&&versionMatches(query,track.title)&&versionMatches(track.title,query)&&target.every(t=>all.includes(t));
}
export function rankCandidates(query,tracks,reference=null){
  const unique=new Map();
  for(const t of tracks??[]){
    if(!validTrackUrl(t?.url)||!t.title)continue;
    const base=candidateScore(query,t);
    if(base<0)continue;
    const direct=reference?.youtube===t.url;
    const matched=reference&&normalize(reference.title)===normalize(t.title)&&contains(t.uploader,reference.artist);
    const duration=t.durationSeconds||(/^\d+:\d{2}$/.test(t.duration??'')?t.duration.split(':').reduce((n,v)=>60*n+Number(v),0):0);
    const delta=reference?.seconds&&duration?Math.abs(duration-reference.seconds):null;
    const score=base+(direct?40:matched?20:0)+(delta===null?0:delta<=3?22:-Math.min(30,delta));
    if(!unique.has(t.url)||score>unique.get(t.url).score)unique.set(t.url,{track:t,score});
  }
  return [...unique.values()].sort((a,b)=>b.score-a.score).map(x=>x.track);
}
async function spotifyInfo(url){
  const data=await json('https://open.spotify.com/oembed?url='+encodeURIComponent(url));
  const title=clean(data.title);
  if(!title)throw new Error('Não consegui identificar a faixa do Spotify. Tente nome e artista.');
  const artist=clean(data.author_name);
  return {title,artist:normalize(artist)==='spotify'?'':artist,artwork:safeArtworkUrl(data.thumbnail_url)};
}
async function youtubeInfo(url){
  const d=await json('https://www.youtube.com/oembed?format=json&url='+encodeURIComponent(url));
  const title=clean(d.title),artist=clean(d.author_name).replace(/\s+-\s+Topic$/i,'');
  if(!title)throw new Error('Não consegui identificar o vídeo.');
  return {title,artist};
}
function deadline(p,ms){let timer;return Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Tempo de busca excedido')),ms);})]).finally(()=>clearTimeout(timer));}
function suggestionError(tracks){
  const e=new Error('Escolha a música correta no menu.');
  e.code='FM_CHOOSE_TRACK';e.suggestions=tracks.slice(0,5);return e;
}
function chooseVersion(query,tracks,{strict,confirm,reference}){
  const ranked=rankCandidates(query,tracks,reference);
  if(!ranked.length)return null;
  const top=ranked[0];
  const ambiguous=ranked.filter(t=>normalize(t.title)===normalize(top.title)&&normalize(t.uploader)!==normalize(top.uploader));
  if(confirm||(!strict&&ambiguous.length))throw suggestionError(ranked);
  return top;
}
// Start a second source only if needed. A hanging preferred source must
// never delay a verified match. Both promises always have rejection handlers.
async function prefer(first,second,headStart=500){
  const outcome=fn=>Promise.resolve().then(fn).then(value=>({value}),error=>({error}));
  const a=outcome(first);
  let timer;
  const settled=await Promise.race([a,new Promise(done=>{timer=setTimeout(done,headStart);})]);
  clearTimeout(timer);
  if(settled?.value)return settled.value;
  if(settled?.error?.code==='EXTRACTOR_MISSING'||settled?.error?.suggestions)throw settled.error;
  const b=outcome(second);
  const fastest=settled??await Promise.race([a,b]);
  if(fastest.value)return fastest.value;
  if(fastest.error?.code==='EXTRACTOR_MISSING')throw fastest.error;
  const [primary,backup]=await Promise.all([a,b]);
  if(primary.error?.suggestions)throw primary.error;
  if(primary.value||backup.value)return primary.value||backup.value;
  if(backup.error?.suggestions)throw backup.error;
  if(primary.error||backup.error)throw primary.error??backup.error;
  return null;
}
async function searchPlayable(query,{search,inspect,discover,onlySoundCloud=false,onlyYoutube=false,
  strict=false,confirm=false,reference=null,youtubeResults=null,signal}){
  const nearby=[],checks=new Map();
  let failure;
  const attempt=async fn=>{
    try{return await fn()??[];}catch(e){failure=e;return [];}
  };
  const inspectGroup=async(platform,tracks)=>{
    if(signal?.aborted)return null;
    const candidates=tracks.filter(t=>trackPlatform(t?.url)===platform&&
      !(platform==='soundcloud'&&['0:30','00:30'].includes(t.duration)&&(!reference?.seconds||reference.seconds>60)));
    // Flat SoundCloud results can omit the artist. Verify the full metadata
    // before matching instead of dropping those entries during ranking.
    const ordered=rankCandidates(query,candidates,reference);
    for(const t of candidates){
      if(!t.uploader&&validTrackUrl(t.url)&&t.title&&meaningful(t.title).some(w=>meaningful(query).includes(w))&&versionMatches(query,t.title)&&!ordered.some(x=>x.url===t.url))ordered.push(t);
    }
    const shortlist=ordered.slice(0,platform==='soundcloud'?5:3);
    const check=async t=>{
      if(!t||signal?.aborted)return null;
      if(!checks.has(t.url))checks.set(t.url,Promise.resolve().then(()=>inspect(t.url)));
      let result;
      try{result=await checks.get(t.url);}
      catch(e){
        failure=e;
        if(e?.code==='EXTRACTOR_MISSING')throw e;
        return null;
      }
      if(!validTrackUrl(result?.url)||trackPlatform(result.url)!==platform||candidateScore(query,result)<0)return null;
      if(reference?.seconds&&result.durationSeconds&&Math.abs(reference.seconds-result.durationSeconds)>Math.max(12,reference.seconds*.08))return null;
      if(strictMatch(query,result)){
        // Extra title words can indicate a completely different recording.
        // Keep those in the picker when neither the title nor artist is exact.
        const q=meaningful(query);
        const extra=meaningful(result.title).filter(word=>!q.includes(word));
        if(extra.length<2||contains(query,result.title)||contains(query,result.uploader))return result;
      }
      if(versionMatches(result.title,query))nearby.push(result);
      return null;
    };
    if(!shortlist.length)return null;
    const ambiguous=confirm||(!strict&&shortlist.some(t=>normalize(t.title)===normalize(shortlist[0].title)&&normalize(t.uploader)!==normalize(shortlist[0].uploader)));
    if(ambiguous){
      const matches=(await Promise.all(shortlist.slice(0,3).map(check))).filter(Boolean);
      return chooseVersion(query,matches,{strict,confirm,reference});
    }
    const top=shortlist.length===1?await check(shortlist[0]):await prefer(()=>check(shortlist[0]),()=>check(shortlist[1]),2200);
    if(top)return top;
    if(platform==='youtube'&&failure?.code==='SOURCE_RESTRICTED')return null;
    for(const item of shortlist.slice(2)){
      const candidate=await check(item);
      if(candidate)return candidate;
    }
    return null;
  };
  const youtube=async()=>{
    if(!discover||signal?.aborted)return null;
    const yt=youtubeResults?await youtubeResults:await attempt(()=>discover(query,'youtube',15));
    const preferred=reference?.youtube?[{url:reference.youtube,title:reference.title,uploader:reference.artist},...yt]:yt;
    return inspectGroup('youtube',preferred);
  };
  // The public search index often returns different uploads for "title artist"
  // and "artist - title". Keep the second spelling for independent discovery.
  const scQuery=reference?.artist&&reference?.title?reference.artist+' - '+reference.title:query;
  const soundcloud=()=>prefer(
    async()=>inspectGroup('soundcloud',await attempt(()=>deadline(search(scQuery,15),12500))),
    async()=>discover&&!signal?.aborted?inspectGroup('soundcloud',await attempt(()=>discover(query,'soundcloud',15))):null,450
  );
  const best=onlySoundCloud?await soundcloud():onlyYoutube?await youtube():await prefer(youtube,soundcloud,650);
  if(best)return best;
  if(nearby.length)throw suggestionError(rankCandidates(query,nearby));
  if(failure?.code==='EXTRACTOR_MISSING'||failure?.code==='SOURCE_TIMEOUT')throw failure;
  throw new Error('Não encontrei uma faixa pública reproduzível que corresponda ao pedido. Tente outro nome ou artista.');
}
function youtubeSearchQuery(meta){
  const title=clean(meta.title).replace(/\s*[\[(](?:4k|hd|uhd|remaster(?:ed)?)(?:\s+remaster(?:ed)?)?[\])]/ig,'').replace(/\s*[\[(](?:official (?:music )?video|official audio|lyric(?:s| video)?|clipe oficial|audio oficial|visualizer)[\])]\s*/gi,' ').trim();
  const artist=clean(meta.artist).replace(/VEVO$/i,'').replace(/\s+-\s+Topic$/i,'').trim();
  if(/\s[-–—|]\s/.test(title))return title;
  return artist&&contains(title,artist)?title:(title+' '+artist).trim();
}
function matchReference(query,refs){
  const matching=refs.filter(r=>r?.title&&r.artist&&trackPlatform(r.spotify)==='spotify'&&
    strictMatch(query,{title:r.title,uploader:r.artist})&&strictMatch(r.title+' '+r.artist,{title:query,uploader:''}));
  return matching.length===1?matching[0]:null;
}
async function collectionChoices(link,deps){
  const tracks=await (link.platform==='spotify'?(deps.embed??spotifyEmbed):(deps.collection??discoverCollection))(link.url)
    .catch(()=>{throw new Error('Não consegui ler a lista pública. Tente o link de uma música.');});
  const list=tracks.filter(t=>t.title&&trackPlatform(t.url)===link.platform&&!(t.durationSeconds>900)).slice(0,25);
  if(!list.length)throw new Error('A lista não tem faixas públicas compatíveis. Envie uma música de até 15 minutos.');
  const e=suggestionError(list);
  e.collection=true;
  e.suggestions=list.map(t=>({...t,duration:t.durationSeconds?Math.floor(t.durationSeconds/60)+':'+String(t.durationSeconds%60).padStart(2,'0'):''}));
  throw e;
}
async function directTrack(query,platform,options,deps){
  let directError;
  const direct=async()=>{
    try{
      const result=await options.inspect(query);
      if(trackPlatform(result?.url)!==platform)throw fmSourceError('SOURCE_UNAVAILABLE');
      return {track:result,sourceFallback:false};
    }catch(error){directError=error;throw error;}
  };
  const alternative=async()=>{
    if(directError?.code==='FM_DURATION')throw directError;
    const info=platform==='youtube'?(deps.youtube??youtubeInfo):(deps.soundcloud??soundcloudInfo);
    const meta=await info(query);
    const name=youtubeSearchQuery(meta);
    if(options.signal.aborted||!name||(!meta.artist&&!/\s[-–—|]\s/.test(name)))return null;
    const track=await searchPlayable(name,{...options,onlySoundCloud:platform==='youtube',onlyYoutube:platform==='soundcloud',strict:true});
    return {track,sourceFallback:true};
  };
  try{return await prefer(direct,alternative,1700);}
  catch(error){
    if(error?.suggestions||error?.code==='EXTRACTOR_MISSING'||error?.code==='FM_DURATION')throw error;
    if(directError?.code==='SOURCE_RESTRICTED')throw Object.assign(new Error('A plataforma não liberou o áudio e não encontrei uma versão pública correspondente. Tente o título e artista.'),{code:directError.code});
    throw directError?.code?directError:fmSourceError('SOURCE_UNAVAILABLE');
  }
}
async function soundcloudInfo(url){
  const d=await json('https://soundcloud.com/oembed?format=json&url='+encodeURIComponent(url));
  const artist=clean(d.author_name);
  const title=clean(d.title).replace(/ by [^\n]+$/i,'');
  if(!artist||!title)throw fmSourceError('SOURCE_UNAVAILABLE');
  return {title,artist};
}
// Short-lived cache of public metadata only. Do not cache failures or store
// requesters, dedications, or signed audio addresses in the search index.
const recentLookups=new Map();
function cached(key,load){
  const hit=recentLookups.get(key);
  if(hit&&hit.until>Date.now())return hit.task;
  const task=Promise.resolve().then(load);
  if(recentLookups.size>=80)recentLookups.delete(recentLookups.keys().next().value);
  recentLookups.set(key,{task,until:Date.now()+90000});
  const clear=()=>{if(recentLookups.get(key)?.task===task)recentLookups.delete(key);};
  task.then(v=>{if(!v||Array.isArray(v)&&!v.length)clear();},clear);
  return task;
}
const soundSearch=(q,n)=>cached('sc:'+q.toLowerCase(),()=>deadline(searchSoundCloudCandidates(q,n),12500));
const spotifyMetadata=url=>cached(url,()=>spotifyEmbed(url));
async function resolve(raw,deps,signal){
  if(!validFmRequest(raw))throw new Error('Use nome e artista ou um link público do SoundCloud, YouTube ou Spotify.');
  const link=await resolveRequestLink(raw,deps.redirect);
  if(link?.collection)return collectionChoices(link,deps);
  const query=link?.url??clean(raw);
  const inspect=deps.inspect??readTrackMetadata,search=deps.search??soundSearch,catalog=deps.catalog??catalogSearch;
  const platform=link?.platform??null;
  const discover=deps.discover??(deps.search?null:discoverFmTracks);
  const options={inspect,search,discover,signal};
  const lookup=deps.lookup??lookupCatalog;
  const references=async()=>{try{return await deadline(lookup(query),4500);}catch{return [];}};
  let track,requested,sourceFallback=false;
  if(platform==='spotify'){
    const identify=async()=>{
      if(deps.spotify)return deps.spotify(query);
      const embedded=(deps.embed??spotifyMetadata)(query).catch(()=>null);
      return prefer(()=>embedded,async()=>{
        const basic=await spotifyInfo(query);
        return basic.artist?basic:(await embedded)??basic;
      },1200);
    };
    try{requested=await prefer(async()=>(await references())[0],identify,150);}
    catch{throw new Error('Não consegui identificar a faixa do Spotify. Envie o nome da música e do artista.');}
    if(!requested?.title)throw new Error('Não consegui identificar a música. Tente o título e artista.');
    if(requested?.seconds>900)throw new Error('Escolha uma faixa de até 15 minutos.');
    requested={...requested,spotify:query};
    const full=clean(requested.title+' '+(requested.artist||''));
    try{
      track=await searchPlayable(full,{...options,strict:true,confirm:!requested.artist,reference:requested});
    }catch(e){
      if(e.suggestions&&!requested.artist){
        e.suggestions=e.suggestions.map(choice=>normalize(choice.title)===normalize(requested.title)?{...choice,spotifyRequest:query}:choice);
      }
      throw e;
    }
    sourceFallback=true;
  }else if(platform){
    ({track,sourceFallback}=await directTrack(query,platform,options,deps));
  }else{
    const refs=references();
    const youtubeResults=discover?Promise.resolve().then(()=>discover(query,'youtube',15)).catch(()=>[]):[];
    requested=matchReference(query,await deadline(refs,250).catch(()=>[]))??matchReference(query,spotifyReferences(deps.guildId));
    track=await searchPlayable(query,{...options,reference:requested,youtubeResults});
    requested??=matchReference(query,await deadline(refs,5).catch(()=>[]));
    if(requested&&!strictMatch(requested.title+' '+requested.artist,track))requested=null;
  }
  if(!validTrackUrl(track.url))throw new Error('Fonte de áudio incompatível.');
  let album=null;
  if(deps.catalog||(!track.thumbnail&&!requested?.artwork)){
    try{album=matchCatalog(await deadline(catalog((requested?.title??track.title)+' '+(requested?.artist??track.uploader)),200),{title:requested?.title??track.title,uploader:requested?.artist??track.uploader});}catch{}
  }
  const artwork=coverSize(requested?.artwork)||coverSize(album?.artworkUrl100)||coverSize(track.thumbnail);
  if(requested?.spotify)rememberSpotify(deps.guildId,requested);
  return {...track,
    title:requested?.title??album?.trackName??track.title,
    uploader:requested?.artist??album?.artistName??track.uploader,
    album:album?.collectionName??track.album??null,
    artwork,thumbnail:safeArtworkUrl(track.thumbnail),
    platform:trackPlatform(track.url),sourceFallback,requestedPlatform:platform,
    spotifyUrl:requested?.spotify??null,
  };
}
export async function resolveFmTrack(raw,deps={}){
  const controller=new AbortController(),start=Date.now();
  try{
    const result=await deadline(resolve(raw,deps,controller.signal),22000);
    console.log('[FM RESOLVE]',result.requestedPlatform||'search',result.platform,'ms',Date.now()-start);
    return result;
  }
  finally{controller.abort();}
}

// One independent, verified alternative if playback never started. Never requeue a
// playing track or replay it after a listener skipped it.
export async function alternativeForFailedTrack(track,deps={}){
  if(!['youtube','soundcloud'].includes(track?.platform)||!track.title||!track.uploader||track.sourceFallback&&track.requestedPlatform!=='spotify')return null;
  const fromYoutube=track.platform==='youtube';
  const query=youtubeSearchQuery({title:track.title,artist:track.uploader});
  const alternative=await searchPlayable(query,{
    onlySoundCloud:fromYoutube,onlyYoutube:!fromYoutube,strict:true,inspect:deps.inspect??readTrackMetadata,
    search:deps.search??soundSearch,discover:deps.discover??discoverFmTracks
  });
  const platform=trackPlatform(alternative.url);
  if(!platform||platform===track.platform)return null;
  return {...alternative,platform,sourceFallback:true,
    requestedPlatform:track.requestedPlatform??track.platform,spotifyUrl:track.spotifyUrl??null,
    artwork:safeArtworkUrl(alternative.thumbnail)};
}






