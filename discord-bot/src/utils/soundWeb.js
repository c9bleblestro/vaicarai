import {authenticate,saveListens,setNow,recent,top,totalListens,nowPlaying,listeningStreak,revoke,unlink,ensureSound} from './soundDb.js';
import {parseListen,parseImport} from './soundCore.js';
import prisma from '../database/client.js';
import {readFile} from 'node:fs/promises';
const html=new URL('../assets/sound/index.html',import.meta.url);
export function soundOrigin(){const s=process.env.SOUND_PUBLIC_URL||process.env.RAILWAY_PUBLIC_DOMAIN;if(!s)return null;try{const u=new URL(s.includes('://')?s:'https://'+s);return u.protocol==='https:'?u.origin:null;}catch{return null;}}
function json(res,status,data){res.statusCode=status;res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');res.end(JSON.stringify(data));}
async function body(req,max){let n=0,parts=[];for await(const b of req){n+=b.length;if(n>max){const e=new Error('Arquivo muito grande.');e.status=413;throw e;}parts.push(b);}try{return JSON.parse(Buffer.concat(parts).toString('utf8'));}catch{const e=new Error('JSON inválido.');e.status=400;throw e;}}
const requests=new Map();
function limit(key,n=80){const now=Date.now(),v=requests.get(key);if(v&&v.until>now){v.n++;return v.n<=n;}if(requests.size>=10000)requests.delete(requests.keys().next().value);requests.set(key,{n:1,until:now+60000});return true;}
function authHeader(req,scheme){const h=req.headers.authorization??'';return h.startsWith(scheme+' ')?h.slice(scheme.length+1):'';}
export async function handleSoundHttp(req,res,url){
 const p=url.pathname,m=req.method;if(!(p==='/sound'||p==='/sound/'||p.startsWith('/sound/api/')||p.startsWith('/sound/profile/')||p.startsWith('/sound/1/')||p.startsWith('/1/')))return false;
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');
 if(m==='GET'&&(p==='/sound'||p==='/sound/'||/^\/sound\/profile\/\d{17,20}\/\d{17,20}$/.test(p))){res.setHeader('Content-Type','text/html; charset=utf-8');res.setHeader('Cache-Control','no-store');res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' https://i.scdn.co https://sonosphere.fm https://coverartarchive.org https://*.archive.org; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");res.end(await readFile(html));return true;}
 try{
 const route=p.replace(/^\/sound(?=\/1\/)/,'').replace(/\/$/,'');const app=route.startsWith('/1/');
 const token=authHeader(req,app?'Token':'Bearer');
 const remote=req.socket.remoteAddress??'unknown';
 if(!limit('ip:'+remote,300)){json(res,429,{error:'rate limit'});return true;}
 const pub=p.match(/^\/sound\/api\/public\/(\d{17,20})\/(\d{17,20})$/);
 if(pub&&m==='GET'){await ensureSound();const account=(await prisma.$queryRawUnsafe('SELECT "guildId","userId","name" FROM "SoundAccount" WHERE "guildId"=$1 AND "userId"=$2 AND "enabled"=true AND "profile"=true',pub[1],pub[2]))[0];if(!account){json(res,404,{error:'Perfil privado ou inexistente.'});return true;}const [total,artists,albums,tracks,days]=await Promise.all([totalListens(account),top(account,'artist','total',10),top(account,'album','total',10),top(account,'track','total',10),listeningStreak(account)]);json(res,200,{name:account.name,total,artists,albums,tracks,days,history:[],daily:[],global:[],public:true});return true;}
 const r=await authenticate(token,app?'app':'web');
 if(route==='/1/validate-token'&&m==='GET'){json(res,200,r?{valid:true,user_name:r.name}:{valid:false});return true;}
 if(!r){json(res,401,{error:'Token inválido ou expirado.'});return true;}
 if(!limit('account:'+r.guildId+':'+r.userId,80)){json(res,429,{error:'rate limit'});return true;}
 if(route==='/1/collector-status'&&m==='GET'){
  const [total,now,last]=await Promise.all([totalListens(r),nowPlaying(r),recent(r,1)]);
  json(res,200,{status:'ok',total,now,last:last.tracks[0]??null});return true;
 }
 if(route==='/1/clear-now'&&m==='POST'){
  await prisma.$executeRawUnsafe('DELETE FROM "SoundNow" WHERE "guildId"=$1 AND "userId"=$2 AND "data"->>\'source\'=\'app\'',r.guildId,r.userId);
  json(res,200,{status:'ok'});return true;
 }
 if(route==='/1/submit-listens'&&m==='POST'){
  const d=await body(req,512000);if(!['single','import','playing_now'].includes(d?.listen_type)||!Array.isArray(d.payload)||!d.payload.length||d.payload.length>100||(d.listen_type==='playing_now'&&d.payload.length!==1)){json(res,400,{error:'payload inválido (até 100 reproduções por envio)'});return true;}
  const playing=d.listen_type==='playing_now',tracks=d.payload.map(x=>parseListen(x,{playing,source:d.listen_type==='import'?'import':'app'}));
  if(tracks.some(x=>!x)){json(res,400,{error:'Faixa ou horário inválido'});return true;}
  if(playing)await setNow(r,tracks[0],Date.now()+(req.headers['x-sound-collector']==='android'?45000:300000));else await saveListens(r,tracks);
  json(res,200,{status:'ok'});return true;
 }
 if(p==='/sound/api/dashboard'&&m==='GET'){
  const [total,artists,albums,tracks,history,now,days]=await Promise.all([totalListens(r),top(r,'artist','total',10),top(r,'album','total',10),top(r,'track','total',10),recent(r,30),nowPlaying(r),listeningStreak(r)]);
  const daily=await prisma.$queryRawUnsafe('SELECT to_char(to_timestamp("time") AT TIME ZONE \'America/Sao_Paulo\',\'YYYY-MM-DD\') AS day,count(*)::int AS plays FROM "SoundListen" WHERE "guildId"=$1 AND "userId"=$2 AND "time">=$3 GROUP BY day ORDER BY day',r.guildId,r.userId,Math.floor(Date.now()/1000)-7*86400);
  const global=await prisma.$queryRawUnsafe('SELECT min(l."artist") AS name,count(DISTINCT l."userId")::int AS listeners FROM "SoundListen" l JOIN "SoundAccount" a USING ("guildId","userId") WHERE a."enabled"=true GROUP BY l."artistKey" ORDER BY listeners DESC,name LIMIT 10');
  json(res,200,{name:r.name,total,artists,albums,tracks,history:history.tracks,now,days,daily,global,publicUrl:r.profile?'/sound/profile/'+r.guildId+'/'+r.userId:null});return true;
 }
 if(p==='/sound/api/import'&&m==='POST'){
  const d=await body(req,4*1024*1024);const items=Array.isArray(d)?d:d?.recenttracks?.track??d?.payload?.listens;
  if(!Array.isArray(items)||items.length>2000){json(res,400,{error:'Envie um JSON com até 2.000 registros por lote.'});return true;}
  const tracks=items.map(parseImport).filter(Boolean),saved=await saveListens(r,tracks);json(res,200,{saved,ignored:items.length-saved});return true;
 }
 if(p==='/sound/api/revoke'&&m==='POST'){await revoke(r.guildId,r.userId);json(res,200,{ok:true});return true;}
 if(p==='/sound/api/delete'&&m==='POST'){const d=await body(req,1000);if(d?.confirm!=='EXCLUIR'){json(res,400,{error:'Confirmação necessária'});return true;}await unlink(r.guildId,r.userId);json(res,200,{ok:true});return true;}
 json(res,404,{error:'Not found'});return true;
 }catch(e){if(!res.headersSent)json(res,e.status??500,{error:e.status?e.message:'Não foi possível concluir a operação.'});else res.end();return true;}
}
