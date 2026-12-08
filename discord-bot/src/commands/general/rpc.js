import { MessageFlags, SlashCommandBuilder } from 'discord.js';

const CLIENT_PATH = 'discord-bot/rpc-client';
const REPOSITORY_URL = 'https://github.com/roronoazorp7-jpg/agoravai/tree/main/discord-bot/rpc-client';

function buildInstructions(clientId) {
  return [
    '## Rich Presence individual',
    '',
    'O RPC real aparece no seu perfil do Discord Desktop e precisa de um pequeno cliente local.',
    'Ele não usa token de usuário nem selfbot.',
    '',
    '**Presenced para PS3/Wii U:**',
    'Use `/painel` → Abrir Funções → Presenced para configurar o console e baixar o arquivo pronto.',
    'Depois salve o anexo na pasta `discord-bot/rpc-client`, abra o Discord Desktop e execute `npm run presenced`.',
    '',
    '**Como ativar:**',
    `1. Baixe ou clone o repositório: ${REPOSITORY_URL}`,
    `2. Entre na pasta \`${CLIENT_PATH}\``,
    '3. Copie `.env.example` para `.env`',
    `4. Use este ID em \`DISCORD_APPLICATION_ID\`: \`${clientId}\``,
    '5. Abra o Discord Desktop e execute `npm start`',
    '',
    '**Personalização:** edite `RPC_DETAILS`, `RPC_STATE`, imagens e botões no `.env`.',
    'Use `npm run clear` para remover o RPC.',
  ].join('\n');
}

import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from 'discord.js';
import { config, link, action } from '../../utils/rpcBeta.js';
const names={0:'Jogando',2:'Ouvindo',3:'Assistindo',5:'Competindo'};
const builder=new SlashCommandBuilder().setName('rpc').setDescription('Personalize sua atividade do Discord');
builder.addSubcommand(s=>s.setName('local').setDescription('Instruções do cliente local e Presenced'));
builder.addSubcommand(s=>s.setName('painel').setDescription('Veja sua configuração e conexão (beta)'));
builder.addSubcommand(s=>s.setName('vincular').setDescription('Autorize o GAMESTANCY no Discord'));
builder.addSubcommand(s=>s.setName('configurar').setDescription('Configure sua atividade personalizada')
  .addStringOption(o=>o.setName('nome').setDescription('Nome da atividade').setRequired(true).setMaxLength(128))
  .addIntegerOption(o=>o.setName('tipo').setDescription('Tipo de atividade').setRequired(true).addChoices(...Object.entries(names).map(([value,name])=>({name,value:Number(value)}))))
  .addStringOption(o=>o.setName('detalhes').setDescription('Primeira linha').setMaxLength(128))
  .addStringOption(o=>o.setName('estado').setDescription('Segunda linha').setMaxLength(128))
  .addStringOption(o=>o.setName('imagem').setDescription('Chave da imagem cadastrada na aplicação Discord').setMaxLength(128))
  .addBooleanOption(o=>o.setName('cronometro').setDescription('Exibir tempo de atividade')));
for(const [name,desc] of [['ativar','Publicar sua atividade'],['desativar','Parar a atividade'],['desvincular','Revogar autorização e excluir seus dados']]) builder.addSubcommand(s=>s.setName(name).setDescription(desc));
export default {
  name:'rpc',aliases:['richpresence'],data:builder,
  async execute(i,client){
    if (!i.isChatInputCommand?.()) return;
    const sub=i.options.getSubcommand();
    if(sub==='local')return i.reply({content:buildInstructions(client.user.id),flags:MessageFlags.Ephemeral});
    await i.deferReply({flags:MessageFlags.Ephemeral});
    const c=config(), id=i.user.id;
    if(!c || !c.users.has(id)) return i.editReply('O RPC na nuvem está em beta fechado. O cliente local continua disponível em /rpc local.');
    try{
      if(sub==='vincular'){
        const url=await link(c,id);
        return i.editReply({content:'Autorize somente se concordar com as permissões. O escopo Social SDK inclui permissões de amizades, que este módulo não utiliza. O link é pessoal e expira em 10 minutos. Não compartilhe.',components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setLabel('Autorizar no Discord').setStyle(ButtonStyle.Link).setURL(url))]});
      }
      const settings=sub==='configurar'?{name:i.options.getString('nome'),type:i.options.getInteger('tipo'),details:i.options.getString('detalhes'),state:i.options.getString('estado'),image:i.options.getString('imagem'),clock:i.options.getBoolean('cronometro')??true}:null;
      const result=await action(c,id,sub,settings);
      if(sub==='painel'){
        const p=result?.activity;
        const embed=new EmbedBuilder().setColor(0x24272b).setTitle('GAMESTANCY • Rich Presence').setDescription('Seu painel privado de atividade · beta')
          .addFields({name:'Conta',value:result?.credentials?'Vinculada':'Não vinculada',inline:true},{name:'Publicação',value:result?.enabled?'Renovação ativa':'Desativada',inline:true});
        if(p) embed.addFields({name:'Prévia do modelo',value:[names[p.type]+' • '+p.name,p.details,p.state,p.clock?'Cronômetro ligado':null].filter(Boolean).join('\n').slice(0,1024)});
        if(result?.last_error) embed.addFields({name:'Última falha',value:result.last_error});
        embed.setFooter({text:'Use /rpc vincular, configurar, ativar, desativar ou desvincular.'});
        return i.editReply({embeds:[embed],allowedMentions:{parse:[]}});
      }
      return i.editReply({content:result,allowedMentions:{parse:[]}});
    }catch(e){
      const known=['Vincule sua conta primeiro.','Vincule a conta e configure sua atividade primeiro.','Conta já vinculada. Desvincule antes de conectar novamente.','Atividade inválida.','Texto muito longo.','Use uma chave de imagem cadastrada na aplicação Discord.','Desative a atividade antes de editar o modelo.'];
      return i.editReply(known.includes(e.message)?e.message:e.status?'Discord recusou a operação (HTTP '+e.status+'). Confira a autorização e tente novamente.':'Não foi possível concluir a operação RPC. Nenhuma confirmação de publicação foi emitida.');
    }
  },
  async executePrefix(message,args,client){return message.reply(buildInstructions(client.user.id));}
};
