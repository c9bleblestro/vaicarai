import test from 'node:test';
import assert from 'node:assert/strict';
import {detectBlocked,isActiveTicketChannel,ticketChannelIds,strictPolicy} from '../src/utils/antiLinkCore.js';
const gid='111111111111111111',ch='222222222222222222',parent='333333333333333333';
const strict=strictPolicy();
const msg=(content='',extra={})=>({guildId:gid,channelId:ch,channel:{id:ch,type:0},author:{id:'member',bot:false},content,...extra});
test('strict blocks links despite unselected partnership channel, category/domain exceptions and staff permissions',()=>{
 const cfg={...strict,antiLinkAllowedChannels:parent,partnerChannel:ch,antiLinkAllowedCategories:parent,antiLinkAllowedDomains:'youtube.com',antiLinkAllowedRoles:'role'};
 for(const text of ['https://example.com','<https://example.com/a>','discord.gg/test','discord.com/invite/test','discord[.]gg/test','hxxps://example.com','dis\u200bcord.gg/test','www.example.com','https://youtube.com/x','[clique](https://example.org)','https://example.invalid','https://127.0.0.1','foo.com.br','https://user@example.com/path','example . com','discord ponto gg/test'])assert.ok(detectBlocked(msg(text,{channel:{id:ch,type:0,parentId:parent},member:{roles:{cache:new Set(['other'])}}}),cfg,{staff:true}),text);
});
test('GIF embeds and uploads are blocked; native stickers and normal photos are allowed',()=>{
 assert.equal(detectBlocked(msg('',{attachments:new Map([['a',{name:'meme.GIF',contentType:'image/gif'}]])}),strict)?.category,'GIF');
 assert.equal(detectBlocked(msg('',{embeds:[{type:'gifv',video:{url:'https://media.tenor.com/a.mp4'}}]}),strict)?.category,'GIF');
 for(const cfg of [strict,{antiLinkEnabled:true,antiLinkBlockAll:true},{antiLinkEnabled:true,antiLinkBlockDiscord:true}]){
  for(const format of [1,2,3,4]){
   const stickers=new Map([['s',{format,name:'figurinha'}]]);
   assert.equal(detectBlocked(msg('',{stickers}),cfg),null);
   assert.equal(detectBlocked(msg('Oi!',{stickers}),cfg),null);
   assert.ok(detectBlocked(msg('discord.gg/test',{stickers}),cfg));
  }
 }
 assert.equal(detectBlocked(msg('',{attachments:new Map([['a',{name:'photo.png',contentType:'image/png',url:'https://cdn.discordapp.com/x.png'}]])}),strict),null);
 for(const text of ['Oi, tudo bem?','meu email é user@example.com','arquivo.png','bot.js'])assert.equal(detectBlocked(msg(text),strict),null);
});
test('custom mode respects exceptions without substring spoofing',()=>{
 const cfg={antiLinkEnabled:true,antiLinkBlockAll:true,antiLinkAllowedDomains:'example.com'};
 assert.equal(detectBlocked(msg('https://sub.example.com/a'),cfg),null);
 assert.ok(detectBlocked(msg('https://example.com.evil.net'),cfg));
 assert.ok(detectBlocked(msg('https://example.com@evil.net'),cfg));
 assert.equal(detectBlocked(msg('https://evil.net'),{...cfg,antiLinkAllowedChannels:ch}),null);
 assert.equal(detectBlocked(msg('discord.gg/x'),{antiLinkEnabled:true,antiLinkBlockDiscord:true})?.category,'convite Discord');
 assert.equal(detectBlocked(msg('https://notdiscord.gg/x'),{antiLinkEnabled:true,antiLinkBlockDiscord:true}),null);
});
test('active ticket belongs to same server and exact channel; real ticket threads included',()=>{
 for(const status of ['open','closing'])assert.equal(isActiveTicketChannel({guildId:gid,channelId:ch,status},gid,ch),true);
 for(const ticket of [null,{guildId:gid,channelId:ch,status:'closed'},{guildId:'another',channelId:ch,status:'open'},{guildId:gid,channelId:parent,status:'open'}])assert.equal(isActiveTicketChannel(ticket,gid,ch),false);
 assert.deepEqual(ticketChannelIds(msg('',{channel:{id:ch,type:11,parentId:parent}})),[ch,parent]);
 assert.deepEqual(ticketChannelIds(msg('',{channel:{id:ch,type:0,parentId:parent}})),[ch]);
});
test('disabled mode and automated bot messages are ignored',()=>{
 assert.equal(detectBlocked(msg('https://example.com'),{...strict,antiLinkEnabled:false}),null);
 assert.equal(detectBlocked(msg('https://example.com',{author:{bot:true}}),strict),null);
});

