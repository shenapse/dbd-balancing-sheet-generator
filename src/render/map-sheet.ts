import { createCanvas, type Canvas, type Image, type SKRSContext2D } from '@napi-rs/canvas';
import type { GameMap, Killer } from '../assets/catalog.js';
import { drawPortraitSquare, killerPortraitPath, loadImageCached, mapImagePath } from '../assets/images.js';
import { BG_COLOR, PLACEHOLDER_COLOR } from './theme.js';

/**
 * Killer/map sheet: 1080x360 (1:3), no text and no decoration. The killer's square portrait crop
 * (360x360, on the sheet background) sits on the left, the map artwork on the right. The two are
 * crossfaded instead of meeting at a hard edge: the map extends BLEND px under the portrait and
 * fades in from transparent over 2 * BLEND px centred on the seam, and the portrait's last BLEND px
 * fade out. With `transparent`, the sheet background is left transparent, so the portrait's own
 * transparent parts (and the faded-out ends of both layers) stay transparent in the PNG.
 */
export const SHEET_H = 360;
export const PORTRAIT = SHEET_H;
export const MAP_W = 720;
export const SHEET_W = PORTRAIT + MAP_W;
/** Half-width of the crossfade band around the seam at x = PORTRAIT. */
export const BLEND = 120;
/** The map's box: from BLEND px left of the seam to the right edge. */
export const MAP_X = PORTRAIT - BLEND;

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

/** Smoothstep: an ease-in-out ramp from 0 to 1, so the fade has no visible start or end line. */
export function smoothstep(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
}

function drawCover(ctx: SKRSContext2D, image: Image, x: number, y: number, w: number, h: number): void {
  const { sx, sy, sw, sh } = coverCrop(image.width, image.height, w, h);
  ctx.drawImage(image, sx, sy, sw, sh, x, y, w, h);
}

/** A sheet-sized layer to draw one image into before it is faded and composited. */
function newLayer(): { layer: Canvas; ctx: SKRSContext2D } {
  const layer = createCanvas(SHEET_W, SHEET_H);
  const ctx = layer.getContext('2d');
  // The map art is up to 3840 px wide: downscale it with the best filter.
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return { layer, ctx };
}

/**
 * Multiply the layer's alpha by a horizontal ramp: `from` at x0 to `to` at x1 (smoothstep-eased),
 * held at `from` left of x0 and at `to` right of x1.
 */
function fadeLayer(ctx: SKRSContext2D, x0: number, x1: number, from: number, to: number): void {
  const g = ctx.createLinearGradient(x0, 0, x1, 0);
  const STOPS = 16;
  for (let i = 0; i <= STOPS; i++) {
    const t = i / STOPS;
    g.addColorStop(t, `rgba(0, 0, 0, ${from + (to - from) * smoothstep(t)})`);
  }
  ctx.globalCompositeOperation = 'destination-in';
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, SHEET_W, SHEET_H);
  ctx.globalCompositeOperation = 'source-over';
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
  if (!a.transparent) {
    ctx.fillStyle = BG_COLOR;
    ctx.fillRect(0, 0, SHEET_W, SHEET_H);
  }
  const missing: string[] = [];

  // Map first, under the portrait: transparent at MAP_X, fully opaque from PORTRAIT + BLEND.
  const map = newLayer();
  const mapImage = await loadImageCached(mapImagePath(a.assetsRoot, a.map.slug));
  if (mapImage) drawCover(map.ctx, mapImage, MAP_X, 0, SHEET_W - MAP_X, SHEET_H);
  else {
    missing.push(`map "${a.map.name}"`);
    map.ctx.fillStyle = PLACEHOLDER_COLOR;
    map.ctx.fillRect(MAP_X, 0, SHEET_W - MAP_X, SHEET_H);
  }
  fadeLayer(map.ctx, MAP_X, PORTRAIT + BLEND, 0, 1);
  ctx.drawImage(map.layer, 0, 0);

  // Portrait on top, its right edge fading out over the map.
  const portrait = newLayer();
  const portraitImage = await loadImageCached(killerPortraitPath(a.assetsRoot, a.killer.slug));
  if (portraitImage) drawPortraitSquare(portrait.ctx, portraitImage, a.killer.slug, 0, 0, PORTRAIT);
  else {
    missing.push(`killer portrait "${a.killer.name}"`);
    portrait.ctx.fillStyle = PLACEHOLDER_COLOR;
    portrait.ctx.fillRect(0, 0, PORTRAIT, SHEET_H);
  }
  fadeLayer(portrait.ctx, PORTRAIT - BLEND, PORTRAIT, 1, 0);
  ctx.drawImage(portrait.layer, 0, 0);

  return { canvas, missing };
}
