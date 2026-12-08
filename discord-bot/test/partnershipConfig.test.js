import test from 'node:test';
import assert from 'node:assert/strict';
import {ComponentType,PermissionFlagsBits as P, PermissionsBitField,MessageFlags} from 'discord.js';
import {buildPartnerConfigPayload} from '../src/utils/partnershipPanels.js';
import {partnerRoleError,normalizePartnerNumber,validPartnerChannel} from '../src/utils/partnershipConfig.js';
const a='150000000000000001',b='150000000000000002',c='150000000000000003',d='150000000000000004';
const flatten=nodes=>nodes.flatMap(n=>[n,...flatten(n.components??[])]);
test('partnership config uses native channel and three native role selectors, including saved selections',()=>{
 const p=buildPartnerConfigPayload({partnerChannel:a,partnerResponsibleRole:b,partnerPingRole:c,partnerRole:d,antiLinkEnabled:true});
 const nodes=flatten(p.components.map(x=>x.toJSON()));
 const selects=nodes.filter(x=>[ComponentType.RoleSelect,ComponentType.ChannelSelect].includes(x.type));
 assert.equal(selects.length,4);
 assert.deepEqual(selects.map(x=>x.default_values?.[0]?.id),[a,b,c,d]);
 assert.ok(selects.slice(1).every(x=>x.min_values===0&&x.max_values===1));
 assert.ok(nodes.some(x=>x.custom_id==='pcfg_pick_links'));
 assert.equal(p.flags,MessageFlags.IsComponentsV2);
 assert.deepEqual(p.allowedMentions,{parse:[]});
});
test('empty config has no fabricated defaults and valid V2 controls',()=>{
 const nodes=flatten(buildPartnerConfigPayload({}).components.map(x=>x.toJSON()));
 assert.equal(nodes.filter(x=>x.type===ComponentType.RoleSelect).length,3);
 assert.ok(!nodes.some(x=>x.default_values?.length));
});
test('reject privileged or unassignable automated reward roles',()=>{
 const guild={id:a,ownerId:b,members:{me:{permissions:new PermissionsBitField(P.ManageRoles)}}};
 const member={id:b,roles:{highest:{comparePositionTo:()=>1}}};
 const role={id:c,guild,managed:false,editable:true,permissions:new PermissionsBitField([])};
 assert.equal(partnerRoleError(role,guild,member,'cargo_parceiro'),null);
 assert.ok(partnerRoleError({...role,permissions:new PermissionsBitField(P.Administrator)},guild,member,'cargo_parceiro'));
 assert.ok(partnerRoleError({...role,editable:false},guild,member,'cargo_parceiro'));
 assert.ok(partnerRoleError({...role,id:a},guild,member,'cargo_resp'));
 assert.ok(partnerRoleError({...role,managed:true},guild,member,'cargo_ping'));
});
test('number validation and channel permission check',()=>{
 assert.equal(normalizePartnerNumber('100'),100);
 assert.equal(normalizePartnerNumber('0'),0);
 for(const n of ['-1','1.5','abc','2147483648',''])assert.equal(normalizePartnerNumber(n),null);
 const guild={id:a,members:{me:{}}};
 const channel={guildId:a,type:0,permissionsFor:()=>new PermissionsBitField([P.ViewChannel,P.SendMessages,P.EmbedLinks])};
 assert.equal(validPartnerChannel(channel,guild),true);
 assert.equal(validPartnerChannel({...channel,type:2},guild),false);
 assert.equal(validPartnerChannel({...channel,permissionsFor:()=>new PermissionsBitField(P.ViewChannel)},guild),false);
});
