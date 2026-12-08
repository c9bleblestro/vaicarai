import { randomBytes, createHash, createCipheriv, createDecipheriv } from 'node:crypto';
import prisma from '../database/client.js';

const API = 'https://discord.com/api/v10';
const locks = new Map();
let schema;
let timer;
export function config() {
  const { RPC_ENABLED, RPC_CLIENT_ID, RPC_CLIENT_SECRET, RPC_REDIRECT_URI, RPC_ENCRYPTION_KEY, RPC_TEST_USERS } = process.env;
  if (RPC_ENABLED !== 'true' || !/^\d{17,20}$/.test(RPC_CLIENT_ID || '') || !RPC_CLIENT_SECRET) return null;
  try {
    const uri = new URL(RPC_REDIRECT_URI);
    const key = Buffer.from(RPC_ENCRYPTION_KEY || '', 'base64');
    const users = new Set((RPC_TEST_USERS || '').split(',').map(s => s.trim()).filter(s => /^\d{17,20}$/.test(s)));
    if (uri.protocol !== 'https:' || uri.pathname !== '/rpc/callback' || uri.search || uri.hash || uri.username || uri.password || key.length !== 32 || !users.size || users.size > 20) return null;
    return { id: RPC_CLIENT_ID, secret: RPC_CLIENT_SECRET, redirect: uri.href, key, users };
  } catch { return null; }
}
function hash(s) { return createHash('sha256').update(s).digest('hex'); }
function seal(c, id, obj) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', c.key, iv);
  cipher.setAAD(Buffer.from(id));
  const buf = Buffer.concat([cipher.update(JSON.stringify(obj)), cipher.final()]);
  return [iv, cipher.getAuthTag(), buf].map(b => b.toString('base64url')).join('.');
}
function unseal(c, id, str) {
  const [iv, tag, buf] = str.split('.').map(s => Buffer.from(s, 'base64url'));
  const decipher = createDecipheriv('aes-256-gcm', c.key, iv);
  decipher.setAAD(Buffer.from(id)); decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(buf), decipher.final()]).toString());
}
function init() {
  if (!schema) schema = (async () => {
    await prisma.$executeRawUnsafe('CREATE SCHEMA IF NOT EXISTS gamestancy_rpc');
    await prisma.$executeRawUnsafe('CREATE TABLE IF NOT EXISTS gamestancy_rpc.accounts (user_id text PRIMARY KEY, credentials text, activity jsonb, enabled boolean NOT NULL DEFAULT false, next_run timestamptz NOT NULL DEFAULT now(), last_error text)');
    await prisma.$executeRawUnsafe('CREATE TABLE IF NOT EXISTS gamestancy_rpc.oauth_states (digest text PRIMARY KEY, user_id text NOT NULL, expires timestamptz NOT NULL)');
  })().catch(e => { schema = undefined; throw e; });
  return schema;
}
async function locked(id, work) {
  const prev = locks.get(id) || Promise.resolve();
  const current = prev.catch(() => {}).then(work);
  locks.set(id, current);
  try { return await current; } finally { if (locks.get(id) === current) locks.delete(id); }
}
async function request(path, options = {}) {
  const r = await fetch(API + path, { ...options, redirect: 'error', signal: AbortSignal.timeout(12000) });
  if (!r.ok) {
    const error = new Error('Discord HTTP ' + r.status);
    error.status = r.status;
    error.retry = Math.max(60, Math.ceil(Number(r.headers.get('retry-after')) || 60));
    throw error;
  }
  const body=await r.text(); return body ? JSON.parse(body) : null;
}
function tokenRequest(c, fields, path = '/oauth2/token') {
  return request(path, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: c.id, client_secret: c.secret, ...fields }) });
}
function bearer(token) { return { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }; }
function credentials(t, session = null) {
  if (!t.access_token || !t.refresh_token || !Number.isFinite(Number(t.expires_in))) throw Error('Resposta OAuth incompleta');
  return { access: t.access_token, refresh: t.refresh_token, expires: Date.now() + Number(t.expires_in) * 1000, session };
}
async function account(id) {
  const rows = await prisma.$queryRawUnsafe('SELECT * FROM gamestancy_rpc.accounts WHERE user_id=$1', id);
  return rows[0];
}
async function saveCredentials(c,id,t) {
  await prisma.$executeRawUnsafe('UPDATE gamestancy_rpc.accounts SET credentials=$2 WHERE user_id=$1', id, seal(c,id,t));
}
async function fresh(c,id,row) {
  if (!row?.credentials) throw Error('Vincule sua conta primeiro.');
  let t = unseal(c,id,row.credentials);
  if (t.expires < Date.now() + 120000) {
    t = credentials(await tokenRequest(c,{grant_type:'refresh_token',refresh_token:t.refresh}),t.session);
    await saveCredentials(c,id,t);
  }
  return t;
}
export async function link(c,id) {
  await init();
  return locked(id, async () => {
    if ((await account(id))?.credentials) throw Error('Conta já vinculada. Desvincule antes de conectar novamente.');
    const nonce = randomBytes(32).toString('base64url');
    await prisma.$executeRawUnsafe('DELETE FROM gamestancy_rpc.oauth_states WHERE expires < now() OR user_id=$1',id);
    await prisma.$executeRawUnsafe("INSERT INTO gamestancy_rpc.oauth_states VALUES ($1,$2,now()+interval '10 minutes')", hash(nonce),id);
    const query = new URLSearchParams({client_id:c.id,redirect_uri:c.redirect,response_type:'code',scope:'identify sdk.social_layer_presence',state:nonce,prompt:'consent'});
    return 'https://discord.com/oauth2/authorize?' + query;
  });
}
export async function callback(req,res,url) {
  if (url.pathname !== '/rpc/callback') return false;
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Type','text/plain; charset=utf-8');
  const finish = (status,text) => { res.statusCode=status; res.end(text); return true; };
  const c=config();
  if (!c || req.method !== 'GET') return finish(404,'Indisponível.');
  try {
    const nonce=url.searchParams.get('state'), code=url.searchParams.get('code');
    if (!nonce || !/^[A-Za-z0-9_-]{43}$/.test(nonce) || !code || code.length>1024) return finish(400,'Autorização inválida ou cancelada. Volte ao Discord, abra /rpc e clique em Vincular Discord.');
    await init();
    const rows=await prisma.$queryRawUnsafe('DELETE FROM gamestancy_rpc.oauth_states WHERE digest=$1 AND expires>now() RETURNING user_id',hash(nonce));
    const id=rows[0]?.user_id;
    if (!id || !c.users.has(id)) return finish(400,'Autorização expirada. Volte ao Discord.');
    await locked(id,async()=>{
      if ((await account(id))?.credentials) throw Error('Já vinculado.');
      const t=credentials(await tokenRequest(c,{grant_type:'authorization_code',code,redirect_uri:c.redirect}));
      const me=await request('/users/@me',{headers:bearer(t.access)});
      if (me.id!==id) {
        await tokenRequest(c,{token:t.refresh,token_type_hint:'refresh_token'},'/oauth2/token/revoke').catch(()=>{});
        throw Error('Conta incorreta.');
      }
      await prisma.$executeRawUnsafe('INSERT INTO gamestancy_rpc.accounts (user_id,credentials) VALUES ($1,$2) ON CONFLICT (user_id) DO UPDATE SET credentials=EXCLUDED.credentials,enabled=false,last_error=NULL',id,seal(c,id,t));
    });
    return finish(200,'Conta vinculada ao GAMESTANCY. Volte ao Discord e clique em Atualizar no painel /rpc. Nenhuma atividade foi ativada automaticamente.');
  } catch { return finish(400,'Não foi possível vincular. Confira a conta e as permissões do aplicativo e tente novamente.'); }
}
export function buildActivity(c,settings) {
  const name=String(settings.name || '').trim();
  const type=Number(settings.type);
  if (!name || name.length>128 || ![0,2,3,5].includes(type)) throw Error('Atividade inválida.');
  const result={name,type,application_id:c.id,platform:'desktop'};
  for (const key of ['details','state']) {
    const value=String(settings[key]||'').trim();
    if(value.length>128) throw Error('Texto muito longo.');
    if(value) result[key]=value;
  }
  if (settings.image) {
    if(!/^[a-zA-Z0-9_-]{1,128}$/.test(settings.image)) throw Error('Use uma chave de imagem cadastrada na aplicação Discord.');
    result.assets={large_image:settings.image};
  }
  if (settings.started) result.timestamps={start:settings.started};
  return result;
}
// Experimental: this headless REST endpoint is community-documented, not a stable public Discord API.
async function publish(c,id,row) {
  const t=await fresh(c,id,row);
  const activity=buildActivity(c,row.activity);
  const body={activities:[activity],...(t.session?{token:t.session}:{})};
  const data=await request('/users/@me/headless-sessions',{method:'POST',headers:bearer(t.access),body:JSON.stringify(body)});
  if (!data?.token) throw Error('Discord não retornou uma sessão.');
  t.session=data.token;
  await saveCredentials(c,id,t);
  await prisma.$executeRawUnsafe("UPDATE gamestancy_rpc.accounts SET enabled=true,next_run=now()+interval '10 minutes',last_error=NULL WHERE user_id=$1",id);
}
async function stop(c,id,row) {
  await prisma.$executeRawUnsafe('UPDATE gamestancy_rpc.accounts SET enabled=false WHERE user_id=$1',id);
  if (!row?.credentials) return;
  const t=await fresh(c,id,row);
  if (t.session) {
    await request('/users/@me/headless-sessions/delete',{method:'POST',headers:bearer(t.access),body:JSON.stringify({token:t.session})});
    t.session=null; await saveCredentials(c,id,t);
  }
}
export async function action(c,id,sub,settings) {
  await init();
  return locked(id,async()=>{
    let row=await account(id);
    if (sub==='painel') return row;
    if (sub==='configurar') {
      if(row?.enabled) throw Error('Desative a atividade antes de editar o modelo.');
      buildActivity(c,settings);
      await prisma.$executeRawUnsafe('INSERT INTO gamestancy_rpc.accounts (user_id,activity) VALUES ($1,$2::jsonb) ON CONFLICT (user_id) DO UPDATE SET activity=EXCLUDED.activity',id,JSON.stringify(settings));
      return 'Modelo salvo. Clique em Ativar RPC para publicar.';
    }
    if(sub==='ativar'){
      if(!row?.credentials || !row.activity) throw Error('Vincule a conta e configure sua atividade primeiro.');
      row.activity={...row.activity,started:row.activity.clock?Date.now():null};
      await prisma.$executeRawUnsafe('UPDATE gamestancy_rpc.accounts SET activity=$2::jsonb,enabled=false WHERE user_id=$1',id,JSON.stringify(row.activity));
      await publish(c,id,row);
      return 'Discord aceitou o envio da atividade. Confira seu perfil e a privacidade de atividade.';
    }
    if(sub==='desativar'){
      await stop(c,id,row);
      return 'Atividade desativada.';
    }
    if(sub==='desvincular'){
      if(row?.credentials){
        await prisma.$executeRawUnsafe('UPDATE gamestancy_rpc.accounts SET enabled=false WHERE user_id=$1',id);
        await stop(c,id,row).catch(()=>{});
        row=await account(id);
        const t=unseal(c,id,row.credentials);
        await tokenRequest(c,{token:t.refresh,token_type_hint:'refresh_token'},'/oauth2/token/revoke');
      }
      await prisma.$executeRawUnsafe('DELETE FROM gamestancy_rpc.accounts WHERE user_id=$1',id);
      await prisma.$executeRawUnsafe('DELETE FROM gamestancy_rpc.oauth_states WHERE user_id=$1',id);
      return 'Conta desvinculada e dados removidos.';
    }
    throw Error('Comando desconhecido.');
  });
}
export function startRpcWorker() {
  const c=config(); if(!c || timer) return;
  let busy=false;
  const tick=async()=>{
    if(busy) return; busy=true;
    try {
      await init();
      await prisma.$executeRawUnsafe('DELETE FROM gamestancy_rpc.oauth_states WHERE expires<now()');
      const rows=await prisma.$queryRawUnsafe('SELECT user_id FROM gamestancy_rpc.accounts WHERE enabled=true AND next_run<=now() ORDER BY next_run LIMIT 20');
      for(const {user_id:id} of rows) {
        if(!c.users.has(id)) continue;
        await locked(id,async()=>{
          const row=await account(id);
          if(!row?.enabled || new Date(row.next_run)>new Date()) return;
          try { await publish(c,id,row); }
          catch(e) {
            const disable=[400,401,403,404].includes(e.status);
            const retry=Math.min(3600,Math.max(120,e.retry||120));
            await prisma.$executeRawUnsafe("UPDATE gamestancy_rpc.accounts SET enabled=$2,next_run=now()+($3 * interval '1 second'),last_error=$4 WHERE user_id=$1",id,!disable,retry,e.status?'Discord HTTP '+e.status:'Falha na renovação');
          }
        });
      }
    } catch { console.warn('[RPC] Falha isolada no ciclo de renovação.'); }
    finally { busy=false; }
  };
  timer=setInterval(()=>void tick(),60000); timer.unref();
  void tick();
}
