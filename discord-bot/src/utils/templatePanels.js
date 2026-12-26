import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
} from 'discord.js';
import { templateArt } from './templateArt.js';

export const tones = ['red', 'orange', 'yellow'].flatMap((group, i) =>
  [
    [0x781e2d, 0xc54b56, 0xff939e],
    [0xad542c, 0xe78a56, 0xffc591],
    [0xaa862e, 0xe4c659, 0xffefa4],
  ][i].map((color, j) => ({ name: group + ' 00' + (j + 1), color })),
);

export const rulesText = [
  '**no** nsfw/gore',
  'spam/raid',
  'doxxing',
  'unreclaimable slurs',
  'self-**promo**',
  'have common sense',
].join('\n');

export const text = (value) => new TextDisplayBuilder().setContent(value);
const gap = () => new SeparatorBuilder().setDivider(false).setSpacing(SeparatorSpacingSize.Large);
const media = (name, alt) =>
  new MediaGalleryBuilder().addItems(
    new MediaGalleryItemBuilder().setURL('attachment://' + name).setDescription(alt),
  );
const file = (name, attachment) => ({ name, attachment });
const blank = '⠀';
const padding = (n) => blank.repeat(n);
const payload = (components, files) => ({
  flags: MessageFlags.IsComponentsV2,
  allowedMentions: { parse: [] },
  components,
  files,
});

export const pattern = '⠀⠀ϑ⠀⠀⠀⠀．⠀{cargo}';
export const defaultFooter =
  '⠀⠀⠀⠀⠀⠀⠀⠀[GL](https://discord.com/guidelines) + [TOS](https://discord.com/terms)';
const marks = ['☒⠀⠀⠀˖', '⠀˖⠀⠀☄︎', '☒⠀⠀⠀˖', '⠀˖⠀⠀☆', '☒⠀⠀⠀˖', '⠀˖⠀⠀彡'];
export function decorateRules({ owner, date, rules, subtitle = 'sfw⠀.⠀__non__-tox' }) {
  return {
    heading: [
      padding(4) + '✧' + padding(2) + '**' + owner + '**' + padding(2) + '＿＿＿＿',
      padding(6) + '✰' + padding(3) + '❛' + padding(2) + '`' + date + '`',
      padding(4) + '✧' + padding(2) + subtitle,
    ].join('\n'),
    body: rules
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((line, i) => padding(2) + marks[i % marks.length] + blank + line)
      .join('\n'),
  };
}

export function simpleFields(d) {
  const parts = /^⠀⠀⠀⠀✧⠀⠀\*\*(.+)\*\*⠀⠀＿＿＿＿\n⠀⠀⠀⠀⠀⠀✰⠀⠀⠀❛⠀⠀`(.+)`\n⠀⠀⠀⠀✧⠀⠀(.*)$/u.exec(d.heading);
  if (!parts) return null;
  const lines = d.body.split('\n').map((line, i) => line.slice(3 + marks[i % marks.length].length));
  const fields = { owner: parts[1], date: parts[2], subtitle: parts[3], rules: lines.join('\n') };
  if (
    fields.owner.length > 32 ||
    fields.date.length > 18 ||
    fields.subtitle.length > 180 ||
    fields.rules.length > 1200 ||
    decorateRules(fields).body !== d.body
  )
    return null;
  return fields;
}

export class PanelError extends Error {}
export function ensure(ok, message) {
  if (!ok) throw new PanelError(message);
}

function artPart(d, key, files) {
  const asset = d[key];
  if (asset === null) return null;
  const [name, defaultArt, description] =
    key === 'bottom'
      ? ['stars.png', 'divider', 'Divisória de estrelas']
      : d.colors
        ? ['colors.png', 'title', 'Colors']
        : ['galaxy.webp', 'banner', 'Mãos de luz em um céu estrelado'];
  if (asset) {
    if (asset.bytes) {
      files.push(file(asset.name, asset.bytes));
      return media(asset.name, 'Arte do painel');
    }
    return new MediaGalleryBuilder().addItems(
      new MediaGalleryItemBuilder().setURL(asset.url).setDescription('Arte do painel'),
    );
  }
  files.push(file(name, templateArt()[defaultArt]));
  return media(name, description);
}
const withBorder = (box, d) => (d.border == null ? box : box.setAccentColor(d.border));

export function rulesPanel(d) {
  const files = [],
    parts = [];
  const top = artPart(d, 'top', files);
  if (top) parts.push(new ContainerBuilder().addMediaGalleryComponents(top));
  if (d.heading) parts.push(text(d.heading));
  const box = withBorder(new ContainerBuilder().setId(44401), d);
  box.addTextDisplayComponents(text(d.body));
  if (d.footer) box.addTextDisplayComponents(text(d.footer));
  parts.push(box);
  const bottom = artPart(d, 'bottom', files);
  if (bottom) parts.push(bottom);
  return payload(parts, files);
}

