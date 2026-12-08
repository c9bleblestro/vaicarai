// One-time recovery of the existing, immutable August/September backups.
// Never rewrites a populated database, executes archived SQL, or logs private data.
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const prisma = new PrismaClient();
const root = 'https://raw.githubusercontent.com/c9bleblestro/vaicarai/';
const sources = {
  august: { ref:'2eff5738b5892f53a9e4099094b7cace5b1289e5', path:'.agents/outputs/railway-old-backup.tar.gz', sha:'1368c72ecfcb9bcb7d2686a86c19c68cbb5f8a38' },
  september: { ref:'9a109d782f6494511d5cb3f917ee0bd5b3cdc309', path:'.agents/outputs/bot-database-backup-2026-09-16/bot-database.sql.gz', sha:'b4e6716619829ac23bebabcc628edee3251fd408' },
};
const tables = ['GuildConfig','TicketOption','Ticket','PanelPreset','PublishedMsgData','ShopRole','CustomBanner','VipPlan','Partnership','GuildBadgeEmoji','Pet','FishingProfile','FishingCatch','FishingItem','UserProfile','UserPurchase','Interaction','TellonymProfile','Badge','UserBadge','CopaConfig','CopaMatch','CopaPrediction','CardBattleTeam'];
const ident = value => {
  if (!/^[a-zA-Z_][a-zA-Z_0-9]*$/.test(value)) throw new Error('Invalid identifier');
  return '"' + value + '"';
};
const snowflake = value => /^\d{17,20}$/.test(value || '');
const ids = value => String(value ?? '').split(/[,;\s]+/).filter(snowflake);
const norm = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();

