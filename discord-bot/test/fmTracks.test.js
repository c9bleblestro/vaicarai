import { resolveFmLink } from '../src/utils/fmLinks.js';
import { lookupCatalog, spotifyReferences } from '../src/utils/fmCatalog.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveFmTrack, matchCatalog, rankCandidates, safeArtworkUrl, candidateScore } from '../src/utils/fmTracks.js';
import { validQuery, validTrackUrl, trackPlatform, extractorFailure, fmSourceError } from '../src/utils/fmAudio.js';
const sc='https://soundcloud.com/the-weeknd/die-for-you';
const yt='https://www.youtube.com/watch?v=abcdefghijk';
const sp='https://open.spotify.com/track/1234567890123456789012';
const song={title:'Die For You',uploader:'The Weeknd',duration:'4:20',durationSeconds:260,thumbnail:'https://i1.sndcdn.com/artworks-test-large.jpg',url:sc};
const album={trackName:'Die For You',artistName:'The Weeknd',collectionName:'Starboy',artworkUrl100:'https://is1-ssl.mzstatic.com/image/thumb/test/100x100bb.jpg'};
const other={...album,artistName:'Other Singer',collectionName:'Wrong Album'};
test('links individuais e fontes permitidas; nunca usa uma URL arbitrária',()=>{
  for(const url of [sc,yt,'https://youtu.be/abcdefghijk','https://music.youtube.com/watch?v=abcdefghijk'])assert.equal(validTrackUrl(url),true);
  assert.equal(trackPlatform(sp),'spotify');assert.equal(validTrackUrl(sp),false);
  assert.equal(validQuery(sp),true);assert.equal(validQuery('Die For You The Weeknd'),true);
  for(const url of ['https://youtube.com.evil.invalid/watch?v=abcdefghijk','https://open.spotify.com/playlist/1234567890123456789012','https://youtube.com/playlist?list=abc','https://soundcloud.com/user/sets/playlist','https://127.0.0.1/a','text https://evil.invalid'])assert.equal(validQuery(url),false);
  assert.equal(safeArtworkUrl('http://example.invalid/image.jpg'),null);
});
test('capa real só corresponde à faixa e artista, sem usar capa aleatória',()=>{
  assert.equal(matchCatalog([other,album],song),album);
  assert.equal(matchCatalog([other],song),null);
  assert.equal(matchCatalog([album],{...song,title:'Die For You Remix'}),null);
  assert.equal(rankCandidates('Die For You The Weeknd',[{...song,title:'Die For You remix'},{...song,title:'Die For You',uploader:'Other Singer'},song])[0],song);
});
test('link direto permanece na fonte solicitada, álbum aparece em alta resolução',async()=>{
  const calls=[];
  const result=await resolveFmTrack(yt,{inspect:async url=>{calls.push(url);return {...song,url:yt};},search:async()=>{throw new Error('não deve pesquisar');},catalog:async()=>[other,album]});
  assert.deepEqual(calls,[yt]);
  assert.equal(result.url,yt);assert.equal(result.platform,'youtube');
  assert.equal(result.album,'Starboy');assert.match(result.artwork,/600x600bb/);
});
test('Spotify resolve por título e artista sem fingir que reproduz o Spotify',async()=>{
  const calls=[];
  const result=await resolveFmTrack(sp,{spotify:async()=>({title:'Die For You',artist:'The Weeknd',artwork:'https://i.scdn.co/image/test'}),search:async q=>{calls.push(q);return [{...song,title:'Die For You Remix'},song];},inspect:async url=>{assert.equal(url,sc);return song;},catalog:async()=>[album]});
  assert.deepEqual(calls,['The Weeknd - Die For You']);assert.equal(result.platform,'soundcloud');
  assert.equal(result.artwork,'https://i.scdn.co/image/test');assert.equal(result.album,'Starboy');
});
test('pesquisa não aceita remix por engano e conserva imagem da faixa sem capa confirmada',async()=>{
  const result=await resolveFmTrack('Die For You The Weeknd',{search:async()=>[song],inspect:async()=>song,catalog:async()=>[other]});
  assert.equal(result.album,null);assert.match(result.artwork,/-t500x500/);
  await assert.rejects(resolveFmTrack('Die For You The Weeknd',{search:async()=>[{...song,title:'Die For You Remix'}],inspect:async()=>({...song,title:'Die For You Remix'}),catalog:async()=>[]}),/Não encontrei/);
  await assert.rejects(resolveFmTrack(yt,{inspect:async()=>{throw new Error('bloqueado');},search:async()=>[song],youtube:async()=>{throw new Error('sem metadata');}}),/indisponível/);
});

