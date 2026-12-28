import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveRequestLink,validFmRequest,validTrackUrl} from '../src/utils/fmLinks.js';
import {spotifyEmbed} from '../src/utils/fmCatalog.js';
import {verifyYoutubeMedia,fmSourceError} from '../src/utils/fmAudio.js';
import {resolveFmTrack,alternativeForFailedTrack} from '../src/utils/fmTracks.js';
import {createFmRequestItem} from '../src/utils/communityRadio.js';
import {buildTrackChoicePayload} from '../src/commands/general/fm.js';

const id='4cOdK2wGLETKBW3PvgPWqT';
const sp='https://open.spotify.com/track/'+id;
const yt='https://www.youtube.com/watch?v=abcdefghijk';
const sc='https://soundcloud.com/forss/flickermood';
const song={title:'Flickermood',uploader:'Forss',duration:'3:33',durationSeconds:213,url:sc,platform:'soundcloud'};
const data={catalog:async()=>[],lookup:async()=>[],inspect:async url=>({...song,url}),search:async()=>[song]};

test('normaliza links compartilhados sem passar parâmetros ao extrator',async()=>{
  for(const [input,url] of [
    ['http://youtu.be/abcdefghijk?si=abc',yt],
    ['music.youtube.com/watch?v=abcdefghijk&list=RDabcdefghijk',yt],
    ['https://www.youtube.com/attribution_link?u=%2Fwatch%3Fv%3Dabcdefghijk',yt],
    ['m.soundcloud.com/forss/flickermood?utm_source=x',sc],
    ['https://w.soundcloud.com/player/?url='+encodeURIComponent(sc),sc],
    ['https://embed.spotify.com/?uri=spotify:track:'+id,sp],
  ])assert.equal((await resolveRequestLink(input)).url,url);
  for(const u of ['https://evil.invalid','https://open.spotify.com@evil.invalid/track/'+id,'https://w.soundcloud.com/player/?url=https://example.net','https://youtu.be:8080/abcdefghijk'])assert.equal(validFmRequest(u),false);
});
test('faixa do Spotify recupera artista e duração sem usar a prévia como áudio',async()=>{
  const entity={type:'track',id,title:'Flickermood',artists:[{name:'Forss'}],duration:213000,audioPreview:{url:'private'}};
  const page='<script id="__NEXT_DATA__" type="application/json">'+JSON.stringify({props:{pageProps:{state:{data:{entity}}}}})+'</script>';
  const info=await spotifyEmbed(sp,async url=>{
    assert.equal(url,'https://open.spotify.com/embed/track/'+id);
    return new Response(page);
  });
  assert.equal(info.artist,'Forss');
  assert.equal(info.seconds,213);
  assert.ok(!JSON.stringify(info).includes('private'));
});
test('álbuns, playlists e sets oferecem uma faixa por vez e não viram URLs de áudio',async()=>{
  for(const [query,platform,url] of [
    ['spotify:album:'+id,'spotify',sp],['https://open.spotify.com/playlist/'+id,'spotify',sp],
    ['https://music.youtube.com/playlist?list=PLabcdefghij','youtube',yt],
    ['https://soundcloud.com/forss/sets/test','soundcloud',sc],
  ]){
    assert.ok(validFmRequest(query));assert.equal(validTrackUrl(query),false);
    const collection=async()=>Array.from({length:30},(_,i)=>({...song,url,platform,title:'Faixa '+i}));
    await assert.rejects(createFmRequestItem({query,name:'user',userId:'u'},q=>resolveFmTrack(q,{collection,embed:collection})),e=>{
      assert.equal(e.collection,true);
      const payload=buildTrackChoicePayload('id',e.suggestions,true);
      const options=payload.components[0].toJSON().components[0].options;
      assert.equal(options.length,25);assert.equal(options[0].label,'Faixa 0');
      assert.match(options[0].description,new RegExp(platform,'i'));return true;
    });
  }
});
test('negação do CDN é detectada sem seguir redirecionamentos arbitrários',async()=>{
  let requests=0;
  const check=url=>verifyYoutubeMedia({url,protocol:'https'},async(u,opts)=>{
    requests++;assert.equal(opts.redirect,'manual');return new Response('',{status:403});
  });
  await check('https://example.net/');await check('https://a.googlevideo.com.example.com/audio');
  await assert.rejects(check('https://a.googlevideo.com/audio'),e=>e.code==='SOURCE_RESTRICTED');
  assert.equal(requests,1);
});
test('a busca não fica presa em um YouTube lento quando há alternativa exata', {timeout:3000},async()=>{
  const never=new Promise(()=>{});
  const result=await resolveFmTrack('Forss Flickermood',{...data,discover:async()=>never});
  assert.equal(result.url,sc);
});
test('SoundCloud sem artista no resultado inicial é conferido antes de tocar',async()=>{
  const result=await resolveFmTrack('Forss Flickermood',{...data,search:async()=>[],discover:async(q,p)=>p==='soundcloud'?[{...song,uploader:''}]:[]});
  assert.equal(result.url,sc);
});
test('não coloca mix, edit ou instrumental na fila quando o pedido foi pela original',async()=>{
  const versions=['Extendend Mix','Radio Edit','Instrumental','Bootleg','Remix'].map((v,i)=>({...song,title:'Forss Flickermood '+v,url:sc+i}));
  const result=await resolveFmTrack('Forss Flickermood',{...data,search:async()=>[...versions,song],inspect:async url=>{assert.equal(url,sc);return song;}});
  assert.equal(result.url,sc);
});
test('link do SoundCloud bloqueado pode ser atendido no YouTube com a fonte correta',async()=>{
  const deps={...data,inspect:async url=>{if(url===sc)throw fmSourceError('SOURCE_RESTRICTED');return {...song,url};},
    discover:async()=>[{...song,url:yt}],soundcloud:async()=>({title:song.title,artist:song.uploader})};
  const result=await resolveFmTrack(sc,deps);
  assert.equal(result.platform,'youtube');assert.equal(result.requestedPlatform,'soundcloud');
  assert.equal(result.sourceFallback,true);assert.equal(await alternativeForFailedTrack(result,deps),null);
});
test('o tempo de resposta da capa não bloqueia um áudio verificado',{timeout:1500},async()=>{
  const result=await resolveFmTrack(sc,{...data,catalog:()=>new Promise(()=>{})});
  assert.equal(result.url,sc);
});

test('Spotify compara as durações e prefere a gravação mais próxima',async()=>{
  const cut={...song,url:sc+'-corte',duration:'3:13',durationSeconds:193};
  const seen=[];
  const result=await resolveFmTrack(sp,{...data,
    spotify:async()=>({title:'Flickermood',artist:'Forss',seconds:213}),
    search:async q=>{assert.equal(q,'Forss - Flickermood');return [cut,song];},
    inspect:async url=>{seen.push(url);return url===sc?song:cut;}
  });
  assert.deepEqual(seen,[sc]);
  assert.equal(result.url,sc);
});
