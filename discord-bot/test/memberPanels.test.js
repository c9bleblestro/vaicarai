import assert from 'node:assert/strict';
import test from 'node:test';
import {createCanvas,loadImage} from '@napi-rs/canvas';
import {AttachmentBuilder,MessageFlags} from 'discord.js';
import wallet,{walletPayload} from '../src/commands/economia/pf.js';
import profile,{profileRefreshRow} from '../src/commands/general/perfil.js';
import {walletSummary,drawWalletView} from '../src/utils/walletView.js';
import {handleProfileStudio} from '../src/utils/profileStudio.js';
import {walletDetails} from '../src/utils/memberPanels.js';
import {WALLET_BACKGROUNDS} from '../src/utils/shopData.js';
import {rewardStatus} from '../src/utils/economyProgress.js';

const id='123456789012345678';
const button=customId=>({customId,user:{id},guildId:'456',isButton:()=>true,reply:v=>v,update:v=>v});
const controls=row=>row.toJSON().components.map(c=>c.custom_id);

test('comandos e nomes antigos continuam disponíveis com opções facultativas',()=>{
  assert.equal(wallet.name,'pf');
  assert.ok(wallet.aliases.includes('carteira'));
  assert.equal(wallet.data.toJSON().name,'carteira');
  assert.equal(profile.name,'perfil');
  for(const [cmd,key] of [[wallet,'privado'],[profile,'membro']]){
    const option=cmd.data.toJSON().options.find(o=>o.name===key);
    assert.ok(option&&!option.required);
  }
});

test('valores sem cadastro, saldo grande e percentual sem divisão por zero',()=>{
  assert.deepEqual(walletSummary(),{cash:'0',saved:'0',total:'0',share:null});
  assert.deepEqual(walletSummary(12450,48700),{cash:'12.450',saved:'48.700',total:'61.150',share:80});
  assert.equal(walletSummary(1000000000,500).total,'1.000.000.500');
  assert.equal(walletSummary(-2,4).share,null);
  assert.equal(walletSummary(0,20).share,100);
});

test('detalhes mostram horário relativo e não disparam menções',()=>{
  const eco=Object.freeze({balance:3000,bank:9000,lastDaily:new Date(),dailyStreak:1});
  const p=walletDetails(eco);
  assert.match(p.content,/12\.000 coins/);
  assert.match(p.content,/Diária\*\* · <t:\d+:R>/);
  assert.match(p.content,/1 dia\n/);
  assert.deepEqual(p.allowedMentions.parse,[]);
  assert.doesNotMatch(walletDetails(null).content,/NaN|Infinity|undefined/);
});

test('formato V2 e IDs de atualização são preservados, visitante não recebe controles privados',()=>{
  const file=new AttachmentBuilder(Buffer.from('png'),{name:'carteira.png'}).setDescription('Resumo');
  const own=walletPayload(file,id,true),visitor=walletPayload(file,id,false);
  assert.equal(own.flags,MessageFlags.IsComponentsV2);
  assert.equal(own.components[0].toJSON().components[0].items[0].media.url,'attachment://carteira.png');
  assert.deepEqual(controls(own.components[1]),['wallet_menu']);
  assert.deepEqual(controls(own.components.at(-1)),['wallet_refresh:'+id,'profile_studio:walletInfo:'+id,'profile_studio:myProfile']);
  assert.equal(visitor.components.length,2);
  assert.deepEqual(controls(visitor.components.at(-1)),['wallet_refresh:'+id,'profile_studio:myProfile']);
  assert.deepEqual(controls(profileRefreshRow(id)),['profile_refresh:'+id,'profile_studio:profileInfo:'+id,'profile_studio:myWallet']);
});

test('consultas de terceiros e restauração de outro perfil são bloqueadas antes de qualquer leitura',async()=>{
  for(const action of ['walletInfo','confirmReset','signature']){
    const res=await handleProfileStudio(button('profile_studio:'+action+':111'));
    assert.equal(res.flags,MessageFlags.Ephemeral);
    assert.ok(res.content);
  }
});

test('restaurar exige um segundo clique e oferece cancelamento sem gravar dados',async()=>{
  const p=await handleProfileStudio(button('profile_studio:reset:'+id));
  assert.deepEqual(controls(p.components[0]),['profile_studio:cancelReset:'+id,'profile_studio:confirmReset:'+id]);
});

test('carteira mantém dimensões, aplica fundo do catálogo e tolera avatar indisponível',async t=>{
  const sample=createCanvas(10,10),ctx=sample.getContext('2d');
  ctx.fillStyle='#ee1188';ctx.fillRect(0,0,10,10);
  const url=WALLET_BACKGROUNDS[0].url;
  const requests=[];
  t.mock.method(globalThis,'fetch',async u=>{
    requests.push(String(u));
    if(String(u)!==url)throw Error('offline');
    return new Response(sample.toBuffer('image/png'));
  });
  const data={username:'Nome longo '.repeat(8),avatarUrl:'https://cdn.discordapp.com/avatars/example.png',balance:1234567890,bank:123456789,cardPanelColor:'#fff8ec',dashboard:{status:rewardStatus(),streak:0,workXp:999}};
  const fallback=await drawWalletView({...data,walletBg:'https://example.org/invalid'});
  const preset=await drawWalletView({...data,walletBg:url});
  const img=await loadImage(preset);
  assert.deepEqual([img.width,img.height],[900,760]);
  assert.ok(!fallback.equals(preset));
  assert.deepEqual(requests,[data.avatarUrl,data.avatarUrl,url]);
});
