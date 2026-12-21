import db from '../database/client.js';
import { createHash } from 'node:crypto';
import { albumStore } from './storage.js';
import { cards } from './book.js';
export const store = albumStore(db);
const recent = new Map();
function warn(e) {
  console.warn('[ALBUM]', e?.code ?? e?.name);
}
export function chat(message) {
  if (
    !message.guild ||
    message.webhookId ||
    message.author.bot ||
    message.system ||
    message.channel.isThread?.()
  )
    return;
  if (!message.channel.permissionsFor(message.guild.roles.everyone)?.has('ViewChannel')) return;
  const raw = message.content.trim();
  if (/^(?:[!/.?$#-]|(?:savage|s)\s|safk\b|sgf\b)/i.test(raw)) return;
  const clean = raw
    .toLowerCase()
    .replace(/https?:\/\/\S+|<[^>]+>/g, '')
    .replace(/[^\p{L}\p{N}]/gu, '');
  if (clean.length < 3 || new Set(clean).size < 2) return;
  const key = message.guildId + ':' + message.author.id,
    time = message.createdTimestamp;
  if (time - (recent.get(key) ?? 0) < 30000) return;
  recent.set(key, time);
  const hash = createHash('sha256')
    .update(key + clean)
    .digest('hex')
    .slice(0, 20);
  const partner = message.mentions.repliedUser;
  store
    .update(message.guildId, message.author.id, {
      kind: 'msg',
      time,
      hash,
      reply: !!partner && !partner.bot && partner.id !== message.author.id,
    })
    .catch(warn);
}
export function eligible(voice) {
  return (
    voice.channelId &&
    voice.channelId !== voice.guild.afkChannelId &&
    voice.member &&
    !voice.member.user.bot &&
    !voice.deaf &&
    !voice.suppress
  );
}
export function startAlbum(client) {
  store
    .init()
    .then(() => console.log('[ALBUM] Pronto'))
    .catch(warn);
  let prev = new Map(),
    running = false;
  async function sample() {
    if (running) return;
    if (!client.isReady()) {
      prev.clear();
      return;
    }
    running = true;
    try {
      const time = Date.now(),
        next = new Map(),
        queue = [];
      for (const [key, ts] of recent) if (time - ts > 60000) recent.delete(key);
      for (const guild of client.guilds.cache.values()) {
        if (!guild.available) continue;
        const counts = new Map();
        for (const v of guild.voiceStates.cache.values())
          if (eligible(v)) counts.set(v.channelId, (counts.get(v.channelId) || 0) + 1);
        for (const v of guild.voiceStates.cache.values()) {
          const n = counts.get(v.channelId) || 0;
          if (!eligible(v) || n < 2) continue;
          const key = guild.id + ':' + v.id,
            old = prev.get(key);
          next.set(key, { channel: v.channelId, time, n });
          if (old?.channel === v.channelId && time - old.time >= 55000 && time - old.time < 90000)
            queue.push(() =>
              store
                .update(guild.id, v.id, { kind: 'voice', group: Math.min(n, old.n) >= 3, time })
                .catch(warn),
            );
        }
      }
      prev = next;
      for (let i = 0; i < queue.length; i += 4) await Promise.all(queue.slice(i, i + 4).map((fn) => fn()));
    } finally {
      running = false;
    }
  }
  client.on('voiceStateUpdate', (old, v) => {
    if (old.channelId !== v.channelId || !eligible(v)) prev.delete(v.guild.id + ':' + v.id);
  });
  void sample().catch(warn);
  setInterval(() => sample().catch(warn), 60000).unref();
}
export async function showcase(guild, user) {
  const { favs } = await store.read(guild, user);
  return favs.length ? '📖 **Álbum Vivo**  ·  ' + favs.map((i) => cards[i].name).join('  •  ') : null;
}
