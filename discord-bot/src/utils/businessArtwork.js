import { createCanvas, loadImage } from '@napi-rs/canvas';
import { fileURLToPath } from 'node:url';

// Original, full-color business artwork. Each independent 240px tile
// is cropped from a local atlas; never show the entire atlas in Discord.
// All prices, earnings, levels and controls remain live native components.
const TILE = 240;
const ATLAS = fileURLToPath(new URL('../../assets/business/thumbnails.jpg', import.meta.url));
const KEYS = Object.freeze([
  'barraca', 'cafeteria', 'oficina', 'restaurante', 'home',
  'agencia', 'startup', 'resort', 'porto', 'store',
]);
const cache = new Map();
let atlasPromise;
async function getAtlas() {
  if (!atlasPromise) {
    atlasPromise = loadImage(ATLAS).then(image => {
      if (image.width !== 1200 || image.height !== 480) {
        throw new Error('Invalid business artwork atlas dimensions');
      }
      return image;
    }).catch(error => {
      atlasPromise = undefined;
      throw error;
    });
  }
  return atlasPromise;
}
export function businessArtworkTile(key) {
  const index = KEYS.indexOf(key);
  const safe = index < 0 ? KEYS.indexOf('home') : index;
  return { key: KEYS[safe], x: (safe % 5) * TILE, y: Math.floor(safe / 5) * TILE };
}
export async function businessThumbnail(key) {
  const tile = businessArtworkTile(key);
  if (!cache.has(tile.key)) {
    const promise = (async () => {
      const image = await getAtlas();
      const canvas = createCanvas(TILE, TILE);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, tile.x, tile.y, TILE, TILE, 0, 0, TILE, TILE);
      return canvas.toBuffer('image/png');
    })().catch(error => {
      cache.delete(tile.key);
      throw error;
    });
    cache.set(tile.key, promise);
  }
  return cache.get(tile.key);
}
