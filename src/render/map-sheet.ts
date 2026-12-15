import { createCanvas, type Canvas, type Image, type SKRSContext2D } from '@napi-rs/canvas';
import type { GameMap, Killer } from '../assets/catalog.js';
import { drawPortraitSquare, killerPortraitPath, loadImageCached, mapImagePath } from '../assets/images.js';
import { BG_COLOR, PLACEHOLDER_COLOR } from './theme.js';

/**
 * Killer/map sheet: 1080x360 (1:3), no text and no decoration. The killer's square portrait crop
 * (360x360, on the sheet background) sits flush against the map artwork (720x360, 2:1), which is
 * scaled to cover its box and centre-cropped. With `transparent`, the sheet background is left
 * transparent, so the portrait's own transparent parts stay transparent in the PNG.
 */
export const SHEET_H = 360;
export const PORTRAIT = SHEET_H;
export const MAP_W = 720;
export const SHEET_W = PORTRAIT + MAP_W;

/**
 * Source rect that fills a `w` x `h` box with `image` without distortion: the whole of one axis,
 * the centre of the other.
 */
export function coverCrop(iw: number, ih: number, w: number, h: number): { sx: number; sy: number; sw: number; sh: number } {
  if (iw * h > ih * w) {
    const sw = (ih * w) / h;
    return { sx: (iw - sw) / 2, sy: 0, sw, sh: ih };
  }
  const sh = (iw * h) / w;
  return { sx: 0, sy: (ih - sh) / 2, sw: iw, sh };
}

function drawCover(ctx: SKRSContext2D, image: Image, x: number, y: number, w: number, h: number): void {
  const { sx, sy, sw, sh } = coverCrop(image.width, image.height, w, h);
  ctx.drawImage(image, sx, sy, sw, sh, x, y, w, h);
}

/** Render one killer/map sheet. `missing` lists images drawn as placeholders. */
export async function renderMapSheet(a: {
  killer: Killer;
  map: GameMap;
  assetsRoot: string;
  transparent?: boolean;
}): Promise<{ canvas: Canvas; missing: string[] }> {
  const canvas = createCanvas(SHEET_W, SHEET_H);
  const ctx = canvas.getContext('2d');
  // The map art is up to 3840 px wide: downscale it with the best filter.
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (!a.transparent) {
    ctx.fillStyle = BG_COLOR;
    ctx.fillRect(0, 0, SHEET_W, SHEET_H);
  }
  const missing: string[] = [];

  const portrait = await loadImageCached(killerPortraitPath(a.assetsRoot, a.killer.slug));
  if (portrait) drawPortraitSquare(ctx, portrait, a.killer.slug, 0, 0, PORTRAIT);
  else {
    missing.push(`killer portrait "${a.killer.name}"`);
    ctx.fillStyle = PLACEHOLDER_COLOR;
    ctx.fillRect(0, 0, PORTRAIT, SHEET_H);
  }

  const mapImage = await loadImageCached(mapImagePath(a.assetsRoot, a.map.slug));
  if (mapImage) drawCover(ctx, mapImage, PORTRAIT, 0, MAP_W, SHEET_H);
  else {
    missing.push(`map "${a.map.name}"`);
    ctx.fillStyle = PLACEHOLDER_COLOR;
    ctx.fillRect(PORTRAIT, 0, MAP_W, SHEET_H);
  }

  return { canvas, missing };
}