async function download(source) {
  const response = await fetch(root + source.ref + '/' + source.path, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error('Backup download HTTP ' + response.status);
  const b = Buffer.from(await response.arrayBuffer());
  const hash = createHash('sha1').update('blob ' + b.length + '\0').update(b).digest('hex');
  if (hash !== source.sha) throw new Error('Backup checksum mismatch');
  return gunzipSync(b, { maxOutputLength: 32*1024*1024 });
}
export function parseCsv(text) {
  const rows = []; let row = [], val = '', quoted = false, inQuotes = false;
  const field = () => { row.push(val === '' && !quoted ? null : val); val = ''; quoted = false; };
  const finish = () => { field(); rows.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') { if (text[i+1] === '"') { val += '"'; i++; } else inQuotes = false; }
      else val += c;
    } else if (c === '"' && val === '') { quoted = true; inQuotes = true; }
    else if (c === ',') field();
    else if (c === '\n') finish();
    else if (c !== '\r') val += c;
  }
  if (inQuotes) throw new Error('Incomplete CSV quote');
  if (row.length || val || quoted) finish();
  const header = rows.shift() ?? [];
  return rows.filter(r=>r.some(v=>v!==null)).map(r=>{
    if (r.length!==header.length) throw new Error('CSV column count mismatch');
    return Object.fromEntries(header.map((h,i)=>[h,r[i]]));
  });
}
export function parseTarCsv(buffer) {
  const result = new Map();
  let longName = null;
  for (let i=0; i+512<=buffer.length;) {
    const header=buffer.subarray(i,i+512); if (header.every(x=>x===0)) break;
    const str=(a,b)=>header.subarray(a,b).toString('utf8').split('\0')[0];
    const length=parseInt(str(124,136).trim(),8);
    if (!Number.isSafeInteger(length)||length<0||i+512+length>buffer.length) throw new Error('Invalid TAR entry');
    const body=buffer.subarray(i+512,i+512+length), type=str(156,157);
    const name=longName || [str(345,500),str(0,100)].filter(Boolean).join('/');
    if (type==='L') longName=body.toString('utf8').split('\0')[0];
    else {
      longName=null;
      const m=name.match(/(?:^|\/)data\/([a-zA-Z0-9_]+)\.csv$/);
      if (m && tables.includes(m[1]) && (type==='0'||type==='')) result.set(m[1],parseCsv(body.toString('utf8')));
    }
    i+=512+Math.ceil(length/512)*512;
  }
  if (!result.has('GuildConfig')) throw new Error('August configuration missing');
  return result;
}
function unescapeCopy(s) {
  if (s==='\\N') return null;
  const escapes={b:'\b',f:'\f',n:'\n',r:'\r',t:'\t',v:'\v','\\':'\\'};
  return s.replace(/\\([0-7]{1,3}|x[0-9a-fA-F]{1,2}|.)/g,(_,c)=>
    /^[0-7]/.test(c)?String.fromCharCode(parseInt(c,8)):c.startsWith('x')&&c.length>1?String.fromCharCode(parseInt(c.slice(1),16)):(escapes[c]??c));
}
export function parseCopy(text) {
  const result = new Map();
  for (const m of text.matchAll(/^COPY public\."?([a-zA-Z0-9_]+)"? \((.*)\) FROM stdin;\r?\n([\s\S]*?)^\\\.\r?$/gm)) {
    if (!tables.includes(m[1])) continue;
    const cols=m[2].split(',').map(x=>x.trim().replaceAll('"',''));
    const lines=m[3].replace(/\r?\n$/,'');
    const rows=lines?lines.split(/\r?\n/).map(line=>{
      const values=line.split('\t').map(unescapeCopy);
      if(values.length!==cols.length)throw new Error('COPY column count mismatch in '+m[1]);
      return Object.fromEntries(cols.map((c,i)=>[c,values[i]]));
    }):[];
    result.set(m[1],rows);
  }
  if (!result.has('GuildConfig')) throw new Error('September configuration missing');
  return result;
}
async function discord(path) {
  const r=await fetch('https://discord.com/api/v10'+path,{headers:{Authorization:'Bot '+process.env.DISCORD_TOKEN},signal:AbortSignal.timeout(15000)});
  if (r.status===403||r.status===404) return null;
  if (!r.ok) throw new Error('Discord verification HTTP '+r.status);
  return r.json();
}
function merge(table,oldRows,newRows) {
  const map=new Map();
  for(const row of [...oldRows,...newRows]){
    const key=table==='GuildConfig'?row.guildId:(row.id??row.messageId??row.userId);
    if (key) map.set(key,{...map.get(key),...row});
  }
  return [...map.values()];
}
async function insert(tx,table,rows) {
  const fields=await tx.$queryRawUnsafe('SELECT column_name FROM information_schema.columns WHERE table_schema=$1 AND table_name=$2','public',table);
  const allowed=new Set(fields.map(x=>x.column_name));
  if(!allowed.size)throw new Error('Current table unavailable: '+table);
  const groups=new Map();
  for(const row of rows){
    const columns=Object.keys(row).filter(k=>allowed.has(k)).sort();
    const key=columns.join(',');
    if(!columns.length)continue;
    if(!groups.has(key))groups.set(key,{columns,rows:[]});
    groups.get(key).rows.push(Object.fromEntries(columns.map(k=>[k,row[k]])));
  }
  let imported=0;
  for(const group of groups.values()){
    const c=group.columns.map(ident).join(',');
    // PostgreSQL converts the original text fields using the current table's types.
    imported+=await tx.$executeRawUnsafe('INSERT INTO public.'+ident(table)+' ('+c+') SELECT '+c+' FROM jsonb_populate_recordset(NULL::public.'+ident(table)+', $1::jsonb) ON CONFLICT DO NOTHING',JSON.stringify(group.rows));
  }
  return imported;
}
async function main() {
  if(process.env.RECOVERY_MODE!=='true'){console.log('[RECOVERY] Not enabled');return;}
  if(!process.env.DISCORD_TOKEN)throw new Error('DISCORD_TOKEN is required for guild verification');
  await prisma.$executeRawUnsafe('CREATE SCHEMA IF NOT EXISTS substancy_recovery');
  await prisma.$executeRawUnsafe('CREATE TABLE IF NOT EXISTS substancy_recovery.completed (id text PRIMARY KEY, report jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now())');
  const existing=await prisma.$queryRawUnsafe("SELECT report FROM substancy_recovery.completed WHERE id='aug-sep-2026-v1'");
  if(existing.length){console.log('[RECOVERY] Already completed:',JSON.stringify(existing[0].report));return;}
  const schema=await prisma.$queryRawUnsafe("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'");
  if(!schema.length){
    execFileSync('npx',['prisma','db','push','--skip-generate'],{stdio:'inherit',timeout:120000});
  }else if(!schema.some(x=>x.table_name==='GuildConfig')){
    throw new Error('Existing database schema is not empty; refusing automatic recovery');
  }
  // No writes into a database that already has live configuration or data.
  const current=await prisma.$queryRawUnsafe('SELECT count(*)::int AS n FROM public."GuildConfig"');
  if(current[0].n!==0)throw new Error('GuildConfig already populated; refusing to overwrite');
  const [a,b]=await Promise.all([download(sources.august),download(sources.september)]);
  const aug=parseTarCsv(a),sep=parseCopy(b.toString('utf8'));
  const configs=merge('GuildConfig',aug.get('GuildConfig')??[],sep.get('GuildConfig')??[]);
  const verified=new Map(),report={source:'2026-08-19 + 2026-09-16',tables:{},guilds:[],missing:[],skippedTickets:0};
  for(const cfg of configs){
    if(!snowflake(cfg.guildId))continue;
    const guild=await discord('/guilds/'+cfg.guildId);
    if(!guild)continue;
    const channels=await discord('/guilds/'+cfg.guildId+'/channels'),roles=await discord('/guilds/'+cfg.guildId+'/roles');
    if(!Array.isArray(channels)||!Array.isArray(roles))throw new Error('Unable to verify existing Discord channels and roles');
    const channelIds=new Set(channels.map(x=>x.id)),roleIds=new Set(roles.map(x=>x.id));
    const summary={guildId:cfg.guildId,name:guild.name,validChannels:0,staleChannelFields:[],antiLinkRebuilt:false,roleExceptions:0};
    // Preserve real configuration IDs; report inaccessible or deleted channels instead of inventing them.
    for(const key of ['ticketChannel','ticketCategory','welcomeChannel','partnerChannel','antiLinkLogChannel','aiChannelId','tellonymChannel','instaChannel']){
      if(snowflake(cfg[key])){if(channelIds.has(cfg[key]))summary.validChannels++;else summary.staleChannelFields.push(key);}
    }
    // Recent chat explicitly requested general protection, active tickets and selected
    // partnership channel exceptions; existing role IDs are validated against Discord.
    if(norm(guild.name).includes('substancy') || cfg.guildId==='1502898258610225304'){
      const older=aug.get('GuildConfig')?.find(x=>x.guildId===cfg.guildId);
      const partnerCandidates=channels.filter(x=>[0,5].includes(x.type)&&/^(parceria|parcerias|partnership|partnerships)$/.test(norm(x.name)));
      const partner=[cfg.partnerChannel,older?.partnerChannel,partnerCandidates.length===1?partnerCandidates[0].id:null].find(id=>channelIds.has(id));
      if(partner){
        cfg.partnerChannel=partner;
        cfg.antiLinkAllowedChannels=[...new Set([...ids(cfg.antiLinkAllowedChannels).filter(id=>channelIds.has(id)),partner])].join(',');
        const knownRoles=roles.filter(r=>r.tags?.premium_subscriber!==undefined||['booster','boosters','server booster','permissao de imagem','permissao imagem','permissao de imagens'].includes(norm(r.name))).map(r=>r.id);
        cfg.antiLinkAllowedRoles=[...new Set([...ids(cfg.antiLinkAllowedRoles).filter(id=>roleIds.has(id)&&id!==cfg.guildId),...knownRoles])].join(',')||null;
        cfg.antiLinkEnabled='true';cfg.antiLinkTicketsOnly='true';cfg.antiLinkBlockDiscord='true';cfg.antiLinkBlockAll='true';
        summary.antiLinkRebuilt=true;summary.roleExceptions=ids(cfg.antiLinkAllowedRoles).length;
      }else report.missing.push('Canal de parcerias: selecionar manualmente antes de reconstruir modo geral');
      // Prefer the actual saved drop permissions if the role still exists.
      cfg.dropAllowedRoles=ids(cfg.dropAllowedRoles??older?.dropAllowedRoles).filter(id=>roleIds.has(id)&&id!==cfg.guildId).join(',')||null;
    }
    verified.set(cfg.guildId,{cfg,channelIds,roleIds});report.guilds.push(summary);
  }
  if(!verified.size)throw new Error('No backup guild matches the connected Discord bot');
  report.missing.push('Super Logs, Staff Panel, automações, horários, reações e preferências recentes ausentes nos backups: revisar no Discord.');
  await prisma.$transaction(async tx=>{
    await tx.$queryRawUnsafe('SELECT pg_advisory_xact_lock(261208)::text');
    const marker=await tx.$queryRawUnsafe("SELECT id FROM substancy_recovery.completed WHERE id='aug-sep-2026-v1'");
    if(marker.length)return;
    const rows=await tx.$queryRawUnsafe('SELECT count(*)::int AS n FROM public."GuildConfig"');
    if(rows[0].n!==0)throw new Error('Database already configured');
    for(const table of tables){
      let records=table==='GuildConfig'?[...verified.values()].map(x=>x.cfg):merge(table,aug.get(table)??[],sep.get(table)??[]);
      records=records.filter(row=>!row.guildId||verified.has(row.guildId));
      if(table==='Ticket'){
        records=records.filter(row=>{
          if(['open','closing'].includes(String(row.status).toLowerCase())&&!verified.get(row.guildId)?.channelIds.has(row.channelId)){report.skippedTickets++;return false;}return true;
        });
      }
      // Old moderation locks and expired VIP grants are not replayed; no Discord mutation.
      if(!records.length){report.tables[table]=0;continue;}
      report.tables[table]=await insert(tx,table,records);
    }
    await tx.$executeRawUnsafe("INSERT INTO substancy_recovery.completed (id,report) VALUES ('aug-sep-2026-v1',$1::jsonb)",JSON.stringify(report));
  },{timeout:120000,maxWait:10000});
  console.log('[RECOVERY] COMPLETED',JSON.stringify(report));
}
if(process.argv[1]?.endsWith('recover-substancy.js')){
  main().catch(e=>{console.error('[RECOVERY] Failed safely:',e?.code??e?.name, String(e.message).replace(/postgres(?:ql)?:\/\/\S+/g,'[redacted]').split('\n')[0]);process.exitCode=1;}).finally(()=>prisma.$disconnect());
}
