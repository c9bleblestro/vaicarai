import test from 'node:test';
import assert from 'node:assert/strict';
import { GatewayIntentBits, IntentsBitField, PermissionsBitField, PermissionFlagsBits as P, MessageFlags } from 'discord.js';
import prisma from '../src/database/client.js';
import { settings, tagResult, statusResult, matchesStatus, eligibility, configurationIssue } from '../src/utils/promotionCore.js';
import { publicPromotionPanel, adminPromotionPanel, handlePromotionInteraction } from '../src/utils/promotionPanel.js';
import { checkMember, roleIssue } from '../src/utils/promotionService.js';

const gid='123456789012345678', uid='123456789012345679', rid='123456789012345680', mid='123456789012345681', cid='123456789012345682';
const identity=(g=gid,enabled=true,tag='SUB')=>({primary_guild:{identity_guild_id:g,identity_enabled:enabled,tag}});
const presence=(state,status='online')=>({status,activities:state==null?[]:[{type:4,state}]});
test('TAG must be visible, from correct server, and match configured text',()=>{
  assert.equal(tagResult(identity(),gid,'SUB'),true);
  assert.equal(tagResult(identity('other'),gid,'SUB'),false);
  assert.equal(tagResult(identity(gid,false),gid),false);
  assert.equal(tagResult(identity(),gid,'WRNG'),false);
  assert.equal(tagResult({primary_guild:null},gid),false);
  assert.equal(tagResult({},gid),null);
  assert.equal(tagResult(null,gid),null);
});
test('invite matching rejects lookalike hosts, longer codes and embedded links',()=>{
  const wanted='discord.gg/SubStancy';
  for(const actual of ['Junte-se! discord.gg/SubStancy','https://discord.com/invite/SubStancy','discord.gg/SubStancy/']) assert.equal(matchesStatus(actual,wanted),true,actual);
  for(const actual of ['discord.gg/SubStancy2','discord.gg/substancy','https://fake-discord.gg/SubStancy','https://example.org/discord.gg/SubStancy','discord.gg/SubStancy.evil','discord.gg/SubStancy/other']) assert.equal(matchesStatus(actual,wanted),false,actual);
  assert.equal(matchesStatus('amo SUB!','sub'),true);
  assert.equal(matchesStatus('submarine','sub'),false);
  assert.equal(matchesStatus('a.b','a.b'),true);
  assert.equal(matchesStatus('acb','a.b'),false);
});
test('offline status is unknown, and non-custom activity does not qualify',()=>{
  assert.equal(statusResult(presence('discord.gg/SubStancy','dnd'),'discord.gg/SubStancy'),true);
  assert.equal(statusResult(presence('','offline'),'x'),null);
  assert.equal(statusResult(null,'x'),null);
  assert.equal(statusResult(presence(null),'x'),false);
  assert.equal(statusResult({status:'online',activities:[{type:0,state:'abc'}]},'abc'),false);
});
test('tri-state eligibility for all four modes',()=>{
  assert.equal(eligibility('either',true,null),true);
  assert.equal(eligibility('either',false,null),null);
  assert.equal(eligibility('either',false,false),false);
  assert.equal(eligibility('both',true,null),null);
  assert.equal(eligibility('both',false,null),false);
  assert.equal(eligibility('both',true,true),true);
  assert.equal(eligibility('tag',false,true),false);
  assert.equal(eligibility('status',true,false),false);
});
const intents=new IntentsBitField([GatewayIntentBits.GuildPresences]);
const guild={id:gid,client:{options:{intents},user:{id:'bot'}}};
const complete=settings({enabled:true,mode:'either',roleId:rid,tag:'SUB',statusText:'discord.gg/SubStancy'});
test('real V2 builders serialize for mobile panel/editor, including styles, images, preview',()=>{
  const cfg={...complete,banner:'https://example.com/banner.png',thumbnail:'https://example.com/thumb.png',color:'#314152',verifyStyle:'success'};
  for(const x of [publicPromotionPanel(guild,cfg),publicPromotionPanel(guild,cfg,{preview:true}),adminPromotionPanel(guild,{settings:cfg,messageId:mid,channelId:cid})]){
    assert.equal(x.flags,MessageFlags.IsComponentsV2);
    const json=x.components.map(c=>c.toJSON());
    assert.equal(json[0].type,17);
    assert.equal(json[0].accent_color,0x314152);
    assert(x.allowedMentions.parse.length===0);
  }
  const bytes=Buffer.from('image');
  const media=publicPromotionPanel(guild,cfg,{media:{bannerBytes:bytes,bannerName:'b.png',thumbnailBytes:bytes,thumbnailName:'t.png'}});
  assert.equal(media.files.length,2);assert(media.components[0].toJSON().components.some(c=>c.type===12&&c.items[0].media.url==='attachment://b.png'));
  const preview=publicPromotionPanel(guild,cfg,{preview:true}).components[0].toJSON();
  const controls=preview.components.find(c=>c.type===1).components;
  assert(controls.every(b=>b.disabled));
  assert.equal(configurationIssue(cfg,false)?.includes('Presence Intent'),true);
  assert.equal(configurationIssue({...cfg,mode:'tag'},false),null);
});
test('all five customization modals serialize and unauthorized admin controls are denied',async()=>{
  const original=prisma.promotionPanel.findUnique;
  prisma.promotionPanel.findUnique=async()=>({guildId:gid,settings:complete});
  try{
    for(const action of ['rules','appearance','media','upload','buttons']){
      let modal;
      await handlePromotionInteraction({guildId:gid,guild,customId:'promo:'+action,memberPermissions:{has:()=>true},isButton:()=>true,showModal:async m=>{modal=m.toJSON();}});
      assert.equal(modal.custom_id,'promo:modal:'+action);
      assert(modal.components.length<=5);
    }
    let denied;
    await handlePromotionInteraction({guildId:gid,customId:'promo:publish',memberPermissions:{has:()=>false},reply:async p=>{denied=p;}});
    assert.match(denied.content,/administradores/);
    assert.equal(denied.flags,MessageFlags.Ephemeral);
  }finally{prisma.promotionPanel.findUnique=original;}
});
test('role assignment, unknown-presence preservation, removal, pre-existing role safety, exit',async()=>{
  let cfg={...complete,mode:'status'}, entry=null, currentPresence=presence('discord.gg/SubStancy'), currentTag=identity(), grants=0, revokes=0;
  const roles=new Map(), localGuild={...guild,client:{...guild.client,rest:{get:async()=>currentTag}},members:{me:{permissions:new PermissionsBitField(P.ManageRoles)}},presences:{cache:new Map()}};
  const role={id:rid,guild:localGuild,managed:false,editable:true,permissions:new PermissionsBitField(P.AttachFiles)};
  localGuild.roles={cache:new Map([[rid,role]]),fetch:async id=>id===rid?role:null};
  const member={id:uid,user:{bot:false},roles:{cache:roles,add:async r=>{grants++;roles.set(r.id,r);},remove:async r=>{revokes++;roles.delete(typeof r==='string'?r:r.id);}}};
  localGuild.members.fetch=async()=>member;
  assert.equal(roleIssue(localGuild,role),null);
  assert.match(roleIssue(localGuild,{...role,permissions:new PermissionsBitField(P.Administrator)}),/administrativas/);
  const panel=prisma.promotionPanel, enrollment=prisma.promotionEnrollment;
  const saved={panel:panel.findUnique,find:enrollment.findUnique,upsert:enrollment.upsert,update:enrollment.update,deleteMany:enrollment.deleteMany};
  panel.findUnique=async()=>({guildId:gid,settings:cfg,messageId:mid,channelId:cid});
  enrollment.findUnique=async()=>entry?{...entry}:null;
  enrollment.upsert=async ({create})=>(entry={...create,grantedRoleId:null});
  enrollment.update=async ({data})=>(entry={...entry,...data});
  enrollment.deleteMany=async()=>{entry=null;return {count:1};};
  const check=opts=>{localGuild.presences.cache.set(uid,currentPresence);return checkMember(localGuild,uid,opts);};
  try{
    assert.equal((await check({join:true})).outcome,'granted');assert.equal(entry.grantedRoleId,rid);assert.equal(grants,1);
    assert.equal((await check()).outcome,'already');assert.equal(grants,1);
    currentPresence=presence(null,'offline');assert.equal((await check()).outcome,'unknown');assert.equal(revokes,0);
    currentPresence=presence(null);assert.equal((await check()).outcome,'failed');assert.equal(revokes,1);assert.equal(entry.grantedRoleId,null);
    roles.set(rid,role);currentPresence=presence('discord.gg/SubStancy');assert.equal((await check()).outcome,'already');assert.equal(entry.grantedRoleId,null);
    currentPresence=presence(null);await check();assert.equal(revokes,1);assert(roles.has(rid));
    assert.equal((await check({leave:true})).outcome,'left');assert.equal(entry,null);assert(roles.has(rid));
    roles.delete(rid);cfg={...cfg,mode:'tag'};currentTag=identity();assert.equal((await check({join:true})).outcome,'granted');
    currentTag={};assert.equal((await check()).outcome,'unknown');assert.equal(revokes,1);
    assert.equal((await check({leave:true})).outcome,'left');assert.equal(entry,null);assert.equal(revokes,2);
  }finally{
    panel.findUnique=saved.panel;enrollment.findUnique=saved.find;enrollment.upsert=saved.upsert;enrollment.update=saved.update;enrollment.deleteMany=saved.deleteMany;
  }
});
test('publish pins one live V2 message, refresh edits it and stale buttons fail',async()=>{
  let record={guildId:gid,settings:complete,targetChannelId:cid,channelId:null,messageId:null};
  let sends=0,pins=0,edits=0;
  const msg={id:mid,channelId:cid,author:{id:'bot'},pinned:false,pin:async()=>{pins++;msg.pinned=true;},edit:async p=>{edits++;assert.equal(p.flags,MessageFlags.IsComponentsV2);}};
  const channel={id:cid,guildId:gid,type:0,isTextBased:()=>true,permissionsFor:()=>({has:()=>true}),send:async p=>{sends++;assert.equal(p.flags,MessageFlags.IsComponentsV2);return msg;},messages:{fetch:async()=>msg}};
  const g={...guild,channels:{cache:new Map([[cid,channel]])},members:{me:{permissions:new PermissionsBitField(P.ManageRoles)}}};
  g.roles={cache:new Map([[rid,{id:rid,guild:g,editable:true,managed:false,permissions:new PermissionsBitField(P.AttachFiles)}]])};
  const db=prisma.promotionPanel;
  const original={find:db.findUnique,upsert:db.upsert};
  db.findUnique=async ({select})=>select?.bannerBytes?null:{...record};
  db.upsert=async ({update})=>(record={...record,...update});
  const action=async customId=>{let result;await handlePromotionInteraction({guild:g,guildId:gid,client:g.client,customId,memberPermissions:{has:()=>true},deferUpdate:async()=>{},editReply:async p=>{result=p;}});return result;};
  try{
    await action('promo:publish');assert.equal(sends,1);assert.equal(pins,1);assert.equal(record.messageId,mid);
    await action('promo:publish');assert.equal(sends,1);assert.equal(edits,1);
    await action('promo:toggle');assert.equal(record.settings.enabled,false);assert.equal(edits,2);
    let response;
    await handlePromotionInteraction({guild:g,guildId:gid,channelId:cid,customId:'promo:verify',message:{id:'other'},deferReply:async()=>{},editReply:async p=>{response=p;}});
    assert.match(response,/substituído/);
  }finally{db.findUnique=original.find;db.upsert=original.upsert;}
});

