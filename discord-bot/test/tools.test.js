import test from 'node:test';
import assert from 'node:assert/strict';
import {calculate,inspectLink,parseTimestamp,basicTool,sniff,TOOLS,processMedia} from '../src/utils/toolsCore.js';
import cmd,{toolsPanel} from '../src/commands/general/tools.js';
test('Tools catalog and Discord panel serialize',()=>{
 assert.equal(new Set(TOOLS.map(t=>t[0])).size,TOOLS.length);
 assert.equal(cmd.data.toJSON().name,'tools');
 assert.ok(toolsPanel('123456789012345678').components[0].toJSON().components.length>3);
 for(const category of new Set(TOOLS.map(t=>t[2])))assert.ok(toolsPanel('123456789012345678',category).components[0].toJSON());
});
test('Safe local calculator, static link analysis, date validation and text tools',()=>{
 assert.equal(calculate('(10+2)*3'),36);assert.equal(calculate('2^3^2'),512);
 assert.throws(()=>calculate('process.exit()'));assert.throws(()=>calculate('1/0'));
 assert.ok(inspectLink('http://user@example.com').flags.length>=2);
 assert.throws(()=>inspectLink('file:///etc/passwd'));
 assert.throws(()=>parseTimestamp('2026-02-30 10:00'));
 assert.equal(parseTimestamp('2026-12-20 20:00'),Date.parse('2026-12-20T23:00:00Z')/1000);
 assert.equal(basicTool('base64','oi').text,'b2k=');
 assert.equal(sniff(Buffer.from('https://bad.example/playlist')),null);
});
test('Local QR generation and hash',async()=>{
 const qr=await processMedia('qrcode',null,'','https://example.com');assert.equal(sniff(qr.buffer),'png');
 const sha=await processMedia('hash',null,'','abc');assert.equal(sha.text,'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('Media transforms and PDF generation with mocked Discord attachment',async()=>{
 const qr=await processMedia('qrcode',null,'','https://example.com');
 const old=globalThis.fetch;
 globalThis.fetch=async()=>new Response(qr.buffer,{status:200});
 const attachment={url:'https://cdn.discordapp.com/attachments/123/456/input.png',size:qr.buffer.length};
 try{
  const jpg=await processMedia('converter',attachment,'jpg');assert.equal(sniff(jpg.buffer),'jpg');
  const sticker=await processMedia('figurinha',attachment);assert.equal(sniff(sticker.buffer),'png');
  const pdf=await processMedia('pdf',attachment);assert.equal(sniff(pdf.buffer),'pdf');
  const palette=await processMedia('cor',attachment);assert.ok(palette.colors.length>=1);
 }finally{globalThis.fetch=old;}
});

import {buildToolModal,toolFormSpec,readToolModal} from '../src/utils/toolsForms.js';
import {handleToolsInteraction} from '../src/commands/general/tools.js';

test('Every tool can be executed from its own panel with no additional command',()=>{
 const owner='123456789012345678';
 for(const [id,,category] of TOOLS){
  const panel=toolsPanel(owner,category,id).components[0].toJSON();
  assert.ok(panel.components.some(c=>c.components?.some(b=>b.custom_id==='tools:run:'+owner+':'+id)),id);
  const spec=toolFormSpec(id),modal=buildToolModal(owner,id);
  if(id==='favoritos'){assert.equal(modal,null);continue;}
  assert.ok(spec.length>0,id);
  const data=modal.toJSON();assert.equal(data.custom_id,'tools:submit:'+owner+':'+id);assert.ok(data.components.length<=5);
  if(spec.some(f=>f.type==='file'))assert.ok(data.components.some(c=>c.component.type===19),id);
 }
});
test('Uploaded files, text, format and user resolve from modal fields',()=>{
 const file={url:'https://cdn.discordapp.com/attachments/1/2/image.png',size:20};
 const fields={getUploadedFiles:()=>({first:()=>file}),getStringSelectValues:()=>['webp'],getTextInputValue:key=>key==='texto2'?'novo':'antigo',getSelectedUsers:()=>({first:()=>({id:'123'})})};
 assert.deepEqual(readToolModal('converter',fields),{attachment:file,input:'',arg:'webp',target:null});
 assert.equal(readToolModal('comparar',fields).input,'antigo|||novo');
 assert.equal(readToolModal('permissoes',fields).target.id,'123');
});
test('Panel run opens modal, submit executes, and foreign users cannot use controls',async()=>{
 const owner='123456789012345678';
 const calls=[];
 const common={customId:'tools:run:'+owner+':calcular',user:{id:owner},isButton:()=>true,isModalSubmit:()=>false,showModal:async m=>calls.push(m.toJSON()),reply:async p=>calls.push(p)};
 await handleToolsInteraction(common);assert.equal(calls[0].custom_id,'tools:submit:'+owner+':calcular');
 await handleToolsInteraction({...common,user:{id:'other'}});assert.equal(calls[1].flags,64);
 await handleToolsInteraction({...common,customId:'tools:submit:'+owner+':calcular',isButton:()=>false,isModalSubmit:()=>true,fields:{getTextInputValue:()=>'(10+2)*3'},deferReply:async p=>calls.push(p),editReply:async p=>calls.push(p)});
 assert.equal(calls.at(-1).embeds[0].toJSON().description,'36');
 assert.equal(calls.at(-1).components[0].toJSON().components.length,2);
});
