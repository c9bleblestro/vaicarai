// Convert every accepted input to a public HTTPS permalink before extraction.
const youtube=new Set(['youtube.com','www.youtube.com','m.youtube.com','music.youtube.com','www.music.youtube.com','youtu.be','www.youtu.be','youtube-nocookie.com','www.youtube-nocookie.com']);
const spotifyShort=new Set(['spotify.link','spotify.app.link','spoti.fi']);
const soundShort=new Set(['on.soundcloud.com','snd.sc']);
const spotify=(type,id)=>({platform:'spotify',url:'https://open.spotify.com/'+type+'/'+id,...(type==='track'?{}:{collection:true})});
const video=id=>({platform:'youtube',url:'https://www.youtube.com/watch?v='+id});
function parseLink(value,depth=0){
  if(depth>2)return null;
  let q=String(value??'').trim().replace(/^<([^<>]+)>$/,'$1');
  const uri=q.match(/^spotify:(track|album|playlist):([a-zA-Z0-9]{22})$/);
  if(uri)return spotify(uri[1],uri[2]);
  if(!q||q.length>2048||/[\s\\<>]/.test(q))return null;
  if(/^(?:\/\/|[a-z0-9.-]+\.[a-z]{2,}\/)/i.test(q))q='https://'+q.replace(/^\/\//,'');
  let u;
  try{u=new URL(q);}catch{return null;}
  if(!['https:','http:'].includes(u.protocol)||u.username||u.password||u.port)return null;
  const host=u.hostname,path=u.pathname.replace(/\/$/,'');
  if(youtube.has(host)){
    const id=host.endsWith('youtu.be')?path.match(/^\/([^/]+)$/)?.[1]:
      path==='/watch'?u.searchParams.get('v'):path.match(/^\/(?:shorts|embed|live|v|watch|e)\/([^/]+)$/)?.[1];
    if(/^[a-zA-Z0-9_-]{11}$/.test(id??''))return video(id);
    const list=u.searchParams.get('list');
    if(['/playlist','/embed/videoseries','/watch'].includes(path)&&/^[\w-]{10,100}$/.test(list??'')){
      return {platform:'youtube',url:'https://www.youtube.com/playlist?list='+list,collection:true};
    }
    if(path==='/attribution_link'){
      const nested=u.searchParams.get('u');
      if(nested?.startsWith('/watch?'))return parseLink('https://www.youtube.com'+nested,depth+1);
    }
  }
  if(['open.spotify.com','play.spotify.com','embed.spotify.com'].includes(host)){
    const m=path.match(/^\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?(?:embed\/)?(track|playlist|album)\/([a-z0-9]{22})$/i);
    if(m)return spotify(m[1].toLowerCase(),m[2]);
    const nested=u.searchParams.get('uri');
    if(/^spotify:/.test(nested??''))return parseLink(nested,depth+1);
  }
  if(['soundcloud.com','www.soundcloud.com','m.soundcloud.com'].includes(host)&&!/^\/(?:discover|search|stations|you|stream|tags|charts)\/|\/sets$/i.test(path)){
    if(/^\/[\w-]+\/[\w-]+$/.test(path))return {platform:'soundcloud',url:'https://soundcloud.com'+path};
    if(/^\/[\w-]+\/sets\/[\w-]+$/.test(path))return {platform:'soundcloud',url:'https://soundcloud.com'+path,collection:true};
  }
  if(host==='w.soundcloud.com'&&path==='/player'){
    const nested=parseLink(u.searchParams.get('url'),depth+1);
    if(nested?.platform==='soundcloud')return nested;
  }
  if((spotifyShort.has(host)||soundShort.has(host))&&/^\/[\w-]{3,128}$/.test(path))
    return {platform:spotifyShort.has(host)?'spotify':'soundcloud',short:true,url:'https://'+host+path};
  return null;
}
export function trackPlatform(value){
  const link=parseLink(value);
  return link&&!link.collection?link.platform:null;
}
export function validTrackUrl(value){
  const link=parseLink(value);
  return Boolean(link&&!link.short&&!link.collection&&link.platform!=='spotify'&&/^https:\/\//i.test(value));
}
export function validQuery(value){
  const q=String(value??'').trim();
  if(!q||q.length>2048)return false;
  const link=parseLink(q);
  if(link)return !link.collection;
  return q.length<=250&&!/[\r\n]|^(?:spotify|https?|file|data|javascript):|:\/\/|^<|^\/\/|^[\w.-]+\.[a-z]{2,}\//i.test(q);
}
export function validFmRequest(value){return validQuery(value)||Boolean(parseLink(value)?.collection);}
export async function resolveRequestLink(value,request=fetch){
  let link=parseLink(value);
  if(!link)return null;
  const signal=AbortSignal.timeout(4000);
  for(let n=0;link.short&&n<3;n++){
    let next;
    try{
      const response=await request(link.url,{redirect:'manual',signal});
      await response.body?.cancel().catch(()=>{});
      const location=response.headers.get('location');
      if(location&&response.status>=300&&response.status<400)next=parseLink(new URL(location,link.url).href);
    }catch{break;}
    if(!next||next.platform!==link.platform||next.url===link.url)break;
    link=next;
  }
  if(link.short)throw new Error('Não consegui abrir o link curto. Envie o link completo da música ou lista pública.');
  return link;
}
export async function resolveFmLink(value,request){
  const link=await resolveRequestLink(value,request);
  return link&&!link.collection?link.url:null;
}
