import test from 'node:test';
import assert from 'node:assert/strict';
import { MessageFlags } from 'discord.js';
import rpc from '../src/commands/general/rpc.js';
import { buildRpcPanel,buildRpcModal,openRpcPanel,handleRpcPanel } from '../src/utils/rpcPanel.js';

const owner='123456789012345678';
const base={owner,nonce:'a123',avatar:'https://cdn.discordapp.com/embed/avatars/0.png',available:true,connected:false,active:false,saved:false,dirty:false,notice:'',error:'',confirm:false,draft:{name:'',type:0,details:'',state:'',image:'',clock:true}};
function elements(payload){return payload.components[0].toJSON().components.flatMap(c=>c.components||[c]);}
function find(payload,op){return elements(payload).find(c=>c.custom_id?.endsWith(':'+op));}
test('one slash command without subcommands',()=>{
  const json=rpc.data.toJSON();
  assert.equal(json.name,'rpc');assert.equal(json.options.length,0);
});
test('V2 editor serializes with no accent bar and controls reflect readiness',()=>{
  const payload=buildRpcPanel(base);
  assert.equal(payload.flags,MessageFlags.IsComponentsV2);
  assert.equal(payload.components[0].toJSON().accent_color,undefined);
  assert.equal(find(payload,'type').options.length,4);
  assert.equal(find(payload,'save').disabled,true);
  assert.equal(find(payload,'start').disabled,true);
  const ready=buildRpcPanel({...base,connected:true,dirty:true,draft:{...base.draft,name:'Demo'}});
  assert.equal(find(ready,'start').disabled,false);
  assert.equal(find(ready,'save').disabled,false);
  const frozen=buildRpcPanel({...base,active:true,connected:true});
  assert.equal(find(frozen,'text').disabled,true);
  assert.equal(find(frozen,'type').disabled,true);
  assert.equal(find(frozen,'stop').disabled,false);
});
test('native forms retain saved values and clear optional fields',()=>{
  const s={...base,draft:{...base.draft,name:'Demo',details:'Primeira linha',image:'logo'}};
  const form=buildRpcModal(s,'text').toJSON();
  assert.equal(form.components.length,3);
  assert.equal(form.components[0].components[0].value,'Demo');
  assert.equal(form.components[1].components[0].required,false);
  assert.equal(buildRpcModal(s,'image').toJSON().components[0].components[0].value,'logo');
});
test('closed beta permits drafting but never publishing, rejects another user and expired panels',async()=>{
  const prev=process.env.RPC_ENABLED;process.env.RPC_ENABLED='false';
  try{
    let current;
    await openRpcPanel({user:{id:owner,displayAvatarURL:()=>base.avatar},deferReply:async o=>assert.equal(o.flags,MessageFlags.Ephemeral),editReply:async p=>{current=p;}},'Modo local');
    const customId=find(current,'type').custom_id;
    const mock=(extra={})=>({customId,user:{id:owner},isButton:()=>false,isModalSubmit:()=>false,isStringSelectMenu:()=>true,deferUpdate:async()=>{},editReply:async p=>{current=p;},reply:async p=>p,...extra});
    const denied=await handleRpcPanel(mock({user:{id:'123456789012345679'}}));
    assert.match(denied.content,/privado/);
    const expired=await handleRpcPanel(mock({customId:'rpcstudio:'+owner+':invalid:type'}));
    assert.match(expired.content,/expirado/);
    await handleRpcPanel(mock({values:['2']}));
    assert.equal(find(current,'type').options.find(o=>o.default).value,'2');
    assert.equal(find(current,'start').disabled,true);
    assert.equal(find(current,'save').disabled,true);
  }finally{if(prev===undefined)delete process.env.RPC_ENABLED;else process.env.RPC_ENABLED=prev;}
});
