import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { describe, expect, it } from 'vitest';
import { mapSheetFileName, run } from '../src/commands/maps.js';
import { SheetError } from '../src/errors.js';
import { readMetadata } from '../src/metadata.js';
import { BLEND, coverCrop, PORTRAIT, SHEET_H, SHEET_W, smoothstep } from '../src/render/map-sheet.js';
import { Reporter } from '../src/report.js';
import { parseMapPairs } from '../src/rules/map-pairs.js';
import { loadYamlFile } from '../src/rules/yaml.js';
import { cat, generator, root } from './helpers.js';

const fx = (n: string) => path.resolve('test/fixtures/maps', n);
const newReporter = () => new Reporter({ tool: 't', version: '0', assetsRef: null, command: 'maps' }, true);
const opts = (files: string[], out: string, iconsOnly = false, transparent = false) => ({
  files,
  out,
  iconsOnly,
  json: false,
  strict: false,
  transparent,
});
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'maps-'));

describe('pairs file', () => {
  it('resolves killers and maps through aliases, in file order', () => {
    const doc = parseMapPairs(cat, loadYamlFile(fx('pairs.yaml')), 'f');
    expect(doc.pairs.map((p) => [p.killer.slug, p.map.slug])).toEqual([
      ['the-blight', 'blood-lodge'],
      ['the-good-guy', 'coal-tower-1'],
    ]);
  });

  it('rejects bad documents', () => {
    const p = (doc: unknown) => () => parseMapPairs(cat, doc, 'f');
    expect(p([])).toThrow(/YAML object/);
    expect(p({ pairs: [] })).toThrow(SheetError);
    expect(p({ killer: 'Trapper', pairs: [{ killer: 'Trapper', map: 'RPD' }] })).toThrow(/killer/);
    // No balancing label: the sheet has no text to show it.
    expect(p({ balancing: 'x', pairs: [{ killer: 'Trapper', map: 'RPD' }] })).toThrow(/balancing/);
    expect(p({ pairs: [{ killer: 'Trapper', map: 'RPD', offering: 'x' }] })).toThrow(/offering/);
    expect(p({ pairs: [{ killer: 'Trapper' }] })).toThrow(/pairs\[0\]\.map/);
    expect(p({ pairs: [{ killer: 'Nobody', map: 'RPD' }] })).toThrow(/pairs\[0\]\.killer: Unknown killer "Nobody"/);
    expect(p({ pairs: [{ killer: 'Trapper', map: 'Nowhere' }] })).toThrow(/pairs\[0\]\.map: Unknown map "Nowhere"/);
  });

  it('rejects a pair listed twice, also under another name', () => {
    const doc = { pairs: [{ killer: 'Trapper', map: 'CT1' }, { killer: 'Blight', map: 'CT1' }, { killer: 'The Trapper', map: 'Coal Tower 1' }] };
    expect(() => parseMapPairs(cat, doc, 'f')).toThrow(/pairs\[2\]: The Trapper on Coal Tower 1 is already listed at pairs\[0\]/);
  });
});

describe('map sheet geometry', () => {
  it('coverCrop keeps the centre of the longer axis', () => {
    expect(coverCrop(3840, 2160, 720, 360)).toEqual({ sx: 0, sy: 120, sw: 3840, sh: 1920 });
    expect(coverCrop(3000, 1000, 720, 360)).toEqual({ sx: 500, sy: 0, sw: 2000, sh: 1000 });
    expect(coverCrop(2000, 1000, 720, 360)).toEqual({ sx: 0, sy: 0, sw: 2000, sh: 1000 });
  });

  it('smoothstep eases from 0 to 1 and clamps outside', () => {
    expect([smoothstep(-1), smoothstep(0), smoothstep(0.5), smoothstep(1), smoothstep(2)]).toEqual([0, 0, 0.5, 1, 1]);
  });

  it('file names drop apostrophes and join words with dashes', () => {
    expect(mapSheetFileName('The Blight', 'Blood Lodge')).toBe('The-Blight-Blood-Lodge-map.png');
    expect(mapSheetFileName('The Trapper', "Wrecker's Yard")).toBe('The-Trapper-Wreckers-Yard-map.png');
    expect(mapSheetFileName('The Nurse', 'Coal Tower 1')).toBe('The-Nurse-Coal-Tower-1-map.png');
    expect(mapSheetFileName('The Nurse', 'Coal Tower 1', true)).toBe('The-Nurse-Coal-Tower-1-map-transparent.png');
  });
});

