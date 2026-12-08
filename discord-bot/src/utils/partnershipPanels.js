import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  ChannelSelectMenuBuilder,
  RoleSelectMenuBuilder,
  SeparatorBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  ContainerBuilder,
  TextDisplayBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
} from 'discord.js';

function renderPartnerText(template, {
  promoterId,
  promoterUsername,
  representativeId,
  representativeUsername,
  partnershipCount,
  rank,
  guildId,
  guildName,
  defaultText = '',
} = {}) {
  const promoterMention = promoterId ? `<@${promoterId}>` : '';
  const representativeMention = representativeId ? `<@${representativeId}>` : '';
  return String(template ?? '')
    // These control values can remain in older saved configurations.
    .replaceAll('${null}', '')
    .replaceAll('${default}', defaultText)
    .replaceAll('${promoter}', promoterMention)
    .replaceAll('${rep}', representativeMention)
    .replaceAll('${rep.id}', representativeId ?? '')
    .replaceAll('${rep.username}', representativeUsername ?? '')
    .replaceAll('${promoterPartnership}', String(partnershipCount ?? 0))
    .replaceAll('${promoter.id}', promoterId ?? '')
    .replaceAll('${promoter.username}', promoterUsername ?? '')
    .replaceAll('${rank}', String(rank ?? 0))
    .replaceAll('${guild}', guildName ?? guildId ?? '');
}

function parsePartnerEmoji(raw) {
  if (!raw) return null;
  const value = String(raw).trim();
  const custom = value.match(/^<(a?):([^:>\s]+):(\d+)>$/);
  if (custom) {
    const id = custom[3];
    if (id.length < 17 || id.length > 20) return null;
    return { animated: custom[1] === 'a', name: custom[2], id };
  }
  return value || null;
}

function applyButtonContent(button, {
  text,
  emoji,
  defaultText,
}) {
  const hasCustomText = text !== null && text !== undefined;
  const customText = hasCustomText ? String(text).trim() : '';
  const parsedEmoji = parsePartnerEmoji(emoji);

  // null means "use the default"; an empty string is intentional when the
  // administrator wants an emoji-only button.
  if (customText || !hasCustomText || !parsedEmoji) {
    button.setLabel(customText || defaultText);
  }
  if (parsedEmoji) {
    try {
      button.setEmoji(parsedEmoji);
    } catch {
      if (!customText) button.setLabel(defaultText);
    }
  }
  return button;
}


