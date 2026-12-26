import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  RoleSelectMenuBuilder,
  LabelBuilder,
  FileUploadBuilder,
  StringSelectMenuBuilder,
} from 'discord.js';
import {
  colorsPanel,
  rulesPanel,
  simpleFields,
  decorateRules,
  pattern,
  ensure,
  text,
} from './templatePanels.js';

const formatBorder = (c) => (c == null ? '' : '#' + c.toString(16).padStart(6, '0').toUpperCase());
const cid = (kind, d, suffix = '') => 'tpl444:' + kind + ':' + d.id + suffix;
const roleName = (s, guild) => guild.roles.cache?.get(s.id)?.name ?? s.name ?? 'Cargo indisponível';

export function preview(d, guild) {
  const panel = d.colors ? colorsPanel(d, true) : rulesPanel(d);
  const controls = new ActionRowBuilder();
  const add = (action, label, style = ButtonStyle.Secondary) =>
    controls.addComponents(new ButtonBuilder().setCustomId(cid(action, d)).setLabel(label).setStyle(style));
  const count = d.slots.filter((s) => !s.id).length;
  if (d.colors) {
    const options = d.slots.map((s, n) => ({
      label: n + 1 + ' · ' + roleName(s, guild).slice(0, 88),
      value: String(n),
    }));
    if (d.slots.length < 9) options.push({ label: '＋ Adicionar cargo', value: 'add' });
    options.push({ label: 'Selecionar todos os cargos de uma vez', value: 'batch' });
    panel.components.push(
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(cid('pick', d))
          .setPlaceholder('Editar cargos e botões')
          .addOptions(options),
      ),
    );
    add('layout', 'Textos e estilo');
  } else {
    if (simpleFields(d)) add('edit', 'Editar textos');
    add('layout', 'Estilo livre');
  }
  add('media', 'Imagens');
  add(
    'publish',
    d.target ? 'Salvar alterações' : count ? 'Criar ' + count + ' e publicar' : 'Publicar',
    ButtonStyle.Success,
  );
  add('cancel', 'Cancelar');
  const note = d.target ? 'Só esta mensagem será atualizada.' : 'Novos cargos sem permissões: ' + count + '.';
  panel.components.push(
    text(
      '-# Prévia privada • <#' +
        d.channelId +
        '> • 12 min\n-# ' +
        (d.target || d.colors ? note : 'Confira os textos e as imagens antes de publicar.'),
    ),
    controls,
  );
  return { ...panel, attachments: [] };
}

