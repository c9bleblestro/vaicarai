import test from 'node:test';import assert from 'node:assert/strict';import {configOf,enabledEvent,excluded,sourceIds,changed,safeContent,groups,mergeIds,clean} from '../src/utils/superLogsCore.js';
test('opt in and per-event switches',()=>{assert.equal(enabledEvent(configOf(),'messages','delete'),false);const c=configOf({enabled:true,categories:{messages:{events:['edit']}}});assert.equal(enabledEvent(c,'messages','edit'),true);assert.equal(enabledEvent(c,'messages','delete'),false);assert.equal(enabledEvent(c,'fake','edit'),false);});
test('category, forum thread, roles and bot exceptions',()=>{const c=configOf({exceptions:{channels:['cat'],roles:['r']}});assert.equal(excluded(c,{channelIds:sourceIds({id:'thread',parentId:'forum',parent:{parentId:'cat'}})}),true);assert.equal(excluded(c,{roleIds:['r']}),true);assert.equal(excluded(c,{bot:true}),true);});
test('content opt-in only, never private or partial',()=>{const c=configOf({content:true});assert.match(safeContent({content:'secret'},c,false),/não armazenado/);assert.match(safeContent({content:'secret',partial:true},c,true),/indisponível/);assert.equal(safeContent({content:'oi'},c,true),'oi');assert.equal(clean('mail a@b.com'),'mail [e-mail redigido]');});
test('changes and batching isolate guilds/categories',()=>{assert.deepEqual(changed({name:'A'},{name:'B'},[['name','Nome']]),[['Nome','A → B']]);assert.equal(groups([{guildId:'a',category:'roles'},{guildId:'b',category:'roles'},{guildId:'a',category:'roles'}]).length,2);assert.deepEqual(mergeIds([],['123456789012345678','bad']),['123456789012345678']);});

import {titleFor,displayDetails,permissionChanges,permissionNames,formatDetails,auditTitle,configField,DELIVERY} from '../src/utils/superLogsLanguage.js';
test('Portuguese presentation of old SQL records, amounts and states',()=>{
 const r={category:'economy',event:'balance',title:'Movimentação de saldo',details:[['balance','1000 → 1500'],['bank','0 → 20']]};
 assert.deepEqual(displayDetails(r),[['Saldo na carteira','1.000 coins → 1.500 coins'],['Saldo no banco','0 coins → 20 coins']]);
 assert.match(formatDetails(r).join('\n'),/Antes: 1\.000 coins\nAgora: 1\.500 coins/);
 assert.equal(titleFor({category:'tickets',event:'update',title:'Ticket · alteração',details:[['status','open → closed']]}),'Ticket encerrado');
 assert.deepEqual(displayDetails({details:[['claimedBy','— → 123456789012345678'],['status','open → closed']]}),[['Atendente responsável','Não definido → <@123456789012345678>'],['Situação do ticket','Aberto → Encerrado']]);
});
test('permission labels, audit actions and configuration fields',()=>{
 assert.deepEqual(permissionChanges('1024','3072'),[['Permissões concedidas','Enviar mensagens']]);
 assert.deepEqual(permissionChanges('3072','1024'),[['Permissões retiradas','Enviar mensagens']]);
 assert.equal(permissionNames('8'),'Administrador');
 assert.equal(auditTitle('MemberBanAdd'),'Auditoria do Discord — Membro banido');
 assert.equal(configField('antiLinkAllowedCategories'),'Anti-Link — categorias permitidas');
 assert.equal(DELIVERY.failed,'Falha no envio');
 assert.deepEqual(displayDetails({details:[['Conteúdo','balance → open'],['Motivo','warn']]}),[['Conteúdo','balance → open'],['Motivo','warn']]);
});