test('public panel supports no accent color and empty copy/button labels',()=>{
  const cfg={...complete,color:'',title:'',description:'',footer:'',verifyLabel:'',helpLabel:'',leaveLabel:''};
  const out=publicPromotionPanel(guild,cfg);
  const json=out.components[0].toJSON();
  assert.equal(json.accent_color,undefined);
  const serialized=JSON.stringify(json);
  assert(!serialized.includes('Apoie nossa comunidade'));
  assert(!serialized.includes('Verificar meu perfil'));
  const row=json.components.find(c=>c.type===1);
  assert.equal(row.components.length,3);
  assert(row.components.every(b=>b.emoji&&!b.label));
});

test('public panel preserves Discord Markdown and decorative Unicode in custom copy',()=>{
  const cfg={...complete,title:'**URL** ・ _subtítulo_',description:'♡\n\n.o｡ **Apoie** nossa comunidade e *receba* benefícios.\n||texto oculto||',footer:'-# **rodapé**'};
  const json=publicPromotionPanel(guild,cfg).components[0].toJSON();
  const serialized=JSON.stringify(json);
  assert(serialized.includes('**URL** ・ _subtítulo_'));
  assert(serialized.includes('**Apoie** nossa comunidade e *receba* benefícios.'));
  assert(serialized.includes('||texto oculto||'));
  assert(serialized.includes('-# **rodapé**'));
});