describe('maps command', () => {
  it('writes one 1080x360 sheet per pair with its metadata', async () => {
    const out = tmp();
    const reporter = newReporter();
    await run(opts([fx('pairs.yaml')], out), { catalog: cat, assetsRoot: root, reporter, generator });
    const files = ['The-Blight-Blood-Lodge-map.png', 'The-Good-Guy-Coal-Tower-1-map.png'];
    expect(reporter.files[0]!.outputs).toEqual(files.map((f) => path.join(out, f)));
    expect(reporter.files[0]!.warnings).toEqual([]);
    for (const f of files) {
      const img = await loadImage(path.join(out, f));
      expect([img.width, img.height]).toEqual([SHEET_W, SHEET_H]);
    }
    expect(SHEET_W / SHEET_H).toBe(3);
    const meta = readMetadata(fs.readFileSync(path.join(out, files[1]!))) as Record<string, unknown>;
    expect(meta).toMatchObject({
      kind: 'killer-map',
      iconsOnly: false,
      killer: { slug: 'the-good-guy', name: 'The Good Guy' },
      balancing: '',
      content: { map: { slug: 'coal-tower-1', name: 'Coal Tower 1' }, transparent: false },
    });
  });

  it('--transparent leaves the portrait background transparent and keeps the map opaque past the blend', async () => {
    const pixels = async (file: string) => {
      const img = await loadImage(file);
      const c = createCanvas(img.width, img.height);
      c.getContext('2d').drawImage(img, 0, 0);
      return c.getContext('2d').getImageData(0, 0, img.width, img.height).data;
    };
    const alphaCounts = (data: Uint8ClampedArray, x0: number, x1: number) => {
      let clear = 0;
      let opaque = 0;
      for (let y = 0; y < SHEET_H; y++) {
        for (let x = x0; x < x1; x++) {
          const a = data[(y * SHEET_W + x) * 4 + 3]!;
          if (a === 0) clear++;
          else if (a === 255) opaque++;
        }
      }
      return { clear, opaque, total: (x1 - x0) * SHEET_H };
    };

    const out = tmp();
    const reporter = newReporter();
    await run(opts([fx('pairs.yaml')], out, false, true), { catalog: cat, assetsRoot: root, reporter, generator });
    const file = path.join(out, 'The-Blight-Blood-Lodge-map-transparent.png');
    expect(reporter.files[0]!.outputs).toEqual([
      file,
      path.join(out, 'The-Good-Guy-Coal-Tower-1-map-transparent.png'),
    ]);
    const data = await pixels(file);
    const portrait = alphaCounts(data, 0, SHEET_H);
    // Around the figure nothing is drawn; the figure itself is visible (the Blight's art is
    // slightly translucent throughout, so "visible" is alpha > 0, not 255).
    expect(portrait.clear).toBeGreaterThan(0);
    expect(portrait.clear).toBeLessThan(portrait.total);
    const mapArea = alphaCounts(data, PORTRAIT + BLEND, SHEET_W);
    expect(mapArea.opaque).toBe(mapArea.total);
    // At the seam the portrait has faded out and the map is half faded in, on every row.
    for (let y = 0; y < SHEET_H; y++) {
      const a = data[(y * SHEET_W + PORTRAIT) * 4 + 3]!;
      expect(Math.abs(a - 128)).toBeLessThanOrEqual(4);
    }

    // The opaque sheet has no transparent pixel at all.
    await run(opts([fx('pairs.yaml')], out), { catalog: cat, assetsRoot: root, reporter: newReporter(), generator });
    const opaque = await pixels(path.join(out, 'The-Blight-Blood-Lodge-map.png'));
    expect(alphaCounts(opaque, 0, SHEET_W).opaque).toBe(SHEET_W * SHEET_H);

    const meta = readMetadata(fs.readFileSync(file)) as Record<string, unknown>;
    expect(meta).toMatchObject({ kind: 'killer-map', content: { transparent: true } });
  });

  it('rejects --icons-only and missing inputs', async () => {
    const ctx = { catalog: cat, assetsRoot: root, reporter: newReporter(), generator };
    await expect(run(opts([fx('pairs.yaml')], tmp(), true), ctx)).rejects.toThrow(/--icons-only is not supported/);
    await expect(run(opts([], tmp()), ctx)).rejects.toThrow(/no input files/);
  });

  it('refuses two inputs writing the same sheet', async () => {
    const out = tmp();
    const copy = path.join(out, 'copy.yaml');
    fs.copyFileSync(fx('pairs.yaml'), copy);
    const ctx = { catalog: cat, assetsRoot: root, reporter: newReporter(), generator };
    await expect(run(opts([fx('pairs.yaml'), copy], out), ctx)).rejects.toThrow(/would be written twice/);
  });
});
