package com.substancy.sound;
import android.content.ComponentName;
import android.content.SharedPreferences;
import android.media.MediaMetadata;
import android.media.session.MediaController;
import android.media.session.MediaSessionManager;
import android.media.session.PlaybackState;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.service.notification.NotificationListenerService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;
public class SpotifyCollector extends NotificationListenerService {
 private ScheduledExecutorService worker;private SharedPreferences prefs;
 private String key="",lastToken="";private long started=0,heard=0,lastTick=0,lastPosition=-1,lastHeartbeat=0;
 private boolean sent=false,wasPlaying=false;
 @Override public void onListenerConnected(){super.onListenerConnected();prefs=getSharedPreferences("sound",MODE_PRIVATE);if(worker!=null)worker.shutdownNow();worker=Executors.newSingleThreadScheduledExecutor();worker.scheduleWithFixedDelay(()->{try{tick();}catch(Exception e){status("Falha de comunicação: "+(e.getMessage()==null?"tente novamente":e.getMessage()));}},0,5,TimeUnit.SECONDS);}
 private void status(String s){if(prefs!=null)prefs.edit().putString("status",s).apply();}
 private void reset(){key="";started=0;heard=0;lastTick=0;lastPosition=-1;lastHeartbeat=0;sent=false;wasPlaying=false;}
 private void clear(String token)throws Exception{if(wasPlaying){SoundApi.request(token,"clear-now",new JSONObject());wasPlaying=false;}lastTick=0;}
 private void tick()throws Exception{
  String token=prefs.getString("token","");
  if(!token.equals(lastToken)){reset();lastToken=token;}
  if(token.isEmpty())return;
  MediaSessionManager manager=getSystemService(MediaSessionManager.class);
  MediaController mc=null;for(MediaController x:manager.getActiveSessions(new ComponentName(this,SpotifyCollector.class)))if("com.spotify.music".equals(x.getPackageName())){mc=x;break;}
  if(mc==null){clear(token);status("Spotify não está tocando.");return;}
  MediaMetadata m=mc.getMetadata();PlaybackState state=mc.getPlaybackState();
  if(m==null||state==null||state.getState()!=PlaybackState.STATE_PLAYING){clear(token);status("Spotify pausado ou aguardando música.");return;}
  String name=m.getString(MediaMetadata.METADATA_KEY_TITLE),artist=m.getString(MediaMetadata.METADATA_KEY_ARTIST),album=m.getString(MediaMetadata.METADATA_KEY_ALBUM);
  if(name==null||name.trim().isEmpty()||artist==null||artist.trim().isEmpty()){clear(token);status("Spotify não forneceu título e artista.");return;}
  if(album==null)album="";
  long now=SystemClock.elapsedRealtime(),duration=m.getLong(MediaMetadata.METADATA_KEY_DURATION),pos=state.getPosition();if(pos<0)pos=0;
  long updated=state.getLastPositionUpdateTime();if(updated>0&&now>=updated)pos+=Math.round((now-updated)*state.getPlaybackSpeed());if(duration>0)pos=Math.min(pos,duration);
  String id=m.getString(MediaMetadata.METADATA_KEY_MEDIA_ID);String next=(id==null?"":id)+"|"+name+"|"+artist;
  boolean repeat=next.equals(key)&&duration>0&&lastPosition>duration-15000&&pos<10000&&lastPosition-pos>15000;
  if(!next.equals(key)||repeat){reset();key=next;started=Math.max(1,System.currentTimeMillis()/1000-Math.min(pos,86400000)/1000);}
  if(lastTick>0&&wasPlaying){long elapsed=now-lastTick,advance=pos-lastPosition;if(elapsed>0&&elapsed<=20000&&advance>=Math.max(1,elapsed/3)&&advance<=elapsed+5000)heard+=Math.min(elapsed,advance);}
  lastTick=now;lastPosition=pos;
  if(!wasPlaying||now-lastHeartbeat>=15000){SoundApi.request(token,"submit-listens",SoundApi.payload("playing_now",name,artist,album,started));lastHeartbeat=now;wasPlaying=true;}
  long threshold=duration>0?Math.min(240000,duration/2):240000;
  if(!sent&&threshold>=15000&&heard>=threshold){SoundApi.request(token,"submit-listens",SoundApi.payload("single",name,artist,album,started));sent=true;}
  status("Capturando: "+name+" — "+artist+"\n"+(sent?"Reprodução registrada no Sound.":"Música atual enviada; aguardando tempo mínimo de audição."));
 }
 @Override public void onListenerDisconnected(){if(worker!=null)worker.shutdownNow();worker=null;status("Acesso à mídia desconectado.");super.onListenerDisconnected();}
 @Override public void onDestroy(){if(worker!=null)worker.shutdownNow();super.onDestroy();}
}
