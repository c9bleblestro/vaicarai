import { trackPlatform } from './fmLinks.js';

// Optional, independent cross-platform catalog. No signup or billing in the bot.
export async function lookupCatalog(query,request=fetch){
  const token=process.env.MUSICFETCH_TOKEN?.trim();
  if(!token)return [];
  const link=trackPlatform(query)==='spotify';
  const url=new URL(link?'https://api.musicfetch.io/url':'https://api.musicfetch.io/search');
  url.search=new URLSearchParams(link?{url:query,services:'spotify,youtube,youtubeMusic',country:'BR'}:{query,types:'track',country:'BR'});
  const r=await request(url,{headers:{'x-token':token},signal:AbortSignal.timeout(4500),redirect:'error'});
  if(!r.ok)throw new Error('Catálogo de links indisponível.');
  const {result}=await r.json();
  return (link?[result]:result?.tracks??[]).slice(0,10).flatMap(item=>{
    const service=item?.services?.spotify;
    const spotify=link?query:service?.link??service?.url??(service?.id?'https://open.spotify.com/track/'+service.id:item?.url);
    const title=item?.name?.trim(),artist=item?.artists?.[0]?.name?.trim();
    if(!/^https:\/\/open\.spotify\.com\/track\/[a-zA-Z0-9]{22}$/.test(spotify)||!title||!artist)return [];
    const youtube=[item.services?.youtubeMusic?.link,item.services?.youtube?.link].find(url=>trackPlatform(url)==='youtube');
    return [{title,artist,spotify,youtube}];
  });
}

// Keep only track references, per server, in memory. No member/recipient data.
const recent=new Map();
export function rememberSpotify(guildId,meta){
  if(!guildId||!meta?.artist||!meta.title||trackPlatform(meta.spotify)!=='spotify')return;
  if(!recent.has(guildId)&&recent.size>=100)recent.delete(recent.keys().next().value);
  const entries=recent.get(guildId)??new Map();
  entries.delete(meta.spotify);
  entries.set(meta.spotify,{title:meta.title,artist:meta.artist,spotify:meta.spotify});
  if(entries.size>100)entries.delete(entries.keys().next().value);
  recent.set(guildId,entries);
}
export function spotifyReferences(guildId){return [...(recent.get(guildId)?.values()??[])];}

// Public Spotify embeds contain the credited artists even when oEmbed only
// provides a title. Never use previews as full songs or persist page data.
export async function spotifyEmbed(url,request=fetch){
  const target=new URL(url);
  const match=target.pathname.match(/^\/(album|playlist|track)\/([\w]{22})$/);
  if(target.origin!=='https://open.spotify.com'||!match)throw new Error('Link do Spotify inválido.');
  const r=await request('https://open.spotify.com/embed'+target.pathname,{
    redirect:'error',signal:AbortSignal.timeout(5500)
  });
  if(!r.ok)throw new Error('Spotify indisponível.');
  const html=await r.text();
  const raw=html.match(/<script[^>]+id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)?.[1];
  const data=raw&&JSON.parse(raw)?.props?.pageProps?.state?.data?.entity;
  if(!data||data.type!==match[1]||data.id!==match[2])throw new Error('Não consegui confirmar a música do Spotify.');
  if(data.type==='track'){
    const title=data.title?.trim(),artist=data.artists?.[0]?.name?.trim();
    if(!title||!artist)throw new Error('Faixa sem artista.');
    return {title,artist,spotify:url,seconds:Math.round(data.duration/1000)||0,
      artwork:data.visualIdentity?.image?.at(-1)?.url};
  }
  return (data.trackList??[]).flatMap(t=>{
    const id=t.uri?.match(/^spotify:track:([a-zA-Z0-9]{22})$/)?.[1];
    if(!id||!t.title||t.duration>900000)return [];
    return [{title:t.title,uploader:t.subtitle,platform:'spotify',durationSeconds:Math.round(t.duration/1000)||0,url:'https://open.spotify.com/track/'+id}];
  }).slice(0,25);
}
