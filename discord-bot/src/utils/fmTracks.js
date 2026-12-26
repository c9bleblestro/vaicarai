import { resolveFmLink } from './fmLinks.js';
import { lookupCatalog, rememberSpotify, spotifyReferences } from './fmCatalog.js';
import { trackPlatform, validQuery, validTrackUrl, readTrackMetadata, fmSourceError, discoverFmTracks } from './fmAudio.js';
import { searchSoundCloudCandidates } from './musicManager.js';

const clean=v=>String(v??'').trim();
const normalize=v=>clean(v).normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const tokens=v=>normalize(v).split(/\s+/).filter(Boolean);
const meaningful=v=>tokens(v).filter(t=>!['official','audio','video','lyrics','lyric','hd','hq','topic','music','visualizer','oficial','clipe','feat','ft','letra'].includes(t));
const contains=(value,part)=>(' '+normalize(value)+' ').includes(' '+normalize(part)+' ');
const versions=/\b(remix|cover|karaoke|sped up|slowed|nightcore|instrumental|live|acoustic|ao vivo|acustico|mashup|reverb)\b/;
const versionMatches=(target,candidate)=>{
  const found=normalize(candidate).match(versions)?.[0];
  return !found||contains(target,found);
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
  const r=await fetch(url,{signal:AbortSignal.timeout(6500),redirect:'error'});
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
    const score=base+(direct?40:matched?20:0);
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
async function searchPlayable(query,{search,inspect,discover,catalog,onlySoundCloud=false,strict=false,confirm=false,reference=null,youtubeResults=null}){
  const nearby=[],seen=new Set();
  let failure;
  const attempt=async fn=>{
    try{return await fn()??[];}catch(e){failure=e;return [];}
  };
  const inspectGroup=async(platform,tracks,limit)=>{
    const ordered=rankCandidates(query,tracks,reference).filter(t=>trackPlatform(t.url)===platform&&!seen.has(t.url)).slice(0,limit);
    for(let i=0;i<ordered.length;i+=3){
      const batch=ordered.slice(i,i+3);
      for(const t of batch)seen.add(t.url);
      const results=await Promise.allSettled(batch.map(async t=>inspect(t.url)));
      const exact=[];
      let restricted=false;
      for(const result of results){
        if(result.status==='rejected'){
          failure=result.reason;
          if(failure?.code==='EXTRACTOR_MISSING')throw failure;
          if(failure?.code==='SOURCE_RESTRICTED')restricted=true;
          continue;
        }
        const t=result.value;
        if(!validTrackUrl(t?.url)||trackPlatform(t.url)!==platform||candidateScore(query,t)<0)continue;
        if(strictMatch(query,t))exact.push(t);
        else if(versionMatches(t.title,query))nearby.push(t);
      }
      const chosen=chooseVersion(query,exact,{strict,confirm,reference});
      if(chosen)return chosen;
      if(restricted&&platform==='youtube')break;
    }
    return null;
  };
  // Resolve the preferred sources before starting a SoundCloud search.
  if(!onlySoundCloud&&discover){
    const yt=youtubeResults??await attempt(()=>discover(query,'youtube',15));
    const preferred=reference?.youtube?[{url:reference.youtube,title:reference.title,uploader:reference.artist},...yt]:yt;
    const best=await inspectGroup('youtube',preferred,3);
    if(best)return best;
  }
  const scSearch=async (q,limit=6)=>{
    const [primary,secondary]=await Promise.all([
      attempt(()=>deadline(search(q,15),9000)),
      discover?attempt(()=>discover(q,'soundcloud',15)):[]
    ]);
    return inspectGroup('soundcloud',[...primary,...secondary],limit);
  };
  const best=await scSearch(query);
  if(best)return best;
  if(discover&&![...seen].some(url=>trackPlatform(url)==='soundcloud')){
    let variant=meaningful(query).join(' ');
    if(!strict&&catalog&&!reference){
      const matches=await attempt(()=>deadline(catalog(query),4500));
      const match=matches.find(t=>candidateScore(query,{title:t.trackName,uploader:t.artistName})>=90);
      if(match)variant=clean(match.trackName)+' '+clean(match.artistName);
    }
    if(variant&&normalize(variant)!==normalize(query)){
      const next=await scSearch(variant,3);
      if(next)return next;
    }
  }
  if(nearby.length)throw suggestionError(rankCandidates(query,nearby));
  if(failure?.code==='EXTRACTOR_MISSING')throw failure;
  throw new Error('Não encontrei uma faixa pública reproduzível que corresponda ao pedido. Tente outro nome ou artista.');
}
function youtubeSearchQuery(meta){
  const title=clean(meta.title).replace(/\s*[\[(](?:official (?:music )?video|official audio|lyric(?:s| video)?|clipe oficial|audio oficial|visualizer)[\])]\s*/gi,' ').trim();
  const artist=clean(meta.artist).replace(/VEVO$/i,'').replace(/\s+-\s+Topic$/i,'').trim();
  if(/\s[-–—|]\s/.test(title))return title;
  return artist&&contains(title,artist)?title:(title+' '+artist).trim();
}
function matchReference(query,refs){
  const matching=refs.filter(r=>r?.title&&r.artist&&trackPlatform(r.spotify)==='spotify'&&
    strictMatch(query,{title:r.title,uploader:r.artist})&&strictMatch(r.title+' '+r.artist,{title:query,uploader:''}));
  return matching.length===1?matching[0]:null;
}
export async function resolveFmTrack(raw,deps={}){
  if(!validQuery(raw))throw new Error('Use nome + artista ou link de uma faixa individual do SoundCloud, YouTube ou Spotify.');
  const query=await resolveFmLink(raw,deps.redirect)??clean(raw);
  const inspect=deps.inspect??readTrackMetadata,search=deps.search??searchSoundCloudCandidates,catalog=deps.catalog??catalogSearch;
  const platform=trackPlatform(query);
  const discover=deps.discover??(deps.search?null:discoverFmTracks);
  const options={inspect,search,discover,catalog};
  const lookup=deps.lookup??lookupCatalog;
  const references=async()=>{try{return await lookup(query);}catch{return [];}};
  let track,requested,sourceFallback=false;
  if(platform==='spotify'){
    const [entry]=await references();
    requested=entry??await (deps.spotify??spotifyInfo)(query).catch(()=>{throw new Error('Não consegui identificar a faixa do Spotify. Envie o nome da música e do artista.');});
    requested={...requested,spotify:query};
    // Omit the artist only for a manual choice. Never guess a recording from its title.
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
    try{track=await inspect(query);}
    catch(error){
      if(error?.code==='EXTRACTOR_MISSING')throw error;
      if(platform!=='youtube')throw error?.code?error:fmSourceError('SOURCE_UNAVAILABLE');
      try{
        const meta=await (deps.youtube??youtubeInfo)(query);
        track=await searchPlayable(youtubeSearchQuery(meta),{...options,onlySoundCloud:true,strict:true});
        sourceFallback=true;
      }catch(fallbackError){
        if(fallbackError?.code==='EXTRACTOR_MISSING'||fallbackError?.suggestions)throw fallbackError;
        if(error?.code==='SOURCE_RESTRICTED')throw Object.assign(new Error('O YouTube não liberou este áudio e não encontrei uma versão pública correspondente. Pesquise pelo título e artista.'),{code:error.code});
        throw error?.code?error:fmSourceError('SOURCE_UNAVAILABLE');
      }
    }
    if(!sourceFallback&&trackPlatform(track.url)!==platform)throw new Error('Não consegui confirmar a fonte original dessa faixa.');
  }else{
    // Query the catalogs concurrently, with a single YouTube discovery per request.
    const [refs,youtubeResults]=await Promise.all([
      references(),
      discover?Promise.resolve().then(()=>discover(query,'youtube',15)).catch(error=>{
        if(error?.code==='EXTRACTOR_MISSING')throw error;
        return [];
      }):[],
    ]);
    requested=matchReference(query,refs)??matchReference(query,spotifyReferences(deps.guildId));
    track=await searchPlayable(query,{...options,reference:requested,youtubeResults});
    if(requested&&!strictMatch(requested.title+' '+requested.artist,track))requested=null;
  }
  if(!validTrackUrl(track.url))throw new Error('Fonte de áudio incompatível.');
  let album=null;
  try{album=matchCatalog(await deadline(catalog((requested?.title??track.title)+' '+(requested?.artist??track.uploader)),6500),{title:requested?.title??track.title,uploader:requested?.artist??track.uploader});}catch{}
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

// One independent, verified alternative if playback never started. Never requeue a
// playing track or replay it after a listener skipped it.
export async function alternativeForFailedTrack(track,deps={}){
  if(track?.platform!=='youtube'||!track.title||!track.uploader)return null;
  const query=youtubeSearchQuery({title:track.title,artist:track.uploader});
  const alternative=await searchPlayable(query,{
    onlySoundCloud:true,strict:true,inspect:deps.inspect??readTrackMetadata,
    search:deps.search??searchSoundCloudCandidates,discover:deps.discover??discoverFmTracks
  });
  if(trackPlatform(alternative.url)!=='soundcloud')return null;
  return {...alternative,platform:'soundcloud',sourceFallback:true,
    requestedPlatform:track.requestedPlatform??'youtube',spotifyUrl:track.spotifyUrl??null,
    artwork:safeArtworkUrl(alternative.thumbnail)};
}
