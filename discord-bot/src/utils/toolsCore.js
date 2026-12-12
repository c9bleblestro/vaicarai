import {spawn} from 'node:child_process';
import {mkdtemp,writeFile,readFile,stat,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomInt,createHash} from 'node:crypto';
import {isIP} from 'node:net';
const MB=1024*1024;
export const MAX_INPUT=20*MB,MAX_OUTPUT=8*MB;
const pythonScript=fileURLToPath(new URL('../../scripts/tools-image.py',import.meta.url));
export const TOOLS=[
 ['converter','Converter imagem','Imagem','PNG, JPG, WEBP ou GIF','arquivo + formato: png/jpg/webp/gif'],
 ['figurinha','Figurinha','Imagem','PNG transparente, 320×320','arquivo'],
 ['comprimir','Comprimir mídia','Imagem','Imagem ou vídeo MP4 menor','arquivo'],
 ['removerfundo','Remover fundo simples','Imagem','Remove fundo de cor uniforme','arquivo + tolerância opcional: 0–100'],
 ['gif','Vídeo para GIF','Vídeo','GIF animado de até 10 segundos','arquivo'],
 ['audio','Extrair áudio','Áudio','Extrai MP3 de vídeo ou áudio','arquivo'],
 ['qualidade','Redimensionar e nitidez','Imagem','Ajusta tamanho e nitidez; não recria detalhes','arquivo + largura×altura: 800x800'],
 ['recortar','Recortar imagem','Imagem','Recorte central por dimensões','arquivo + 800x800'],
 ['girar','Girar imagem','Imagem','Rotaciona 90, 180 ou 270 graus','arquivo + graus'],
 ['video','Converter vídeo','Vídeo','MP4 compatível com Discord','arquivo'],
 ['cortar','Cortar vídeo','Vídeo','Trecho com início e duração em segundos','arquivo + início,duração: 5,10'],
 ['qrcode','QR Code','Design','Cria QR Code para texto ou link','texto'],
 ['cor','Paleta de cores','Design','Extrai seis cores principais','arquivo'],
 ['ocr','Extrair texto de imagem','Documentos','OCR local português/inglês','arquivo'],
 ['pdf','Imagem para PDF','Documentos','Converte imagem em PDF','arquivo'],
 ['paginas','Extrair página de PDF','Documentos','Exporta uma página para PNG','arquivo + página: 1'],
 ['pdftexto','Texto de PDF','Documentos','Extrai texto selecionável','arquivo'],
 ['traduzir','Traduzir texto','Texto','Traduz com IA configurada no bot','texto + idioma: en/es/pt'],
 ['transcrever','Transcrever áudio','Áudio','Usa Groq se configurado; envia áudio ao serviço','arquivo'],
 ['comparar','Comparar textos','Texto','Compara linhas, mostra alterações','texto com ||| separando versões'],
 ['calcular','Calculadora','Texto','Expressões matemáticas básicas','texto: (10+2)*3'],
 ['sortear','Sortear','Texto','Sorteia uma opção ou número','texto: Ana, João, Bia ou 1-100'],
 ['timestamp','Timestamp Discord','Discord','Data dinâmica, horário de Brasília por padrão','texto: 2026-12-20 20:00'],
 ['emoji','Extrair emoji','Discord','Baixa emoji customizado informado','texto: <:nome:id> ou <a:nome:id>'],
 ['link','Analisar link','Segurança','Heurísticas locais sem visitar o site','texto: https://exemplo.com'],
 ['conviteinfo','Analisar convite','Discord','Informações públicas do convite do Discord','texto: discord.gg/codigo'],
 ['permissoes','Verificar permissões','Discord','Permissões do membro no canal atual','usuário opcional'],
 ['markdown','Formatar texto','Discord','Gera Markdown para copiar','texto + formato: negrito/italico/codigo/citacao'],
 ['salvar','Salvar mensagem','Discord','Guarda link privado de mensagem acessível','texto: link da mensagem'],
 ['favoritos','Mensagens favoritas','Discord','Lista seus links salvos','sem argumentos'],
 ['removerfavorito','Remover favorito','Discord','Remove um link salvo','texto: link da mensagem'],
 ['hash','Hash SHA-256','Texto','Calcula impressão digital de texto ou arquivo','texto ou arquivo'],
 ['metadados','Informações de mídia','Imagem','Formato, resolução e duração quando disponíveis','arquivo'],
 ['base64','Base64','Texto','Codifica ou decodifica texto UTF-8','texto + formato: encode/decode'],
 ['contar','Contador de texto','Texto','Palavras, caracteres e linhas','texto'],
 ['voz','Texto para voz','Áudio','Gera áudio local com eSpeak','texto'],
];
export const toolById=new Map(TOOLS.map(t=>[t[0],t]));
const active=new Set();let jobs=0;
export async function withJob(userId,fn){
 if(active.has(userId))throw Error('Você já tem um processamento em andamento.');
 if(jobs>=2)throw Error('Central ocupada. Tente novamente em instantes.');
 active.add(userId);jobs++;
 try{return await fn();}finally{active.delete(userId);jobs--;}
}
export function runProcess(bin,args,{timeout=35000,limit=1024*1024}={}){
 return new Promise((resolve,reject)=>{
  const p=spawn(bin,args,{stdio:['ignore','pipe','pipe'],shell:false,env:{PATH:process.env.PATH??'/usr/local/bin:/usr/bin:/bin',LANG:'C.UTF-8',HOME:tmpdir(),OMP_NUM_THREADS:'1',OPENBLAS_NUM_THREADS:'1',OMP_THREAD_LIMIT:'1'}});
  let stdout=[],size=0,stderr='',failed=false;
  const fail=e=>{if(failed)return;failed=true;clearTimeout(timer);p.kill('SIGKILL');reject(e);};
  const timer=setTimeout(()=>fail(Error('Processamento excedeu o tempo permitido.')),timeout);
  p.stdout.on('data',b=>{size+=b.length;if(size>limit)return fail(Error('Resultado excede o limite.'));stdout.push(b);});
  p.stderr.on('data',b=>{stderr=(stderr+b.toString()).slice(-1000);});
  p.on('error',()=>fail(Error('Ferramenta indisponível no servidor.')));
  p.on('close',code=>{clearTimeout(timer);if(failed)return;if(code!==0)return reject(Error('Arquivo inválido ou formato não suportado.'));resolve(Buffer.concat(stdout));});
 });
}
function allowedCdn(url){const u=new URL(url);return u.protocol==='https:'&&['cdn.discordapp.com','media.discordapp.net'].includes(u.hostname)&&!u.username&&!u.password;}
export async function downloadDiscord(url,size=0,max=MAX_INPUT){
 if(size>max)throw Error('Arquivo maior que o limite permitido.');
 if(!allowedCdn(url))throw Error('Use um anexo do Discord.');
 const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!response.ok||!response.body)throw Error('Não foi possível baixar o arquivo. Reenvie o anexo.');
 if(Number(response.headers.get('content-length'))>max)throw Error('Arquivo maior que o limite permitido.');
 const reader=response.body.getReader(),chunks=[];let n=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>max)throw Error('Arquivo maior que o limite permitido.');chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}
 return Buffer.concat(chunks);
}
export function sniff(b){
 if(b.length<12)return null;
 if(b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return 'png';
 if(b[0]===255&&b[1]===216&&b[2]===255)return 'jpg';
 if(/^GIF8[79]a$/.test(b.subarray(0,6).toString()))return 'gif';
 if(b.subarray(0,4).toString()==='RIFF'){const k=b.subarray(8,12).toString();if(k==='WEBP')return 'webp';if(k==='WAVE')return 'wav';if(k==='AVI ')return 'avi';}
 if(b.subarray(0,5).toString()==='%PDF-')return 'pdf';
 if(b.subarray(4,8).toString()==='ftyp')return 'mp4';
 if(b.subarray(0,4).equals(Buffer.from([26,69,223,163])))return 'webm';
 if(b.subarray(0,4).toString()==='OggS')return 'ogg';
 if(b.subarray(0,3).toString()==='ID3'||(b[0]===255&&(b[1]&224)===224))return 'mp3';
 return null;
}
const imageTypes=new Set(['png','jpg','webp','gif']),mediaTypes=new Set(['mp4','webm','avi','wav','ogg','mp3','gif']);
const ff=(input,args,out)=>runProcess('ffmpeg',['-nostdin','-hide_banner','-loglevel','error','-threads','1','-filter_threads','1','-filter_complex_threads','1','-max_alloc','67108864','-protocol_whitelist','file,pipe','-format_whitelist','mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,wav,ogg,mp3,gif','-i',input,...args,'-threads','1','-fs',String(MAX_OUTPUT),'-y',out],{timeout:45000});
const py=(op,input,out,arg='')=>runProcess('/usr/bin/python3',[pythonScript,op,input,out,arg],{timeout:25000});
const file=async(path,name)=>{const s=await stat(path);if(!s.size||s.size>MAX_OUTPUT)throw Error('Resultado vazio ou maior que 8 MB.');return {buffer:await readFile(path),name};};
const textResult=text=>({text:String(text)});
const dim=s=>{if(!/^\d{1,4}x\d{1,4}$/.test(s)||s.split('x').some(x=>+x<1||+x>3000))throw Error('Informe dimensões entre 1 e 3000, exemplo: 800x800.');return s;};
export async function processMedia(id,attachment,arg='',text=''){
 const dir=await mkdtemp(join(tmpdir(),'substancy-tools-'));
 try{
  let input='',type=null,buffer=null;
  if(attachment){buffer=await downloadDiscord(attachment.url,attachment.size);type=sniff(buffer);if(!type&&id!=='hash')throw Error('Formato de arquivo não suportado.');input=join(dir,'input.'+(type??'bin'));await writeFile(input,buffer);}
  const output=ext=>join(dir,'resultado.'+ext);
  const image=()=>{if(!imageTypes.has(type))throw Error('Anexe uma imagem PNG, JPG, WEBP ou GIF.');};
  const media=()=>{if(!mediaTypes.has(type))throw Error('Anexe um áudio ou vídeo compatível.');};
  const pdf=()=>{if(type!=='pdf')throw Error('Anexe um PDF.');};
  if(id==='qrcode'){if(!text||text.length>1000)throw Error('Informe um texto de até 1000 caracteres.');await py(id,'',output('png'),text);return file(output('png'),'qrcode.png');}
  if(id==='voz'){if(!text||text.length>500)throw Error('Informe até 500 caracteres.');await runProcess('espeak-ng',['-v','pt-br','-s','155','-w',output('wav'),'--',text]);return file(output('wav'),'voz.wav');}
  if(id==='hash'){return textResult(createHash('sha256').update(buffer??text).digest('hex'));}
  if(id==='ocr'){image();await py('qualidade',input,output('png'),'2400x2400');const data=await runProcess('tesseract',[output('png'),'stdout','-l','por+eng'],{timeout:25000});return textResult(data.toString().trim()||'Nenhum texto reconhecido.');}
  if(id==='pdf'){image();await py(id,input,output('pdf'));return file(output('pdf'),'imagem.pdf');}
  if(id==='paginas'){pdf();const page=Number(arg||1);if(!Number.isInteger(page)||page<1||page>1000)throw Error('Informe uma página válida.');await runProcess('pdftoppm',['-f',String(page),'-l',String(page),'-scale-to','1800','-png','-singlefile',input,join(dir,'resultado')]);return file(output('png'),'pagina-'+page+'.png');}
  if(id==='pdftexto'){pdf();const data=await runProcess('pdftotext',['-f','1','-l','30',input,'-']);return textResult(data.toString().trim()||'PDF sem texto selecionável. Use OCR nas páginas.');}
  if(id==='cor'){image();const data=await py(id,input,output('png'));return {colors:JSON.parse(data.toString()),text:'Paleta extraída da imagem.'};}
  if(id==='metadados'){if(!imageTypes.has(type)&&!mediaTypes.has(type))throw Error('Anexe imagem, vídeo ou áudio.');const data=await runProcess('ffprobe',['-v','error','-max_alloc','67108864','-protocol_whitelist','file,pipe','-format_whitelist','mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,wav,ogg,mp3,gif,png_pipe,jpeg_pipe,webp_pipe,image2','-show_entries','format=format_name,duration,size:stream=codec_type,codec_name,width,height,sample_rate','-of','json',input]);const j=JSON.parse(data.toString());return textResult('Formato: '+(j.format?.format_name??type)+'\nTamanho: '+(buffer.length/MB).toFixed(2)+' MB\nDuração: '+(j.format?.duration?Number(j.format.duration).toFixed(2)+' s':'—')+'\n'+(j.streams??[]).map(s=>[s.codec_type,s.codec_name,s.width&&s.height?s.width+'×'+s.height:null,s.sample_rate?s.sample_rate+' Hz':null].filter(Boolean).join(' · ')).join('\n'));}
  if(id==='gif'){media();await ff(input,['-t','10','-an','-vf','fps=12,scale=480:-2:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse','-loop','0'],output('gif'));return file(output('gif'),'animacao.gif');}
  if(id==='audio'){media();await ff(input,['-t','120','-vn','-c:a','libmp3lame','-b:a','96k'],output('mp3'));return file(output('mp3'),'audio.mp3');}
  if(id==='video'||id==='cortar'||(id==='comprimir'&&!imageTypes.has(type))){
   media();let start=0,duration=60;
   if(id==='cortar'){if(!/^\d{1,4}(?:\.\d{1,2})?,\d{1,2}(?:\.\d{1,2})?$/.test(arg))throw Error('Informe início,duração em segundos. Ex.: 5,10');[start,duration]=arg.split(',').map(Number);if(duration<=0||duration>60)throw Error('Duração máxima de 60 segundos.');}
   await ff(input,['-ss',String(start),'-t',String(duration),'-vf','scale=640:640:force_original_aspect_ratio=decrease:force_divisible_by=2','-c:v','libx264','-preset','ultrafast','-b:v','650k','-maxrate','700k','-bufsize','1400k','-c:a','aac','-b:a','64k','-movflags','+faststart'],output('mp4'));return file(output('mp4'),'video.mp4');
  }
  image();let ext='png';
  if(id==='converter'){ext=(arg||'png').toLowerCase().replace('jpeg','jpg');if(!['png','jpg','webp','gif'].includes(ext))throw Error('Escolha png, jpg, webp ou gif.');}
  if(id==='comprimir')ext='webp';
  if(['qualidade','recortar'].includes(id))arg=dim(arg||'800x800');
  if(id==='girar'&&!['90','180','270'].includes(arg))throw Error('Escolha 90, 180 ou 270.');
  if(id==='removerfundo'&&arg&&(!/^\d{1,3}$/.test(arg)||+arg>100))throw Error('Tolerância de 0 a 100.');
  if(id==='converter'&&type==='gif'&&ext==='gif'){if(buffer.length>MAX_OUTPUT)throw Error('GIF excede o limite de 8 MB.');return {buffer,name:'animacao.gif'};}
  await py(id,input,output(ext),arg);return file(output(ext),'imagem.'+ext);
 }finally{await rm(dir,{recursive:true,force:true}).catch(()=>{});}
}
export function calculate(expression){
 const s=expression.replace(/\s/g,'').replace(/,/g,'.');
 if(!s||s.length>160||!/^[0-9.+*/%()^-]+$/.test(s))throw Error('Use números, parênteses e + - * / % ^.');
 const tokens=s.match(/\d+(?:\.\d+)?|\.\d+|[+*/%()^-]/g)??[];
 if(tokens.join('')!==s)throw Error('Expressão inválida.');let i=0;
 function atom(){const t=tokens[i++];if(t==='('){const v=sum();if(tokens[i++]!==')')throw Error('Parênteses inválidos.');return v;}if(t==='+'||t==='-')return (t==='-'?-1:1)*atom();if(t==null||!/^(\d|\.)/.test(t))throw Error('Expressão inválida.');return Number(t);}
 function pow(){const a=atom();if(tokens[i]==='^'){i++;return a**pow();}return a;}
 function mul(){let a=pow();while(['*','/','%'].includes(tokens[i])){const op=tokens[i++],b=pow();a=op==='*'?a*b:op==='/'?a/b:a%b;}return a;}
 function sum(){let a=mul();while(['+','-'].includes(tokens[i])){const op=tokens[i++],b=mul();a=op==='+'?a+b:a-b;}return a;}
 const v=sum();if(i!==tokens.length||!Number.isFinite(v))throw Error('Resultado inválido ou não finito.');return v;
}
export function inspectLink(raw){
 let u;try{u=new URL(raw);}catch{throw Error('Informe um link completo com http:// ou https://.');}
 if(!['http:','https:'].includes(u.protocol))throw Error('Protocolo não suportado.');
 const flags=[];if(u.protocol==='http:')flags.push('Sem HTTPS.');if(u.username||u.password)flags.push('Credenciais embutidas no endereço.');if(isIP(u.hostname.replace(/^\[|\]$/g,'')))flags.push('Usa endereço IP em vez de domínio.');
 if(u.hostname.includes('xn--'))flags.push('Domínio internacionalizado (pode imitar outro domínio).');
 if(u.hostname.split('.').length>4)flags.push('Muitos subdomínios.');
 if(raw.length>180)flags.push('Endereço muito longo.');
 if(/(^|\.)((bit\.ly)|(tinyurl\.com)|(t\.co))$/.test(u.hostname))flags.push('Encurtador: destino final não foi verificado.');
 return {host:u.hostname,flags};
}
export function parseTimestamp(s){
 const m=/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?:\s*([+-]\d{2}:\d{2}))?$/.exec(s);
 if(!m)throw Error('Use AAAA-MM-DD HH:mm, opcionalmente com fuso. Ex.: 2026-12-20 20:00');
 const local=m[1]+'-'+m[2]+'-'+m[3]+'T'+m[4]+':'+m[5]+':00',test=new Date(local+'Z');
 if(!Number.isFinite(+test)||test.toISOString().slice(0,16)!==local.slice(0,16))throw Error('Data inválida.');
 const time=Date.parse(local+(m[6]??'-03:00'));if(!Number.isFinite(time))throw Error('Fuso inválido.');return Math.floor(time/1000);
}
export function basicTool(id,text='',arg=''){
 if(text.length>12000)throw Error('Texto muito longo.');
 if(id==='calcular')return textResult(String(calculate(text)));
 if(id==='link'){const {host,flags}=inspectLink(text);return textResult('Domínio: '+host+'\n'+(flags.length?flags.join('\n'):'Nenhum sinal básico detectado.')+'\nAnálise estática, sem visitar o site. Não garante que o link seja seguro.');}
 if(id==='timestamp'){const t=parseTimestamp(text);return textResult(['F','f','D','R','t'].map(k=>'<t:'+t+':'+k+'>  —  código: <t:'+t+':'+k+'>').join('\n'));}
 if(id==='sortear'){const m=/^(-?\d+)\s*-\s*(-?\d+)$/.exec(text);if(m){const a=Number(m[1]),b=Number(m[2]);if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||b<a||b-a>1e9)throw Error('Intervalo inválido.');return textResult(String(randomInt(a,b+1)));}const opts=text.split(/[,;\n]/).map(s=>s.trim()).filter(Boolean);if(opts.length<2||opts.length>100)throw Error('Informe de 2 a 100 opções separadas por vírgula.');return textResult(opts[randomInt(opts.length)]);}
 if(id==='contar')return textResult('Caracteres: '+[...text].length+'\nPalavras: '+(text.trim()?text.trim().split(/\s+/).length:0)+'\nLinhas: '+text.split('\n').length);
 if(id==='base64'){if(arg==='decode'){if(!/^[A-Za-z0-9+/]*={0,2}$/.test(text)||text.length%4!==0)throw Error('Base64 inválido.');return textResult(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.from(text,'base64')));}return textResult(Buffer.from(text).toString('base64'));}
 if(id==='markdown'){const formats={negrito:['**','**'],italico:['_','_'],codigo:['\u0060\u0060\u0060\n','\n\u0060\u0060\u0060'],citacao:['> ','']};const pair=formats[arg||'negrito'];if(!pair)throw Error('Escolha negrito, italico, codigo ou citacao.');return textResult(pair[0]+text+pair[1]);}
 if(id==='comparar'){const parts=text.split('|||');if(parts.length!==2)throw Error('Separe os dois textos com |||.');const a=parts[0].split('\n'),b=parts[1].split('\n');if(a.length>100||b.length>100)throw Error('Máximo de 100 linhas por versão.');const lines=[];for(let i=0;i<Math.max(a.length,b.length);i++){if(a[i]===b[i])continue;if(a[i]!==undefined)lines.push('- linha '+(i+1)+': '+a[i]);if(b[i]!==undefined)lines.push('+ linha '+(i+1)+': '+b[i]);}return textResult(lines.join('\n')||'Textos idênticos.');}
 throw Error('Ferramenta inválida.');
}