test('falha técnica não é confundida com música indisponível',()=>{
  assert.equal(extractorFailure({code:'ENOENT'}),'EXTRACTOR_MISSING');
  assert.equal(extractorFailure({stderr:'ERROR: Sign in to confirm you are not a bot'}),'SOURCE_RESTRICTED');
  assert.equal(extractorFailure({killed:true}),'SOURCE_TIMEOUT');
  assert.equal(extractorFailure({stderr:'Requested format is not available'}),'FORMAT_UNAVAILABLE');
});
test('YouTube indisponível: identifica faixa e tenta publicação correspondente, sem ocultar a troca',async()=>{
  const calls=[];
  const result=await resolveFmTrack(yt,{inspect:async url=>{calls.push(url);if(url===yt)throw fmSourceError('SOURCE_RESTRICTED');return song;},
    youtube:async()=>({title:'Die For You (Official Audio)',artist:'The Weeknd - Topic'}),search:async q=>{assert.equal(q,'Die For You The Weeknd');return [song];},catalog:async()=>[album]});
  assert.deepEqual(calls,[yt,sc]);assert.equal(result.sourceFallback,true);assert.equal(result.requestedPlatform,'youtube');
  assert.equal(result.platform,'soundcloud');assert.equal(result.album,'Starboy');
});
test('não troca por faixa diferente e não tenta contornar ausência do extrator',async()=>{
  await assert.rejects(resolveFmTrack(yt,{inspect:async()=>{throw fmSourceError('EXTRACTOR_MISSING');},youtube:async()=>{throw Error('não deve consultar');}}),e=>e.code==='EXTRACTOR_MISSING');
  await assert.rejects(resolveFmTrack(yt,{inspect:async()=>{throw fmSourceError('SOURCE_RESTRICTED');},youtube:async()=>({title:'Die For You',artist:'The Weeknd'}),search:async()=>[{...song,title:'Die For You Remix'}]}),e=>e.code==='SOURCE_RESTRICTED');
});
test('busca não desiste quando o primeiro candidato não está disponível',async()=>{
  const second={...song,url:'https://soundcloud.com/artist/second'};
  const result=await resolveFmTrack('Die For You The Weeknd',{search:async()=>[song,second],inspect:async url=>{if(url===sc)throw fmSourceError('SOURCE_UNAVAILABLE');return second;},catalog:async()=>[album]});
  assert.equal(result.url,second.url);
});

test('pesquisa independente encontra mesmo quando play-dl falha e não para no primeiro resultado',async()=>{
  const found={...song,url:'https://soundcloud.com/artista/faixa'};
  const calls=[];
  const result=await resolveFmTrack('Die For You The Weeknd',{
    search:async()=>{throw new Error('play-dl indisponível');},
    discover:async(q,p,n)=>{calls.push([p,n]);return p==='soundcloud'?[found]:[];},
    inspect:async()=>found,catalog:async()=>[album]
  });
  assert.equal(result.url,found.url);
  assert.deepEqual(calls,[['youtube',15],['soundcloud',15]]);
});
test('nome parcial e erro de digitação recebem opções verificadas',async()=>{
  assert.ok(candidateScore('die for yuo the weeknd',song)>0);
  assert.ok(candidateScore('die for you',song)>0);
  assert.ok(candidateScore('die for you', {...song,title:'Die For You Remix'})<0);
  await assert.rejects(resolveFmTrack('Die For Yu The Weeknd',{search:async()=>[song],inspect:async()=>song,discover:async()=>[],catalog:async()=>[]}),e=>e.code==='FM_CHOOSE_TRACK'&&e.suggestions[0].url===sc);
});
test('título de vídeo com artista não exige que o nome do canal seja o artista',async()=>{
  const result=await resolveFmTrack(yt,{inspect:async url=>{if(url===yt)throw fmSourceError('SOURCE_RESTRICTED');return song;},
    youtube:async()=>({title:'The Weeknd - Die For You (Official Music Video)',artist:'Canal de Música'}),
    search:async q=>{assert.equal(q,'The Weeknd - Die For You');return [song];},catalog:async()=>[album]});
  assert.equal(result.sourceFallback,true);assert.equal(result.url,sc);
});
test('busca ambígua não escolhe cantor sem autorização',async()=>{
  const alternate={...song,uploader:'Outra cantora',url:'https://soundcloud.com/outra/die-for-you'};
  await assert.rejects(resolveFmTrack('Die For You',{search:async()=>[song,alternate],inspect:async url=>url===sc?song:alternate,discover:async()=>[],catalog:async()=>[]}),e=>e.code==='FM_CHOOSE_TRACK'&&e.suggestions.length===2);
});
test('menu de seleção serializa opções reais e mantém a ação separada',async()=>{
  const {buildTrackChoicePayload}=await import('../src/commands/general/fm.js');
  const p=buildTrackChoicePayload('id',[{...song,platform:'soundcloud'}]);
  const menu=p.components[0].toJSON().components[0];
  assert.equal(menu.custom_id,'fm:choose:id');
  assert.equal(menu.options[0].label,'Die For You');
  assert.match(menu.options[0].description,/The Weeknd/);
});

