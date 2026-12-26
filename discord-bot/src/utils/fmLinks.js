// Parse only individual tracks. Never follow redirects to arbitrary domains.
const videoHosts=new Set(['youtube.com','www.youtube.com','m.youtube.com','music.youtube.com','youtu.be','www.youtube-nocookie.com']);
const spotifyShort=new Set(['spotify.link','spotify.app.link','spoti.fi']);
const soundShort=new Set(['on.soundcloud.com','snd.sc']);
const spotifyTrack=id=>'https://open.spotify.com/track/'+id;

function parseLink(value){
  const q=String(value??'').trim().replace(/^<([^<>]+)>$/,'$1');
  const uri=q.match(/^spotify:track:([a-zA-Z0-9]{22})$/);
  if(uri)return {platform:'spotify',url:spotifyTrack(uri[1])};
  if(!q||q.length>2048||/[\s\\<>]/.test(q))return null;
  let u;
  try{u=new URL(q);}catch{return null;}
  if(u.protocol!=='https:'||u.username||u.password||u.port)return null;
  const host=u.hostname,path=u.pathname.replace(/\/$/,'');
  if(videoHosts.has(host)){
    const id=host==='youtu.be'?path.match(/^\/([^/]+)$/)?.[1]:
      path==='/watch'?u.searchParams.get('v'):path.match(/^\/(?:shorts|embed|live|v)\/([^/]+)$/)?.[1];
    if(/^[a-zA-Z0-9_-]{11}$/.test(id??''))return {platform:'youtube',url:'https://www.youtube.com/watch?v='+id};
  }
  if(host==='open.spotify.com'||host==='play.spotify.com'){
    const match=path.match(/^\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?(?:embed\/)?track\/([a-z0-9]{22})$/i);
    if(match)return {platform:'spotify',url:spotifyTrack(match[1])};
  }
  if(['soundcloud.com','www.soundcloud.com','m.soundcloud.com'].includes(host)&&/^\/[\w-]+\/[\w-]+$/i.test(path)&&!/^\/(?:discover|search|stations|you|stream)\/|\/sets$/i.test(path))
    return {platform:'soundcloud',url:'https://soundcloud.com'+path};
  if((spotifyShort.has(host)||soundShort.has(host))&&/^\/[\w-]{3,128}$/.test(path))
    return {platform:spotifyShort.has(host)?'spotify':'soundcloud',short:true,url:u.origin+path};
  return null;
}
export function trackPlatform(value){return parseLink(value)?.platform??null;}
export function validTrackUrl(value){
  const link=parseLink(value);
  return Boolean(link&&!link.short&&link.platform!=='spotify'&&/^https:\/\//i.test(value));
}
export function validQuery(value){
  const q=String(value??'').trim();
  if(!q||q.length>2048)return false;
  if(/^(?:spotify|https?|file|data|javascript):|:\/\/|^<|^\/\//i.test(q))return Boolean(parseLink(q));
  return q.length<=250&&!/[\r\n]/.test(q);
}
export async function resolveFmLink(value,request=fetch){
  let link=parseLink(value);
  if(!link)return null;
  for(let n=0;link.short&&n<3;n++){
    const response=await request(link.url,{redirect:'manual',signal:AbortSignal.timeout(3500)});
    await response.body?.cancel().catch(()=>{});
    const location=response.headers.get('location');
    const next=location&&response.status>=300&&response.status<400?parseLink(new URL(location,link.url).href):null;
    if(!next||next.platform!==link.platform||next.url===link.url)break;
    link=next;
  }
  if(link.short)throw new Error('Não consegui abrir o link curto. Envie o link completo de uma faixa individual.');
  return link.url;
}
