package com.substancy.sound;
import org.json.JSONObject;
import org.json.JSONArray;
import java.net.URL;
import javax.net.ssl.HttpsURLConnection;
import java.nio.charset.StandardCharsets;
import java.io.InputStream;
final class SoundApi {
 static final String ORIGIN="https://web-production-c3780bb2.up.railway.app";
 static JSONObject request(String token,String path,JSONObject data) throws Exception {
  if(!token.matches("[a-f0-9]{64}"))throw new Exception("Token inválido");
  HttpsURLConnection c=(HttpsURLConnection)new URL(ORIGIN+"/1/"+path).openConnection();
  try {
   c.setConnectTimeout(7000);c.setReadTimeout(7000);c.setInstanceFollowRedirects(false);
   c.setRequestProperty("Authorization","Token "+token);c.setRequestProperty("X-Sound-Collector","android");c.setRequestProperty("Accept","application/json");
   if(data!=null){c.setRequestMethod("POST");c.setDoOutput(true);c.setRequestProperty("Content-Type","application/json");try(java.io.OutputStream o=c.getOutputStream()){o.write(data.toString().getBytes(StandardCharsets.UTF_8));}}
   int code=c.getResponseCode();if(code!=200)throw new Exception(code==401?"Token revogado ou inválido":"Servidor retornou "+code);
   try(InputStream in=c.getInputStream()){java.io.ByteArrayOutputStream out=new java.io.ByteArrayOutputStream();byte[] buf=new byte[2048];int n;while((n=in.read(buf))!=-1){if(out.size()+n>65536)throw new Exception("Resposta grande");out.write(buf,0,n);}return new JSONObject(out.toString("UTF-8"));}
  }finally{c.disconnect();}
 }
 static JSONObject payload(String type,String name,String artist,String album,long ts)throws Exception{
  JSONObject metadata=new JSONObject().put("track_name",name).put("artist_name",artist).put("release_name",album).put("additional_info",new JSONObject().put("media_player","Spotify").put("submission_client","Substancy Sound Android"));
  JSONObject item=new JSONObject().put("track_metadata",metadata);if(!type.equals("playing_now"))item.put("listened_at",ts);
  return new JSONObject().put("listen_type",type).put("payload",new JSONArray().put(item));
 }
}
