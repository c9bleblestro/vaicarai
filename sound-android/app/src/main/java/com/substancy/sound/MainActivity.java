package com.substancy.sound;
import android.app.Activity;
import android.os.Bundle;
import android.os.Handler;
import android.content.Intent;
import android.content.ComponentName;
import android.content.SharedPreferences;
import android.provider.Settings;
import android.service.notification.NotificationListenerService;
import android.app.NotificationManager;
import android.graphics.Color;
import android.view.ViewGroup;
import android.widget.*;
import android.text.InputType;
public class MainActivity extends Activity {
 private SharedPreferences prefs; private TextView status;private EditText input;private final Handler ui=new Handler();
 private final Runnable refresh=new Runnable(){public void run(){update();ui.postDelayed(this,1500);}};
 private TextView text(String s,int size){TextView t=new TextView(this);t.setText(s);t.setTextSize(size);t.setTextColor(Color.rgb(239,239,247));t.setPadding(0,8,0,8);return t;}
 private Button button(LinearLayout layout,String s,Runnable action){Button b=new Button(this);b.setText(s);b.setAllCaps(false);layout.addView(b,new LinearLayout.LayoutParams(-1,-2));b.setOnClickListener(v->action.run());return b;}
 @Override public void onCreate(Bundle b){super.onCreate(b);prefs=getSharedPreferences("sound",MODE_PRIVATE);ScrollView scroll=new ScrollView(this);LinearLayout root=new LinearLayout(this);root.setOrientation(LinearLayout.VERTICAL);root.setPadding(32,56,32,36);root.setBackgroundColor(Color.rgb(16,19,25));scroll.addView(root);setContentView(scroll);
  root.addView(text("SUBSTANCY / SOUND",24));root.addView(text("Conecte o aparelho ao seu perfil musical. Sem Last.fm, ListenBrainz ou acesso à conta Spotify.",15));
  root.addView(text("1. No Discord, use /sound confirmar e /sound token.",16));
  input=new EditText(this);input.setHint("Cole seu token privado");input.setSingleLine();input.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_PASSWORD);root.addView(input);
  button(root,"Conectar ao Sound",()->{String token=input.getText().toString().trim();if(!token.matches("[a-f0-9]{64}")){status.setText("Token inválido.");return;}status.setText("Verificando…");new Thread(()->{try{if(!SoundApi.request(token,"validate-token",null).optBoolean("valid"))throw new Exception("Token inválido ou revogado");prefs.edit().putString("token",token).putString("status","Conectado. Abra o Spotify.").apply();runOnUiThread(()->{input.setText("");update();NotificationListenerService.requestRebind(new ComponentName(this,SpotifyCollector.class));});}catch(Exception e){runOnUiThread(()->status.setText(e.getMessage()));}}).start();});
  root.addView(text("2. Autorize o acesso à mídia",18));root.addView(text("O Android pede acesso às notificações para permitir a leitura das sessões de mídia. Este aplicativo consulta somente a sessão com.spotify.music; não lê mensagens nem conteúdo das outras notificações.",14));
  button(root,"Permitir acesso à mídia",()->startActivity(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)));
  root.addView(text("3. Ouça música normalmente no Spotify",18));status=text("",16);root.addView(status);
  button(root,"Desconectar este aparelho",()->{prefs.edit().remove("token").putString("status","Desconectado.").apply();update();});
 }
 private void update(){NotificationManager nm=getSystemService(NotificationManager.class);boolean allowed=nm.isNotificationListenerAccessGranted(new ComponentName(this,SpotifyCollector.class));status.setText((prefs.getString("token","").isEmpty()?"Sem token":"Token configurado")+" · "+(allowed?"Acesso à mídia concedido":"Acesso à mídia pendente")+"\n"+prefs.getString("status","Aguardando conexão."));}
 @Override protected void onResume(){super.onResume();ui.removeCallbacks(refresh);ui.post(refresh);}
 @Override protected void onPause(){ui.removeCallbacks(refresh);super.onPause();}
}
