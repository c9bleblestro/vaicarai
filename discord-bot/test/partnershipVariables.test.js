import test from 'node:test';
import assert from 'node:assert/strict';
import {renderPartnerText,buildPartnershipPost,buildPartnerConfigPayload} from '../src/utils/partnershipPanels.js';
import {MessageFlags,ComponentType} from 'discord.js';

const ctx={promoterId:'150000000000000001',promoterUsername:'promoter_name',representativeId:'150000000000000002',representativeUsername:'rep_name',partnershipCount:12,rank:3,guildId:'150000000000000003',guildName:'Servidor parceiro',defaultText:'padrão'};
const pairs={promoter:'<@'+ctx.promoterId+'>','promoter.id':ctx.promoterId,'promoter.username':ctx.promoterUsername,rep:'<@'+ctx.representativeId+'>','rep.id':ctx.representativeId,'rep.username':ctx.representativeUsername,promoterPartnership:'12',rank:'3',guild:'Servidor parceiro',null:'',default:'padrão'};
for(const [key,expected] of Object.entries(pairs)){
 test('supports both formats: '+key,()=>{
  assert.equal(renderPartnerText('{'+key+'}',ctx),expected);
  assert.equal(renderPartnerText('$'+'{'+key+'}',ctx),expected);
 });
}
test('mixed format, unknown codes, and missing representative',()=>{
 assert.equal(renderPartnerText('{promoter} | $'+'{rank} | {rep} | {unknown}',{...ctx,representativeId:null}),'<@'+ctx.promoterId+'> | 3 |  | {unknown}');
 assert.equal(renderPartnerText('{rep.id} {rep.username}',{}),' ');
 assert.equal(renderPartnerText('{promoter.username}',{promoterUsername:'{rank}',rank:5}),'{rank}');
});
test('public post renders variables and retains the custom-only V2 format',()=>{
 const post=buildPartnershipPost({...ctx,cfg:{partnerMessage:'Obrigado {promoter}! $'+'{promoterPartnership} / {guild}',partnerDescription:'não publicar',partnerFooter:'não publicar'},inviteCode:'example'});
 const json=post.components.map(c=>c.toJSON());
 assert.equal(post.flags,MessageFlags.IsComponentsV2);
 assert.equal(json[0].components[0].content,'Obrigado <@'+ctx.promoterId+'>! 12 / Servidor parceiro');
 assert.equal(json[0].components.length,1);
 assert.equal(json[0].accent_color,undefined);
 assert.ok(!JSON.stringify(json).includes('não publicar'));
});
test('variable guide is accessible in advanced settings',()=>{
 const json=buildPartnerConfigPayload({}).components.map(c=>c.toJSON());
 const nodes=json.flatMap(c=>c.components??[]).flatMap(c=>c.components??[]);
 assert.ok(nodes.some(c=>c.type===ComponentType.StringSelect&&c.options.some(o=>o.value==='variaveis')));
});
