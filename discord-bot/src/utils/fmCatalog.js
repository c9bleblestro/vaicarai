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
