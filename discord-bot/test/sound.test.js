import test from 'node:test';
import assert from 'node:assert/strict';
import {similarity,rankArtist,crowns,streak,releaseCover,parseListen,parseImport,presenceTrack,qualifyingDuration,spotifyCover,visibleSpotify} from '../src/utils/soundCore.js';
import {renderSound,animateSound} from '../src/utils/soundArt.js';
import command from '../src/commands/general/sound.js';
const artist=(name,plays)=>({name,plays});
test('similaridade normaliza nomes e não inventa sobreposição',()=>{
 const a=[artist('Música',100)],b=[artist(' música ',50)];
 assert.equal(similarity(a,b).score,100);
 assert.equal(similarity(a,[artist('Outro',80)]).score,0);
 assert.equal(similarity([],[]).score,0);
});
test('coroas não premiam empates',()=>{
 const members=[{userId:'a',artists:[artist('X',100),artist('Y',30)]},{userId:'b',artists:[artist('x',100),artist('Y',50)]}];
 assert.equal(crowns(members).get('x').tied,true);
 assert.equal(crowns(members).get('y').userId,'b');
 assert.deepEqual(rankArtist(members,'Y').map(x=>x.plays),[50,30]);
});
test('foguinho conta dias distintos no fuso de Brasília',()=>{
 const ts=x=>Date.parse(x)/1000;
 assert.equal(streak([ts('2026-12-10T21:00:00Z'),ts('2026-12-09T21:00:00Z'),ts('2026-12-09T23:00:00Z')],new Date('2026-12-11T12:00:00Z')),2);
});
test('capas só usam UUID do Cover Art Archive',()=>{
 assert.equal(releaseCover('https://evil.example/a.png'),null);
 assert.equal(releaseCover('19e4f6cc-ca0c-4897-8dfc-a36914b7f998'),'https://coverartarchive.org/release/19e4f6cc-ca0c-4897-8dfc-a36914b7f998/front-250');
});
test('entrada aceita apenas faixa válida e horário realista',()=>{
 const now=Date.parse('2026-12-11T12:00:00Z');const input={listened_at:now/1000,track_metadata:{track_name:'A',artist_name:'B'}};
 assert.equal(parseListen(input,{now}).name,'A');assert.equal(parseListen({...input,listened_at:now/1000+200},{now}),null);assert.equal(parseListen({...input,track_metadata:{}},{now}),null);
});
test('importa Spotify sem contabilizar pulos e reproduções curtas',()=>{
 const r={ts:'2025-01-01T12:00:00Z',master_metadata_track_name:'A',master_metadata_album_artist_name:'B',ms_played:120000};
 assert.equal(parseImport(r).source,'import');assert.equal(parseImport({...r,ms_played:1000}),null);assert.equal(parseImport({...r,skipped:true}),null);
});
test('atividade Spotify usa janela observável e não inventa reprodução',()=>{
 const now=Date.now(),p={activities:[{name:'Spotify',type:2,details:'Song',state:'Artist',timestamps:{start:new Date(now-10000),end:new Date(now+170000)},assets:{largeImage:'spotify:'+'a'.repeat(40),largeText:'Album'}}]};
 const t=presenceTrack(p,now);assert.equal(t.name,'Song');assert.equal(qualifyingDuration(t),90000);assert.equal(t.image,spotifyCover('a'.repeat(40)));assert.equal(presenceTrack({activities:[]}),null);
});
test('25 subcomandos próprios são válidos para registro Discord',()=>{
 const json=command.data.toJSON();assert.equal(json.name,'sound');assert.ok(json.options.length<=25);
 assert.ok(json.options.some(x=>x.name==='conectar'));assert.ok(json.options.some(x=>x.name==='soulmate'));
 assert.ok(!command.aliases.includes('fm'));assert.ok(!command.aliases.includes('wk'));
});
test('renderiza PNGs dinâmicos e GIF com dados reais do modelo, sem rede',async()=>{
 const model={title:'Tocando agora',subtitle:'Teste',kind:'now',rows:[{name:'Música A',artist:'Artista A',extra:'42 reproduções'}]};
 const a=await renderSound(model),b=await renderSound({...model,rows:[{name:'Música B',artist:'Artista A'}]});
 assert.equal(a.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.ok(!a.equals(b));
 const gif=await animateSound(model,'heart');assert.ok(gif.subarray(0,3).toString()==='GIF');
 for(const kind of ['mosaic','iceberg','receipt','list'])assert.equal((await renderSound({...model,kind,rows:Array.from({length:9},(_,i)=>artist('Artista '+i,100-i))})).subarray(0,8).toString('hex'),'89504e470d0a1a0a');
});

test('PostgreSQL: opt-in, token, deduplicação, rankings e exclusão',async()=>{
 if(!process.env.DATABASE_URL)return;
 const {link,getLink,issueToken,authenticate,saveListens,top,totalListens,unlink,revoke}=await import('../src/utils/soundDb.js');
 const guild='sound-test-'+Date.now(),user='test-member';
 try{
 await link(guild,user,'Sound test');
 const r=await getLink(guild,user),token=await issueToken(guild,user);
 assert.equal((await authenticate(token)).userId,user);
 const t={name:'Faixa',artist:'Artista',album:'Disco',image:null,source:'app',time:Math.floor(Date.now()/1000)-200};
 assert.equal(await saveListens(r,[t]),1);
 assert.equal(await saveListens(r,[t]),0);
 assert.equal(await saveListens(r,[{...t,source:'discord',time:t.time+30}]),0);
 assert.equal(await totalListens(r),1);
 assert.equal((await top(r,'artist','total'))[0].plays,1);
 assert.equal((await top(r,'track','total'))[0].name,'Faixa');
 assert.equal((await top(r,'album','total'))[0].name,'Disco');
 await revoke(guild,user);assert.equal(await authenticate(token),null);
 }finally{await unlink(guild,user);}
 assert.equal(await getLink(guild,user),null);
});

test('atividade visível é exibida sem depender de histórico ou timestamps, sem contabilizar scrobble',()=>{
 const p={activities:[{name:'Spotify',type:2,details:'Song',state:'Artist'}]};assert.equal(presenceTrack(p),null);assert.equal(visibleSpotify(p).name,'Song');assert.equal(visibleSpotify(p).playing,true);assert.equal(visibleSpotify({activities:[]}),null);
});

test('HTTP: coletor independente autentica, envia música atual, registra e limpa',async()=>{
 if(!process.env.DATABASE_URL)return;
 const {createServer}=await import('node:http');
 const {link,issueToken,unlink,getLink,totalListens,nowPlaying}=await import('../src/utils/soundDb.js');
 const {handleSoundHttp}=await import('../src/utils/soundWeb.js');
 const guild='sound-http-'+Date.now(),user='collector-test';
 const srv=createServer(async(req,res)=>{if(!await handleSoundHttp(req,res,new URL(req.url,'http://localhost'))){res.statusCode=404;res.end();}});
 await new Promise(resolve=>srv.listen(0,'127.0.0.1',resolve));
 try{
 await link(guild,user,'Collector test');const token=await issueToken(guild,user),r=await getLink(guild,user),base='http://127.0.0.1:'+srv.address().port;
 const call=(route,body,auth=token)=>fetch(base+route,{method:body?'POST':'GET',headers:{Authorization:'Token '+auth,'Content-Type':'application/json','X-Sound-Collector':'android'},...(body?{body:JSON.stringify(body)}:{})});
 assert.equal((await (await call('/1/validate-token')).json()).valid,true);
 assert.equal((await call('/1/collector-status',null,'bad')).status,401);
 const track={track_metadata:{track_name:'A',artist_name:'B',release_name:'C'}};
 assert.equal((await call('/1/submit-listens',{listen_type:'playing_now',payload:[track]})).status,200);
 assert.equal((await nowPlaying(r)).name,'A');
 assert.equal((await call('/1/submit-listens',{listen_type:'single',payload:[{...track,listened_at:Math.floor(Date.now()/1000)-90}]})).status,200);
 assert.equal(await totalListens(r),1);
 assert.equal((await call('/1/clear-now',{})).status,200);
 assert.equal((await nowPlaying(r)).playing,undefined);
 }finally{await unlink(guild,user);await new Promise(resolve=>srv.close(resolve));}
});

test('Sonosphere: verifica dono e leitura pública, sem enviar token para histórico',async()=>{
 const {verifySonosphere,mapNow,sonoImage}=await import('../src/utils/soundSonosphere.js');
 const calls=[];
 const v=await verifySonosphere('token-test-123',async(u,o)=>{calls.push({url:u.pathname,headers:o.headers});let d;
 if(u.pathname==='/1/validate-token')d={valid:true,user_name:'Example'};
 else if(u.pathname.endsWith('/listens'))d={payload:{listens:[{listened_at:1795219200,track_metadata:{track_name:'A',artist_name:'B'}}]}};
 else d={nowPlaying:{title:'Current',artist:'Artist',imageUrl:'https://sonosphere.fm/api/image/abcd'}};
 return new Response(JSON.stringify(d),{status:200});});
 assert.equal(v.name,'Example');assert.equal(v.now.name,'Current');assert.equal(v.tracks[0].source,'sonosphere');assert.equal(calls[0].headers.Authorization,'Token token-test-123');assert.equal(calls[1].headers.Authorization,undefined);assert.equal(calls[2].headers.Authorization,undefined);
 assert.equal(mapNow({nowPlaying:null}),null);assert.equal(sonoImage('https://evil.example/api/image/abcd'),null);
});

test('RPC: interpreta os campos originais do Gateway, inclusive assets e sync_id',async()=>{
 const {rawPresence,visibleSpotify,presenceTrack,rpcDiagnostic}=await import('../src/utils/soundCore.js');
 const now=Date.now(),guild={id:'guild'},data={user:{id:'member'},status:'online',activities:[{name:'Spotify',type:2,details:'Música',state:'Artista',sync_id:'track',timestamps:{start:now-20000,end:now+180000},assets:{large_text:'Álbum',large_image:'spotify:'+'b'.repeat(40)}}]};
 const p=rawPresence(data,guild),track=presenceTrack(p,now);
 assert.equal(track.album,'Álbum');assert.equal(track.image,'https://i.scdn.co/image/'+'b'.repeat(40));assert.equal(track.key.startsWith('track:'),true);assert.equal(rpcDiagnostic(p,now).activity,true);
 assert.equal(visibleSpotify(rawPresence({...data,activities:[]},guild),now),null);
 assert.equal(visibleSpotify(rawPresence({...data,activities:[{name:'Spotify',type:2,details:'Sem tempo',state:'Artista'}]},guild),now).name,'Sem tempo');
 assert.equal(presenceTrack(rawPresence({...data,activities:[{name:'Spotify',type:0,details:'Falso',state:'Artista'}]},guild),now),null);
});