test('links regionais, URI, embeds, Shorts, música e links longos do Discord',async()=>{
  const id=sp.split('/').at(-1);
  for(const value of ['<'+sp+'?si=xyz>',sp.replace('/track/','/intl-pt/track/'),sp.replace('/track/','/embed/track/'),'spotify:track:'+id]){
    assert.equal(validQuery(value),true);
    assert.equal(await resolveFmLink(value),sp);
  }
  for(const value of ['https://music.youtube.com/watch?v=abcdefghijk&list=RD1','https://youtu.be/abcdefghijk?si=abc','https://m.youtube.com/shorts/abcdefghijk','https://www.youtube.com/embed/abcdefghijk',yt+'&list='+'b'.repeat(350)]){
    assert.equal(validQuery(value),true);
    assert.equal(await resolveFmLink(value),yt);
  }
  for(const link of ['https://open.spotify.com/intl-pt/album/1234567890123456789012','https://open.spotify.com.evil.invalid/track/1234567890123456789012','spotify:playlist:1234567890123456789012','https://user@youtu.be/abcdefghijk','https://youtube.com/playlist?list=x','https://youtu.be/abcdefghijk/wrong','q'.repeat(251)])assert.equal(validQuery(link),false);
});
test('links curtos só seguem redirecionamentos conhecidos da própria plataforma',async()=>{
  const short='https://spotify.link/abc123';
  const redirect=location=>new Response(null,{status:302,headers:{location}});
  assert.equal(await resolveFmLink(short,async()=>redirect(sp+'?si=123')),sp);
  assert.equal(await resolveFmLink('https://on.soundcloud.com/12345',async()=>redirect(sc)),sc);
  let calls=0;
  for(const target of ['https://127.0.0.1/','https://example.invalid/path',yt,short]){
    await assert.rejects(resolveFmLink(short,async(url,opts)=>{calls++;assert.equal(opts.redirect,'manual');assert.equal(url,short);return redirect(target);}),/link curto/);
  }
  assert.equal(calls,4);
});
test('nome prioriza consulta de catálogo e YouTube, sem pesquisar no SoundCloud quando há correspondência',async()=>{
  const calls=[];
  const result=await resolveFmTrack('Die For You The Weeknd',{
    lookup:async()=>{calls.push('spotify');return [{title:song.title,artist:song.uploader,spotify:sp}];},
    discover:async(q,p)=>{calls.push(p);return [{...song,url:yt}];},
    inspect:async url=>({...song,url}),catalog:async()=>[],
    search:async()=>{calls.push('soundcloud');return [song];}
  });
  assert.deepEqual(calls.sort(),['spotify','youtube']);
  assert.equal(result.url,yt);assert.equal(result.spotifyUrl,sp);
});
test('Spotify regional usa YouTube primeiro e conserva a referência no servidor correto',async()=>{
  const calls=[];
  const result=await resolveFmTrack(sp.replace('/track','/intl-pt/track'),{
    guildId:'test-guild',lookup:async()=>[],spotify:async url=>{calls.push(url);return {title:song.title,artist:song.uploader};},
    discover:async(q,p)=>{calls.push(p);return [{...song,url:yt}];},inspect:async url=>({...song,url}),catalog:async()=>[]
  });
  assert.deepEqual(calls,[sp,'youtube']);
  assert.equal(result.requestedPlatform,'spotify');assert.equal(result.platform,'youtube');
  assert.equal(spotifyReferences('test-guild')[0].spotify,sp);assert.deepEqual(spotifyReferences('other-guild'),[]);
});
test('se o Spotify não informa artista, a pessoa escolhe a versão confirmada',async()=>{
  await assert.rejects(resolveFmTrack(sp,{lookup:async()=>[],spotify:async()=>({title:song.title}),search:async()=>[song],inspect:async()=>song,catalog:async()=>[]}),
    e=>e.code==='FM_CHOOSE_TRACK'&&e.suggestions[0].url===sc&&e.suggestions[0].spotifyRequest===sp);
});
test('falha no catálogo e restrição no YouTube preservam a opção SoundCloud',async()=>{
  const calls=[];
  const result=await resolveFmTrack('Die For You The Weeknd',{
    lookup:async()=>{throw Error('indisponível');},
    discover:async(q,p)=>{calls.push(p);return p==='youtube'?[{...song,url:yt}]:[];},
    inspect:async url=>{if(url===yt)throw fmSourceError('SOURCE_RESTRICTED');return song;},
    search:async()=>[song],catalog:async()=>[]
  });
  assert.equal(result.url,sc);assert.deepEqual(calls,['youtube']); // play-dl já resolveu, sem uma segunda busca redundante.
});
test('catálogo opcional aceita só links de faixas e ignora resultados sem identificação',async()=>{
  const previous=process.env.MUSICFETCH_TOKEN;
  try{
    process.env.MUSICFETCH_TOKEN='test-only';
    const item={name:song.title,artists:[{name:song.uploader}],services:{spotify:{link:sp},youtube:{link:yt}}};
    const request=async(url,options)=>{
      assert.equal(url.hostname,'api.musicfetch.io');
      assert.equal(options.redirect,'error');
      return Response.json({result:url.pathname==='/url'?item:{tracks:[item,{name:'Inválido'}]}});
    };
    for(const input of [sp,song.title]){
      assert.deepEqual(await lookupCatalog(input,request),[{title:song.title,artist:song.uploader,spotify:sp,youtube:yt}]);
    }
  }finally{
    if(previous==null)delete process.env.MUSICFETCH_TOKEN;else process.env.MUSICFETCH_TOKEN=previous;
  }
});
test('se o áudio não iniciar aceita só alternativa compatível e nunca repete o YouTube',async()=>{
  const {alternativeForFailedTrack}=await import('../src/utils/fmTracks.js');
  const input={...song,url:yt,platform:'youtube'};
  const result=await alternativeForFailedTrack(input,{discover:async()=>[],search:async()=>[song],inspect:async()=>song});
  assert.equal(result.platform,'soundcloud');assert.equal(result.sourceFallback,true);
  assert.equal(await alternativeForFailedTrack(result),null);
  await assert.rejects(alternativeForFailedTrack(input,{discover:async()=>[],search:async()=>[{...song,title:'Die For You Remix'}],inspect:async()=>song}));
});
test('origem da faixa é explícita e duração do campo suporta compartilhamentos longos',async()=>{
  const {fmSourceLabel,createFmRequestItem}=await import('../src/utils/communityRadio.js');
  const {buildRequestModal}=await import('../src/commands/general/fm.js');
  const req=await createFmRequestItem({query:sp,userId:'a',name:'A',guildId:'server'},async(q,opts)=>{
    assert.equal(q,sp);assert.equal(opts.guildId,'server');
    return {...song,platform:'youtube',url:yt,requestedPlatform:'spotify',spotifyUrl:sp,sourceFallback:true};
  });
  assert.equal(fmSourceLabel(req.track),'Pedido do Spotify · áudio via YouTube');
  assert.equal(req.track.spotifyUrl,sp);
  assert.equal(buildRequestModal().toJSON().components[0].components[0].max_length,2048);
});