test('configured roles allow ordinary links and GIFs, not Discord invites',()=>{
 for(const cfg of [{...strict,antiLinkAllowedRoles:'booster,image,'+gid},{antiLinkEnabled:true,antiLinkBlockAll:true,antiLinkAllowedRoles:'booster,image,'+gid}]){
  for(const role of ['booster','image','other']){
   const member={roles:{cache:new Set([gid,role])}};
   for(const message of [msg('https://tenor.com/view/test',{member}),msg('https://example.com',{member}),msg('',{member,attachments:new Map([['a',{name:'meme.gif',contentType:'image/gif'}]])}),msg('',{member,embeds:[{type:'gifv',video:{url:'https://media.tenor.com/a.mp4'}}]})]){
    if(role==='other')assert.ok(detectBlocked(message,cfg));
    else assert.equal(detectBlocked(message,cfg),null);
   }
  }
 }
});

test('invite blocking takes priority over GIFs and exempt roles',()=>{
 const member={roles:{cache:new Set([gid,'booster'])}};
 for(const cfg of [{...strict,antiLinkAllowedRoles:'booster'},{antiLinkEnabled:true,antiLinkBlockAll:true,antiLinkAllowedRoles:'booster'},{antiLinkEnabled:true,antiLinkBlockDiscord:true,antiLinkAllowedRoles:'booster',antiLinkAllowedDomains:'discord.gg'}]){
  for(const content of ['discord.gg/test','https://discord.com/invite/test','https://discordapp.com/invite/test','discord[.]gg/test','discord://invite/test','https://tenor.com/view/test discord.gg/test','[clique](https://discord.gg/test)']){
   assert.equal(detectBlocked(msg(content,{member}),cfg)?.category,'convite Discord',content);
  }
  assert.equal(detectBlocked(msg('discord.gg/test',{member,attachments:new Map([['a',{name:'meme.gif',contentType:'image/gif'}]])}),cfg)?.category,'convite Discord');
  assert.equal(detectBlocked(msg('https://discord.com/channels/123/456',{member}),cfg),null);
 }
 assert.equal(detectBlocked(msg('discord.gg/test',{member}),{antiLinkEnabled:true,antiLinkBlockDiscord:false,antiLinkAllowedRoles:'booster'}),null);
});

test('explicit channel exception applies to all members in both modes and does not exempt other channels',()=>{
 const outside='444444444444444444';
 for(const cfg of [{...strict,antiLinkAllowedChannels:ch},{antiLinkEnabled:true,antiLinkBlockAll:true,antiLinkAllowedChannels:ch}]){
  for(const content of ['discord.gg/test','https://example.com','https://tenor.com/view/test']){
   assert.equal(detectBlocked(msg(content),cfg),null);
   assert.equal(detectBlocked(msg(content,{channelId:outside,channel:{id:outside,type:0}}),cfg)?.category,content.startsWith('discord.gg')?'convite Discord':content.includes('tenor')?'GIF':'link');
   assert.equal(detectBlocked(msg(content,{channelId:outside,channel:{id:outside,type:11,parentId:ch}}),cfg),null);
  }
  assert.equal(detectBlocked(msg('',{attachments:new Map([['a',{name:'meme.gif',contentType:'image/gif'}]])}),cfg),null);
  assert.equal(detectBlocked(msg('discord.gg/test'),{...cfg,antiLinkAllowedChannels:null})?.category,'convite Discord');
 }
});
