/**
 * Reference sheets: several stored photos laid out on one image, by ordinary resizing only. Each
 * photo keeps its whole frame and shape, and every label sits outside the photo, so nothing is
 * drawn over a garment.
 */
import { A } from './state.js';

const font = (w, px) => `${w} ${px}px "Inter Tight", system-ui, -apple-system, "Segoe UI", sans-serif`;

async function bitmapFor(key) {
  const blob = await A.repo.getImage(key);
  return createImageBitmap(blob);
}

/**
 * cells: [{ key, id, name, note }]. Returns a JPEG Blob.
 * layout: { cols, box } where box is the square each photo fits inside, in pixels.
 */
export async function drawSheet({ title, subtitle = '', cells, cols: wanted, box }) {
  let cols = wanted;
  const pad = 40, gap = 32, labelH = 104, headH = 132;
  cols = Math.max(1, Math.min(cols, cells.length));
  const rows = Math.max(1, Math.ceil(cells.length / cols));
  const width = pad * 2 + cols * box + (cols - 1) * gap;
  const height = headH + pad + rows * (box + labelH) + (rows - 1) * gap + pad;
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#161615'; ctx.textBaseline = 'top';
  ctx.font = font(600, 48); ctx.fillText(title, pad, pad);
  ctx.fillStyle = '#625f59'; ctx.font = font(400, 28); ctx.fillText(subtitle, pad, pad + 62);
  for (const [i, c] of cells.entries()) {
    const x = pad + (i % cols) * (box + gap), y = headH + pad + Math.floor(i / cols) * (box + labelH + gap);
    ctx.fillStyle = '#f1efea'; ctx.fillRect(x, y, box, box);
    try {
      const bmp = await bitmapFor(c.key);
      const s = Math.min(box / bmp.width, box / bmp.height);
      const w = Math.round(bmp.width * s), h = Math.round(bmp.height * s);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bmp, x + (box - w) / 2, y + (box - h) / 2, w, h);
      bmp.close?.();
    } catch {
      ctx.fillStyle = '#8a4518'; ctx.font = font(500, 26); ctx.fillText('Photo couldn’t load', x + 20, y + box / 2 - 13);
    }
    ctx.fillStyle = '#161615'; ctx.font = font(700, 34); ctx.fillText(c.id, x, y + box + 14, box);
    ctx.fillStyle = '#3a3936'; ctx.font = font(400, 26); ctx.fillText(c.name, x, y + box + 56, box);
    if (c.note) { ctx.fillStyle = '#625f59'; ctx.font = font(400, 22); ctx.fillText(c.note, x + Math.min(box * 0.55, ctx.measureText(c.name).width + 16), y + box + 60, box * 0.45); }
  }
  const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.86));
  if (!blob) throw new Error('The sheet couldn’t be made in this browser.');
  return blob;
}

/** Layouts: dense for the whole-wardrobe overview, larger for focused studies and body photos. */
export const LAYOUT = {
  overview: { cols: 4, box: 540 },
  focused: { cols: 3, box: 740 },
  body: { cols: 3, box: 900 },
};