function field(key, label, value, max, required = false, paragraph = false) {
  const input = new TextInputBuilder()
    .setCustomId(key)
    .setRequired(required)
    .setMaxLength(max)
    .setStyle(paragraph ? TextInputStyle.Paragraph : TextInputStyle.Short);
  if (value) input.setValue(value);
  return new LabelBuilder().setLabel(label).setTextInputComponent(input);
}
function select(key, title, items, current) {
  return new LabelBuilder().setLabel(title).setStringSelectMenuComponent(
    new StringSelectMenuBuilder()
      .setCustomId(key)
      .setRequired(true)
      .addOptions(items.map(([value, label]) => ({ label, value, default: value === current }))),
  );
}
function picker(key, title, max, required) {
  const menu = new RoleSelectMenuBuilder()
    .setCustomId(key)
    .setMinValues(required ? 1 : 0)
    .setMaxValues(max)
    .setRequired(required);

  return new LabelBuilder().setLabel(title).setRoleSelectMenuComponent(menu);
}
const styles = [
  ['2', 'Cinza'],
  ['1', 'Azul'],
  ['3', 'Verde'],
  ['4', 'Vermelho'],
];
export function editor(d, action, slot, guild) {
  const modal = new ModalBuilder();
  const setup = (name, title, fields) =>
    modal.setTitle(title).setCustomId(cid(name, d)).addLabelComponents(fields);
  if (action === 'edit' && simpleFields(d)) {
    const s = simpleFields(d);
    return setup('save', 'Editar regras', [
      field('owner', 'Título ou dono', s.owner, 32, true),
      field('date', 'Data', s.date, 18, true),
      field('subtitle', 'Subtítulo', s.subtitle, 180),
      field('rules', 'Regras • uma por linha', s.rules, 1200, true, true),
      field('footer', 'Rodapé e links', d.footer, 500, false, true),
    ]);
  }
  if (action === 'layout') {
    const fields = [field('heading', 'Cabeçalho', d.heading, 500, false, true)];
    if (!d.colors) fields.push(field('body', 'Texto completo e símbolos', d.body, 2000, true, true));
    fields.push(
      field('footer', 'Rodapé e links', d.footer, 500, false, true),
      field('border', 'Borda • #16F8C3 ou vazio para remover', formatBorder(d.border), 7),
    );
    if (d.colors)
      fields.push(
        field('pattern', 'Formato de todas as linhas • use {cargo}', '', 120),
        field('label', 'Texto de todos os botões • vazio mantém', '', 60),
      );
    return setup('design', 'Textos e estilo', fields);
  }
  if (action === 'media') {
    const fields = [];
    for (const [key, title] of [
      ['top', 'Banner'],
      ['bottom', 'Divisória'],
    ]) {
      fields.push(
        new LabelBuilder()
          .setLabel(title + ' • nova imagem')
          .setDescription('PNG, JPG, GIF ou WebP. Até 4 MB.')
          .setFileUploadComponent(
            new FileUploadBuilder().setCustomId(key).setRequired(false).setMinValues(0).setMaxValues(1),
          ),
      );
      const opts = [
        ['keep', 'Manter atual'],
        ['hide', 'Ocultar'],
      ];
      if (key === 'top' || !d.colors) opts.push(['default', 'Restaurar original']);
      fields.push(select(key + 'Mode', title + ' • se não enviar arquivo', opts, 'keep'));
    }
    return setup('images', 'Personalizar imagens', fields);
  }
  ensure(action === 'pick' && d.colors, 'Escolha novamente.');
  if (slot === 'batch')
    return setup('batch', 'Substituir a lista de cargos', [
      picker('roles', 'Escolha de 1 a 9 cargos de cor', 9, true),
      field('pattern', 'Formato de cada linha', pattern, 120, true),
      field('label', 'Texto dos botões', '✦', 60, true),
      select('style', 'Cor dos botões', styles, '2'),
    ]);
  const add = slot === 'add',
    n = add ? d.slots.length : Number(slot);
  const s = add ? {} : d.slots[n];
  ensure(s && n >= 0 && n < 9, 'Escolha novamente o cargo.');
  const choices = [['keep', 'Manter posição']];
  if (n > 0) choices.push(['up', 'Subir uma posição']);
  if (!add && n + 1 < d.slots.length) choices.push(['down', 'Descer uma posição']);
  if (!add && d.slots.length > 1) choices.push(['remove', 'Remover apenas do painel']);
  const fields = [
    picker('role', add ? 'Escolha um cargo' : 'Trocar cargo • opcional', 1, add),
    field('pattern', 'Linha • {cargo} representa a menção', s.pattern ?? pattern, 120, true),
    field('label', 'Símbolo ou texto do botão', s.label ?? '✦', 60, true),
    select('style', 'Cor do botão', styles, String(s.style ?? 2)),
    select('move', 'Posição e remoção', choices, 'keep'),
  ];
  return setup(
    'slot',
    add ? 'Adicionar cargo' : ('Editar ' + roleName(s, guild)).slice(0, 45),
    fields,
  ).setCustomId(cid('slot', d, ':' + slot));
}

