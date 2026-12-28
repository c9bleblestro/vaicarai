import playdl from 'play-dl';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createAudioResource, StreamType } from '@discordjs/voice';
import { isVoiceConfigured, textToSpeech } from './voiceAiManager.js';

import { trackPlatform, validQuery, validTrackUrl, resolveRequestLink, resolveFmLink } from './fmLinks.js';

const localYtdlp=fileURLToPath(new URL('../../.venv/bin/yt-dlp',import.meta.url));
const vendorDir=fileURLToPath(new URL('../../vendor/fm-extractor/',import.meta.url));
const runFile=promisify(execFile);
export { trackPlatform, validQuery, validTrackUrl };
export function extractorInvocation(){
  if(process.env.YT_DLP_PATH?.trim())return {command:process.env.YT_DLP_PATH.trim(),prefix:[]};
  // Pure Python package copied into the deployed app, independent of venv shebangs.
  if(existsSync(vendorDir+'yt_dlp/__init__.py'))return {command:'python3',prefix:['-c','import sys; sys.path.insert(0, sys.argv.pop(1)); from yt_dlp import main; main()',vendorDir]};
  return {command:existsSync(localYtdlp)?localYtdlp:'yt-dlp',prefix:[]};
}
export function ytdlpExecutable(){return extractorInvocation().command;}
export function extractorFailure(error){
  const detail=String(error?.stderr||error?.message||'').toLowerCase();
  if(error?.code==='ENOENT'||/no module named yt_dlp|bad interpreter/.test(detail))return 'EXTRACTOR_MISSING';
  if(error?.killed||error?.code==='ETIMEDOUT'||/timed out|timeout/.test(detail))return 'SOURCE_TIMEOUT';
  if(/sign in|log in|not a bot|http error (403|429)|too many requests|login required|authentication/.test(detail))return 'SOURCE_RESTRICTED';
  if(/no video formats|requested format is not available|no supported javascript runtime/.test(detail))return 'FORMAT_UNAVAILABLE';
  return 'SOURCE_UNAVAILABLE';
}
export function fmSourceError(code){
  const messages={
    EXTRACTOR_MISSING:'O reprodutor de músicas não está instalado no ambiente da rádio. A administração pode conferir /fm diagnostico.',
    SOURCE_TIMEOUT:'A fonte de áudio demorou demais para responder. Tente novamente.',
    SOURCE_RESTRICTED:'A plataforma não autorizou a reprodução pelo servidor. Tente pesquisar pelo nome e artista.',
    FORMAT_UNAVAILABLE:'A fonte não forneceu um formato de áudio compatível.',
    SOURCE_UNAVAILABLE:'Essa faixa está indisponível para a rádio. Tente outro link público ou pesquise pelo nome e artista.',
  };
  const e=new Error(messages[code]||messages.SOURCE_UNAVAILABLE);e.code=code;return e;
}
export async function checkFmRuntime(){
  const {command,prefix}=extractorInvocation();
  const checks=await Promise.allSettled([
    runFile(command,[...prefix,'--version'],{timeout:5000,maxBuffer:65536}),
    runFile(process.env.FFMPEG_PATH||'ffmpeg',['-version'],{timeout:5000,maxBuffer:65536}),
  ]);
  return {extractor:checks[0].status==='fulfilled'?checks[0].value.stdout.trim().slice(0,80):null,
    ffmpeg:checks[1].status==='fulfilled'?checks[1].value.stdout.split('\n')[0].slice(0,100):null};
}
// Bound the number of Python workers across all listeners. Concurrent lookups
// of the same track share the job. Signed media data stays in memory only.
const jobs=new Map(),cache=new Map(),waiting=[];
let running=0;
async function limited(key,ttl,fn){
  const cached=cache.get(key);
  if(cached?.until>Date.now())return cached.value;
  cache.delete(key);
  if(jobs.has(key))return jobs.get(key);
  const job=(async()=>{
    if(running>=4){
      if(waiting.length>=12)throw fmSourceError('SOURCE_TIMEOUT');
      await new Promise((resolve,reject)=>{
        const wake=()=>{clearTimeout(timer);resolve();};
        const timer=setTimeout(()=>{waiting.splice(waiting.indexOf(wake),1);reject(fmSourceError('SOURCE_TIMEOUT'));},4000);
        waiting.push(wake);
      });
    }else running++;
    try{
      const value=await fn();
      if(!Array.isArray(value)||value.length){
        if(cache.size>=80)cache.delete(cache.keys().next().value);
        cache.set(key,{value,until:Date.now()+ttl});
      }
      return value;
    }finally{
      const wake=waiting.shift();
      if(wake)wake();else running--;
    }
  })();
  jobs.set(key,job);
  try{return await job;}finally{jobs.delete(key);}
}
const common=['--ignore-config','--no-warnings','--socket-timeout','5','--retries','1','--extractor-retries','0','--js-runtimes','node'];
const audioFormat='bestaudio[format_id!*=preview]/best[format_id!*=preview]';
async function extract(url,platform,flat=false){
  const {command,prefix}=extractorInvocation();
  const flags=flat?['--flat-playlist','--playlist-end','25']:['--no-playlist','--format',audioFormat];
  try{
    const {stdout}=await runFile(command,[...prefix,...common,...flags,'--skip-download','--dump-single-json','--',url],
      {timeout:flat?8000:11000,maxBuffer:6*1024*1024,killSignal:'SIGKILL'});
    return JSON.parse(stdout);
  }catch(error){
    const code=extractorFailure(error);
    console.warn(flat?'[FM SEARCH]':'[FM METADATA]',platform,code);
    throw fmSourceError(code);
  }
}
function entries(input,platform){
  return limited('list:'+input,60000,async()=>{
    const result=await extract(input,platform,true);
    const list=[];
    for(const entry of result.entries??[]){
      if(!entry||entry.is_live||entry.live_status==='is_live'||entry.duration>900)continue;
      const raw=entry.webpage_url||entry.url||entry.id;
      const url=platform==='youtube'&&/^[a-zA-Z0-9_-]{11}$/.test(raw??'')?'https://www.youtube.com/watch?v='+raw:raw;
      if(!validTrackUrl(url)||trackPlatform(url)!==platform)continue;
      const title=entry.track||entry.title;
      if(!title||/^\[(?:Deleted|Private) video\]$/i.test(title))continue;
      list.push({url,title,uploader:entry.artist||entry.uploader||entry.channel||'',durationSeconds:Number(entry.duration)||0,thumbnail:entry.thumbnail||null,platform});
    }
    return list;
  });
}
export async function discoverFmTracks(query,platform,limit=15){
  if(!['soundcloud','youtube'].includes(platform)||!validQuery(query)||trackPlatform(query))return [];
  const count=Math.max(1,Math.min(20,Math.floor(limit)));
  if(platform==='youtube'){
    try{
      const found=await limited('yt:'+query.trim().toLowerCase(),60000,async()=>{
        let timer;
        try{
          const result=await Promise.race([
            playdl.search(query.trim(),{source:{youtube:'video'},limit:count}),
            new Promise(done=>{timer=setTimeout(()=>done([]),3500);}),
          ]);
          return result.filter(t=>!t.live&&t.title&&validTrackUrl(t.url)&&trackPlatform(t.url)==='youtube'&&t.durationInSec<=900)
            .map(t=>({url:t.url,title:t.title,uploader:t.channel?.name||'',durationSeconds:t.durationInSec,platform}));
        }finally{clearTimeout(timer);}
      });
      if(found.length)return found;
    }catch{} // The independent flat search below is still available.
  }
  return entries((platform==='soundcloud'?'scsearch':'ytsearch')+count+':'+query.trim(),platform);
}
export async function discoverCollection(url){
  const link=await resolveRequestLink(url);
  if(!link?.collection||link.platform==='spotify')throw new Error('Lista incompatível.');
  return entries(link.url,link.platform);
}
// A public watch page can be readable while its media CDN refuses playback.
// Reject an explicit denial before queuing. A slow probe isn't proof of denial.
export async function verifyYoutubeMedia(track,request=fetch){
  if(track.protocol!=='https'||!track.url)return;
  const u=new URL(track.url);
  if(u.protocol!=='https:'||u.port||u.username||u.password||!u.hostname.endsWith('.googlevideo.com'))return;
  let res;
  try{
    res=await request(u,{redirect:'manual',signal:AbortSignal.timeout(4000),
      headers:{Range:'bytes=0-1023','User-Agent':track.http_headers?.['User-Agent']||'Nicotine FM'}});
    await res.body?.cancel().catch(()=>{});
  }catch{return;}
  if([401,403,429].includes(res.status))throw fmSourceError('SOURCE_RESTRICTED');
  if([404,410].includes(res.status))throw fmSourceError('SOURCE_UNAVAILABLE');
}
const prepared=new Map();
const restricted=new Map();
function rememberAudio(url,data){
  // Pass back only the extractor's own selected public format. Never read
  // client-supplied media URLs, headers or local paths from the request queue.
  if(!data.url||!/^https:\/\//.test(data.url)||data.fragments?.length)return;
  const keys=['id','title','extractor','extractor_key','webpage_url','duration','url','protocol','ext','acodec','vcodec','format_id','http_headers','manifest_url','abr','asr','tbr','audio_channels'];
  const payload=JSON.stringify(Object.fromEntries(keys.map(k=>[k,data[k]])));
  if(payload.length>65536)return;
  if(prepared.size>=40)prepared.delete(prepared.keys().next().value);
  prepared.set(url,{payload,until:Date.now()+90000});
}
export async function readTrackMetadata(query){
  if(!validTrackUrl(query))throw new Error('Fonte inválida.');
  const url=await resolveFmLink(query),platform=trackPlatform(url);
  if(restricted.get(url)>Date.now())throw fmSourceError('SOURCE_RESTRICTED');
  return limited('track:'+url,85000,async()=>{
    const track=await extract(url,platform);
    if(!validTrackUrl(track?.webpage_url)||trackPlatform(track.webpage_url)!==platform||
       track.is_live||track.live_status==='is_live'||/preview/i.test(track.format_id)||
       ['private','subscriber_only','premium_only','needs_auth'].includes(track.availability))throw fmSourceError('SOURCE_UNAVAILABLE');
    const seconds=Math.floor(Number(track.duration)||0);
    if(seconds<=0||seconds>900)throw Object.assign(new Error('Escolha uma faixa de até 15 minutos.'),{code:'FM_DURATION'});
    if(platform==='youtube'){
      try{await verifyYoutubeMedia(track);}
      catch(error){
        if(restricted.size>=100)restricted.delete(restricted.keys().next().value);
        restricted.set(url,Date.now()+45000);
        console.warn('[FM MEDIA]',platform,error.code);
        throw error;
      }
    }
    rememberAudio(url,track);
    return {title:track.track||track.title,uploader:track.artist||track.creator||track.uploader||'',album:track.album||null,
      duration:Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'),durationSeconds:seconds,
      thumbnail:track.thumbnail||null,url,platform};
  });
}
function makeProcess(command,args,stdio){
  const p=spawn(command,args,{stdio});
  p.on('error',()=>{});
  p.stderr?.on('data',()=>{});
  p.stdout?.on('error',()=>{});
  p.stdin?.on('error',()=>{});
  return p;
}
function ffmpeg(input,live=false){
  return makeProcess(process.env.FFMPEG_PATH||'ffmpeg',[
    '-hide_banner','-loglevel','error',
    ...(live?['-rw_timeout','15000000','-reconnect','1','-reconnect_streamed','1','-reconnect_delay_max','5']:[]),
    ...(input==='pipe:0'?['-analyzeduration','600000','-probesize','65536']:[]),'-i',input,'-vn','-c:a','libopus','-b:a','96k','-ar','48000','-ac','2','-f','ogg','-page_duration','40000','-flush_packets','1','pipe:1',
  ],[input==='pipe:0'?'pipe':'ignore','pipe','pipe']);
}
function managed(proc,children=[]){
  return {resource:createAudioResource(proc.stdout,{inputType:StreamType.OggOpus}),
    close(){for(const p of [proc,...children])try{p.kill('SIGKILL');}catch{}}
  };
}
export function openStation(url){return managed(ffmpeg(url,true));}
export function openTrack(url){
  if(!validTrackUrl(url))throw new Error('Fonte de áudio não compatível.');
  const {command,prefix}=extractorInvocation();
  const warm=prepared.get(url);
  const cached=warm?.until>Date.now();
  const source=cached?['--load-info-json','-']:['--',url];
  const dl=makeProcess(command,[...prefix,...common,'--no-playlist','--fragment-retries','1',
    '--format',audioFormat,'-o','-',...source], [cached?'pipe':'ignore','pipe','pipe']);
  if(cached)dl.stdin.end(warm.payload+'\n');
  const ff=ffmpeg('pipe:0');dl.stdout.pipe(ff.stdin);
  let diagnostic='';dl.stderr.on('data',chunk=>{diagnostic=(diagnostic+chunk.toString()).slice(-4096);});
  dl.on('error',e=>console.warn('[FM AUDIO]',extractorFailure(e)));
  dl.on('close',code=>{if(code&&code!==null){cache.delete('track:'+url);prepared.delete(url);console.warn('[FM AUDIO]',trackPlatform(url),extractorFailure({stderr:diagnostic}));}try{ff.stdin.end();}catch{}});
  return managed(ff,[dl]);
}
export function speechText(item){
  const clean=v=>String(v??'').replace(/https?:\/\/\S+|<[^>]*>/g,'').replace(/[\x00-\x1f*_~`#]/g,' ').trim().slice(0,240);
  const title=clean(item.track.title),sender=item.anonymous?'Uma pessoa anônima':clean(item.requesterName)||'Um ouvinte';
  return item.recipientName
    ? 'Você está na Nicotine FM. '+sender+' dedica '+title+' para '+clean(item.recipientName)+'. '+clean(item.message)
    : 'Nicotine FM. Agora, '+title+', um pedido de '+sender+'.';
}
function deadline(p,ms){
  let timer;return Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Tempo de voz excedido')),ms);})]).finally(()=>clearTimeout(timer));
}
export async function openAnnouncement(text){
  if(isVoiceConfigured()){
    try{
      const audio=await deadline(textToSpeech(text),3500);
      const ff=ffmpeg('pipe:0');ff.stdin.end(audio);return managed(ff);
    }catch(error){console.warn('[FM] Locução principal indisponível:',error?.code??'erro');}
  }
  // Fallback local, já instalado no Railway: sem chave ou serviço externo.
  const speech=makeProcess('espeak-ng',['-v','pt-br','-s','155','--stdout','--stdin'],['pipe','pipe','pipe']);
  const ff=ffmpeg('pipe:0');speech.stdout.pipe(ff.stdin);speech.stdin.end(text);
  return managed(ff,[speech]);
}




