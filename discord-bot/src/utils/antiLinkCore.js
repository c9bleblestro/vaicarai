import {channelException} from './antiLinkScopes.js';
const explicit=/(?:[a-z][a-z0-9+.-]{1,20}:\/\/|www\.)[^\s<>()"'\x60\[\]{}]+/giu;
const bare=/(?<![@\p{L}\p{N}_.-])(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?\.)+(?:xn--[a-z0-9-]+|[\p{L}]{2,63})(?![\p{L}\p{N}.-])(?::\d{1,5})?(?:[/#?][^\s<>()"'\x60\[\]{}]*)?/giu;
const ip=/(?<![\w.])(?:\d{1,3}\.){3}\d{1,3}(?::\d{1,5})?(?:\/[^\s<>()]*)?/g;
// Avoid interpreting ordinary file names as bare links. Explicit URLs
// and host/path forms are still scanned regardless of suffix.
const fileExtensions=new Set(['png','jpeg','jpg','webp','gif','mp4','mp3','wav','pdf','docx','xlsx','pptx','txt','json','css','html','htm','js','ts','py','exe','dll','apk','rar','tar','gz','svg','ico','md']);
const list=v=>String(v??'').split(',').map(x=>x.trim()).filter(Boolean);
const hostMatches=(h,d)=>h===d||h.endsWith('.'+d);
const anyHost=(h,ds)=>ds.some(d=>hostMatches(h,d));
const discord=['discord.gg','discord.com','discordapp.com'];
const social=['facebook.com','instagram.com','tiktok.com','twitter.com','x.com','youtube.com','youtu.be','twitch.tv','telegram.me','t.me','whatsapp.com','reddit.com','snapchat.com'];
const short=['bit.ly','tinyurl.com','cutt.ly','t.co','shorturl.at','is.gd','ow.ly','buff.ly','rb.gy'];
const gifHosts=['tenor.com','giphy.com','gfycat.com','redgifs.com'];
export function normalizeLinkText(v){
 return String(v??'').normalize('NFKC').replace(/[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g,'')
 .replace(/[。｡．]/g,'.').replace(/\[(?:\.|dot|ponto)\]|\((?:\.|dot|ponto)\)|\{(?:\.|dot|ponto)\}/gi,'.')
 .replace(/\s+(?:dot|ponto)\s+/gi,'.')
 .replace(/\b(hxxps?|https?|ftp)\s*:\s*\/\s*\/\s*/gi,(_,s)=>s.replace(/^hxxp/i,'http')+'://')
 .replace(/(?<=[\p{L}\p{N}])\s+\.\s*(?=[\p{L}\p{N}])|(?<=[\p{L}\p{N}])\.\s+(?=(?:com|net|org|gg|io|br|app|dev|xyz)\b)/giu,'.');
}
function urlParts(raw){
 // URL authority parsing: never treat userinfo or an attacker-controlled
 // suffix as the trusted hostname. No network requests.
 const m=String(raw).match(/^(?:[a-z][a-z0-9+.-]*:\/\/)?([^/?#\s]+)([^?#\s]*)/i);
 if(!m)return {host:'',path:''};
 const host=m[1].split('@').at(-1).replace(/:\d+$/,'').toLowerCase().replace(/\.$/,'');
 return {host,path:m[2].toLowerCase()};
}
function values(v){return v?.values?Array.from(v.values()):Array.isArray(v)?v:[];}
function componentText(nodes,depth=0){
 if(depth>8)return [];
 return values(nodes).flatMap(n=>[n.url,n.content,n.label,n.description,n.media?.url,n.accessory?.url,n.accessory?.media?.url,...values(n.items).map(i=>i.media?.url),...componentText(n.components,depth+1)]);
}
function messageText(m){
 return [m.content,...values(m.embeds).flatMap(e=>[e.url,e.title,e.description,e.footer?.text,e.author?.url,e.image?.url,e.thumbnail?.url,e.video?.url,...(e.fields??[]).flatMap(f=>[f.name,f.value])]),...componentText(m.components)].filter(Boolean);
}
function gifMedia(m){
 for(const a of values(m.attachments)){
  if(/^image\/gif(?:;|$)/i.test(a.contentType??a.content_type??'')||/\.gif(?:$|[?#])/i.test(a.name??a.filename??'')||/\.gif(?:$|[?#])/i.test(a.url??''))return {url:a.name??'GIF anexado',category:'GIF'};
 }
 // Native Discord stickers (including animated formats) are not links or GIF uploads.
 for(const e of values(m.embeds)){
  if(e.type==='gifv'||[e.url,e.image?.url,e.thumbnail?.url,e.video?.url].some(v=>v&&(/\.gif(?:$|[?#])/i.test(v)||anyHost(urlParts(v).host,gifHosts))))return {url:'GIF incorporado',category:'GIF'};
 }
 return null;
}
export function isActiveTicketChannel(ticket,guildId,channelId){
 return !!(ticket&&guildId&&channelId&&ticket.guildId===guildId&&ticket.channelId===channelId&&['open','closing'].includes(ticket.status));
}
export function ticketChannelIds(message){
 const id=message.channelId??message.channel?.id,ch=message.channel;
 const thread=ch?.isThread?.()===true||[10,11,12].includes(ch?.type);
 return [...new Set([id,thread?ch.parentId:null].filter(Boolean))];
}
export function strictPolicy(){return {antiLinkEnabled:true,antiLinkTicketsOnly:true};}
export function detectBlocked(message,cfg,{staff=false}={}){
 if(!cfg?.antiLinkEnabled||!message.guildId||message.author?.bot||message.webhookId)return null;
 const strict=!!cfg.antiLinkTicketsOnly;
 // Role exceptions permit ordinary links and GIFs, never a blocked Discord invite.
 const roleExempt=list(cfg.antiLinkAllowedRoles).some(id=>id!==message.guildId&&message.member?.roles?.cache?.has(id));
 // Explicit channel exceptions work in both modes (including their threads).
 // In strict mode do not implicitly exempt the partnership channel, categories, or forums.
 if(strict?channelException(message,{antiLinkAllowedChannels:cfg.antiLinkAllowedChannels}):staff||channelException(message,cfg))return null;
 const blockInvites=strict||cfg.antiLinkBlockAll||cfg.antiLinkBlockDiscord;
 const allowed=strict?[]:list(cfg.antiLinkAllowedDomains).map(v=>urlParts(v).host).filter(Boolean);
 let otherBlocked=!roleExempt&&(strict||cfg.antiLinkBlockAll)?gifMedia(message):null;
 for(const value of messageText(message)){
  const scan=normalizeLinkText(value),found=[...scan.matchAll(explicit)];
  const covered=i=>found.some(m=>i>=m.index&&i<m.index+m[0].length);
  const candidates=[...found.map(m=>({m,explicit:true})),...[...scan.matchAll(bare),...scan.matchAll(ip)].filter(m=>!covered(m.index)).map(m=>({m,explicit:false}))];
  for(const {m,explicit:full} of candidates){
   const raw=m[0].replace(/[.,!?;:]+$/,'');
   const {host,path}=urlParts(raw);
   if(!host)continue;
   if(!full&&!path&&!raw.includes('?')&&!raw.includes('#')&&fileExtensions.has(host.split('.').at(-1)))continue;
   const invite=anyHost(host,discord)&&(hostMatches(host,'discord.gg')||/^\/invite(?:\/|$)/.test(path))||/^discord:\/\/invite(?:\/|$)/i.test(raw);
   if(blockInvites&&invite)return {url:raw,category:'convite Discord'};
   if(roleExempt||otherBlocked||(!strict&&anyHost(host,allowed)))continue;
   if(strict||cfg.antiLinkBlockAll)otherBlocked={url:raw,category:anyHost(host,gifHosts)||/\.gif$/i.test(path)?'GIF':'link'};
   else if(cfg.antiLinkBlockSocial&&anyHost(host,social))otherBlocked={url:raw,category:'rede social'};
   else if(cfg.antiLinkBlockShorteners&&anyHost(host,short))otherBlocked={url:raw,category:'encurtador'};
  }
 }
 return otherBlocked;
}