export function colorsPanel(d, preview) {
  const files = [],
    components = [];
  const top = artPart(d, 'top', files);
  if (top) components.push(top);
  if (d.heading) components.push(text(d.heading).setId(44402));
  for (let i = 0; i < d.slots.length; i += 3) {
    const row = new ActionRowBuilder();
    const lines = d.slots.slice(i, i + 3).map((slot, offset) => {
      const n = i + offset;
      ensure(preview || slot.id, 'Selecione os cargos antes de salvar.');
      const id = preview ? 'tpl444:demo:' + n : 'tpl444:tone:' + n + ':' + slot.id;
      row.addComponents(
        new ButtonBuilder()
          .setCustomId(id)
          .setStyle(slot.style ?? ButtonStyle.Secondary)
          .setLabel(slot.label ?? '✦')
          .setDisabled(preview),
      );
      return (slot.pattern ?? pattern).replace('{cargo}', () =>
        slot.id ? '<@&' + slot.id + '>' : '@' + slot.name,
      );
    });
    components.push(
      gap(),
      withBorder(new ContainerBuilder(), d).addTextDisplayComponents(text(lines.join('\n'))),
      row,
    );
  }
  if (d.footer) components.push(text(d.footer).setId(44403));
  const bottom = artPart(d, 'bottom', files);
  if (bottom) components.push(bottom);
  return payload(components, files);
}

// Decode the published components themselves. No database or session is needed after a restart.
function previousAsset(message, part, kind) {
  if (!part) return null;
  const name = [...(message.attachments?.values() ?? [])].find((a) =>
    a.name?.startsWith('tpl-' + kind + '.'),
  );
  if (!name) return undefined;
  return { url: name.url, name: name.name, size: name.size, contentType: name.contentType };
}
export function readPanel(message, botId) {
  if (!message || message.author?.id !== botId || message.webhookId) return null;
  const parts = message.components.map((c) => c.toJSON?.() ?? c);
  const rows = parts.filter((p) => p.type === 1);
  const cards = parts.filter((p) => p.type === 17 && p.components[0]?.type === 10);
  const first = parts[0],
    last = parts.at(-1);
  const border = cards[0]?.accent_color ?? null;
  if (rows.length) {
    if (rows.length !== cards.length || rows.length > 3) return null;
    const slots = [];
    for (const [k, row] of rows.entries()) {
      const lines = cards[k].components[0].content.split('\n');
      if (!lines.length || lines.length !== row.components.length || lines.length > 3) return null;
      for (const [idx, b] of row.components.entries()) {
        const match = /^tpl444:tone:([0-8]):(\d+)$/.exec(b.custom_id ?? '');
        if (!match || Number(match[1]) !== slots.length || !lines[idx].includes('<@&' + match[2] + '>'))
          return null;
        slots.push({
          id: match[2],
          pattern: lines[idx].replace('<@&' + match[2] + '>', '{cargo}'),
          label: b.label,
          style: b.style,
        });
      }
    }
    return {
      colors: true,
      slots,
      border,
      heading: parts.find((c) => c.type === 10 && c.id === 44402)?.content ?? '',
      footer: parts.find((c) => c.type === 10 && c.id === 44403)?.content ?? '',
      top: previousAsset(message, first.type === 12, 'top'),
      bottom: previousAsset(message, last.type === 12 && last !== first, 'bottom'),
    };
  }
  if (cards.length !== 1) return null;
  const card = cards[0],
    top = first.type === 17 && first.components[0]?.type === 12;
  const legacy =
    parts.length === 4 &&
    top &&
    parts[1].type === 10 &&
    last.type === 12 &&
    card.components[0].content.endsWith('\n' + defaultFooter) &&
    (parts[1].content.startsWith('⠀⠀⠀⠀✧⠀⠀**') || message.attachments?.some((a) => a.name === 'galaxy.webp'));
  if (card.id !== 44401 && !legacy) return null;
  return {
    colors: false,
    slots: [],
    border,
    heading: parts.find((c) => c.type === 10)?.content ?? '',
    body: legacy
      ? card.components[0].content.slice(0, -defaultFooter.length - 1)
      : card.components[0].content,
    footer: legacy ? defaultFooter : (card.components[1]?.content ?? ''),
    top: previousAsset(message, top, 'top'),
    bottom: previousAsset(message, last.type === 12, 'bottom'),
  };
}