export const PARTNER_ROLE_FIELDS = Object.freeze({
  cargo_resp: 'partnerResponsibleRole',
  cargo_ping: 'partnerPingRole',
  cargo_parceiro: 'partnerRole',
});
const roleLabel = id => id ? '<@&'+id+'>' : 'Não definido';
const channelLabel = id => id ? '<#'+id+'>' : 'Não definido';
const validId = id => /^\d{17,20}$/.test(String(id??''));
const row = item => new ActionRowBuilder().addComponents(item);
const text = value => new TextDisplayBuilder().setContent(value);
const btn = (id,label,style=ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
export function partnerConfigButtons(cfg = {}) {
  const options = [
    ['cor','Cor da publicação','Alterar a cor','🎨'],
    ['imagem','Imagem / banner','URL ou imagem do servidor parceiro','🖼️'],
    ['thumb','Thumbnail','URL ou ícone do servidor parceiro','🖼️'],
    ['footer','Rodapé','Texto do rodapé','📝'],
    ['mensagem','Mensagem','Texto de agradecimento','💬'],
    ['descricao','Descrição','Descrição da publicação','📄'],
    ['btn_entrar','Botão Entrar','Personalizar texto e emoji','🔗'],
    ['btn_mensagem','Botão Mensagem','Personalizar texto e emoji','💬'],
    ['min_membros','Mínimo de membros','Quantidade mínima ou desativar','👥'],
  ].map(([value,label,description,emoji])=>new StringSelectMenuOptionBuilder().setValue(value).setLabel(label).setDescription(description).setEmoji(emoji));
  return [row(new StringSelectMenuBuilder().setCustomId('pcfg_menu').setPlaceholder('Personalização e opções avançadas').addOptions(options))];
}
export function buildPartnerConfigPayload(cfg = {}) {
  const enabled = !!cfg.partnerEnabled;
  const channel = new ChannelSelectMenuBuilder().setCustomId('pcfg_pick_channel').setPlaceholder('Escolher canal de parcerias').setChannelTypes(ChannelType.GuildText).setMinValues(1).setMaxValues(1);
  if(validId(cfg.partnerChannel))channel.setDefaultChannels(cfg.partnerChannel);
  const pickRole=(key,placeholder)=>{
    const menu=new RoleSelectMenuBuilder().setCustomId('pcfg_pick_'+key).setPlaceholder(placeholder).setMinValues(0).setMaxValues(1);
    const id=cfg[PARTNER_ROLE_FIELDS[key]];
    if(validId(id))menu.setDefaultRoles(id);
    return menu;
  };
  const allowed=String(cfg.antiLinkAllowedChannels??'').split(',').map(v=>v.trim()).includes(cfg.partnerChannel);
  const c=new ContainerBuilder()
    .addTextDisplayComponents(text('## 🤝 Configurar parcerias\n-# '+(enabled?'Sistema ativo':'Sistema desativado')+' • Alterações salvas automaticamente'))
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(text('**Canal de parcerias** · '+channelLabel(cfg.partnerChannel)))
    .addActionRowComponents(row(channel))
    .addTextDisplayComponents(text('**Cargo responsável** · '+roleLabel(cfg.partnerResponsibleRole)+'\n-# Sem cargo: qualquer membro com acesso ao canal pode registrar.'))
    .addActionRowComponents(row(pickRole('cargo_resp','Escolher cargo responsável')))
    .addTextDisplayComponents(text('**Cargo de notificação** · '+roleLabel(cfg.partnerPingRole)))
    .addActionRowComponents(row(pickRole('cargo_ping','Escolher cargo de ping')))
    .addTextDisplayComponents(text('**Cargo entregue ao parceiro** · '+roleLabel(cfg.partnerRole)))
    .addActionRowComponents(row(pickRole('cargo_parceiro','Escolher cargo de parceiro')))
    .addSeparatorComponents(new SeparatorBuilder())
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      btn('pcfg_toggle_enabled',enabled?'Desativar':'Ativar',enabled?ButtonStyle.Danger:ButtonStyle.Success),
      btn('pcfg_toggle_dm',cfg.partnerNotifyDm?'DM: ligada':'DM: desligada',cfg.partnerNotifyDm?ButtonStyle.Success:ButtonStyle.Secondary),
      btn('pcfg_toggle_remove',cfg.partnerRemoveOnLeave?'Remover ao sair: sim':'Remover ao sair: não',cfg.partnerRemoveOnLeave?ButtonStyle.Success:ButtonStyle.Secondary),
    ));
  if(cfg.partnerChannel&&cfg.antiLinkEnabled){
    c.addTextDisplayComponents(text('-# Anti-link: '+(allowed?'exceção explícita ativa neste canal.':'sem exceção explícita; convites podem ser bloqueados.')));
    c.addActionRowComponents(row(btn('pcfg_pick_links',allowed?'Remover exceção de links':'Liberar links e convites neste canal')));
  }
  c.addTextDisplayComponents(text('-# Para remover um cargo, desmarque a seleção e confirme.\n**Aparência e outras opções** · mínimo de membros: '+(cfg.partnerMinMembers??'desativado')));
  c.addActionRowComponents(...partnerConfigButtons(cfg));
  return {components:[c],flags:MessageFlags.IsComponentsV2,allowedMentions:{parse:[]}};
}

export function buildPartnershipPost({
  cfg,
  promoterId,
  promoterUsername,
  representativeId,
  representativeUsername,
  inviteCode,
  partnershipCount,
  rank,
  guildId,
  guildName,
  imageUrl,
  messageUrl,
}) {
  const messageText = cfg?.partnerMessage?.trim()
    ? renderPartnerText(cfg.partnerMessage, {
      promoterId,
      promoterUsername,
      representativeId,
      representativeUsername,
      partnershipCount,
      rank,
      guildId,
      guildName,
      defaultText: '',
    })
    : '';
  const container = new ContainerBuilder();

  const hasMessageText = Boolean(messageText.trim());
  if (hasMessageText) {
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(messageText));
  }

  if (imageUrl) {
    container.addMediaGalleryComponents(
      new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(imageUrl)),
    );
  }

  const inviteLink = `https://discord.gg/${inviteCode}`;
  const row = new ActionRowBuilder().addComponents(
    applyButtonContent(
      new ButtonBuilder().setURL(inviteLink).setStyle(ButtonStyle.Link),
      {
        text: cfg?.partnerJoinButtonText,
        emoji: cfg?.partnerJoinButtonEmoji,
        defaultText: 'Entrar no servidor',
      },
    ),
  );
  if (messageUrl) {
    row.addComponents(
      applyButtonContent(
        new ButtonBuilder().setURL(messageUrl).setStyle(ButtonStyle.Link),
        {
          text: cfg?.partnerMessageButtonText,
          emoji: cfg?.partnerMessageButtonEmoji,
          defaultText: 'Ver mensagem',
        },
      ),
    );
  }

  const components = [];
  if (hasMessageText || imageUrl) components.push(container);
  components.push(row);

  return { components, flags: MessageFlags.IsComponentsV2 };
}