function validPattern(value) {
  ensure(
    value.split('{cargo}').length === 2 && !/[\r\n]|<@&\d+>/.test(value),
    'Use {cargo} uma única vez na linha. O bot coloca a menção automaticamente.',
  );
  return value;
}
const types = new Map([
  ['image/png', 'png'],
  ['image/jpeg', 'jpg'],
  ['image/gif', 'gif'],
  ['image/webp', 'webp'],
]);
function checkImage(a) {
  const u = new URL(a.url);
  ensure(
    u.origin === 'https://cdn.discordapp.com' &&
      /^\/(ephemeral-)?attachments\//.test(u.pathname) &&
      types.has(a.contentType) &&
      a.size > 0 &&
      a.size <= 4 * 1024 * 1024,
    'Envie PNG, JPG, WebP ou GIF de até 4 MB pelo Discord.',
  );
}
export async function attachArt(d) {
  const copy = { ...d };
  for (const key of ['top', 'bottom']) {
    const a = d[key];
    if (!a) continue;
    checkImage(a);
    const res = await fetch(a.url, { redirect: 'error', signal: AbortSignal.timeout(12000) });
    ensure(
      res.ok && Number(res.headers.get('content-length')) <= 4 * 1024 * 1024,
      'A imagem expirou. Envie o arquivo novamente.',
    );
    const bytes = Buffer.from(await res.arrayBuffer());
    ensure(bytes.length === a.size, 'O arquivo mudou. Envie a imagem novamente.');
    copy[key] = { name: a.name, bytes };
  }
  return copy;
}

export function change(d, action, slot, fields, checkRole) {
  const copy = { ...d, slots: d.slots.map((s) => ({ ...s })) };
  const value = (k) => fields.getTextInputValue(k).trim();
  const option = (k) => fields.getStringSelectValues(k)[0];
  if (action === 'save' && !d.colors) {
    const s = Object.fromEntries(['owner', 'date', 'subtitle', 'rules'].map((k) => [k, value(k)]));
    ensure(
      s.owner && s.date && s.rules && s.rules.split('\n').length <= 15,
      'Preencha o título, a data e até 15 regras.',
    );
    Object.assign(copy, decorateRules(s), { footer: value('footer') });
  } else if (action === 'design') {
    copy.heading = value('heading');
    copy.footer = value('footer');
    const hex = value('border').replace(/^#/, '');
    ensure(!hex || /^[a-f\d]{6}$/i.test(hex), 'Use uma cor HEX com seis dígitos, como #16F8C3.');
    copy.border = hex ? parseInt(hex, 16) : null;
    if (!d.colors) {
      copy.body = value('body');
      ensure(copy.body, 'Preencha o texto principal.');
    } else {
      for (const item of copy.slots) {
        if (value('pattern')) item.pattern = validPattern(value('pattern'));
        if (value('label')) item.label = value('label');
      }
    }
  } else if (action === 'images') {
    for (const key of ['top', 'bottom']) {
      const a = fields.getUploadedFiles(key)?.first();
      if (a) {
        checkImage(a);
        copy[key] = {
          name: 'tpl-' + key + '.' + types.get(a.contentType),
          url: a.url,
          size: a.size,
          contentType: a.contentType,
        };
      } else if (option(key + 'Mode') !== 'keep')
        copy[key] = option(key + 'Mode') === 'hide' ? null : undefined;
    }
  } else if (d.colors && ['slot', 'batch'].includes(action)) {
    const config = {
      pattern: validPattern(value('pattern')),
      label: value('label'),
      style: Number(option('style')),
    };
    ensure(config.label, 'Preencha o texto do botão.');
    if (action === 'batch') {
      const selected = fields.getSelectedRoles('roles', true);
      copy.slots = [...selected.values()].map((r) => ({ ...config, ...checkRole(r) }));
    } else {
      const pos = slot === 'add' ? copy.slots.length : Number(slot);
      const move = option('move');
      if (move === 'remove') copy.slots.splice(pos, 1);
      else {
        const selected = fields.getSelectedRoles('role')?.first();
        const entry = selected ? checkRole(selected) : copy.slots[pos];
        ensure(entry, 'Selecione um cargo.');
        copy.slots[pos] = { ...entry, ...config };
        const to = move === 'up' ? pos - 1 : move === 'down' ? pos + 1 : pos;
        if (to !== pos && copy.slots[to])
          [copy.slots[pos], copy.slots[to]] = [copy.slots[to], copy.slots[pos]];
      }
    }
    const ids = copy.slots.map((s) => s.id).filter(Boolean);
    ensure(
      copy.slots.length >= 1 && copy.slots.length <= 9 && new Set(ids).size === ids.length,
      'Use de 1 a 9 cargos diferentes. Para reorganizar, escolha Subir ou Descer.',
    );
  } else throw new Error('Ação inválida');
  return copy;
}
