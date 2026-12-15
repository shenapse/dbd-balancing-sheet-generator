import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadImage } from '@napi-rs/canvas';
import { describe, expect, it } from 'vitest';
import { mapSheetFileName, run } from '../src/commands/maps.js';
import { SheetError } from '../src/errors.js';
import { readMetadata } from '../src/metadata.js';
import { coverCrop, SHEET_H, SHEET_W } from '../src/render/map-sheet.js';
import { Reporter } from '../src/report.js';
import { parseMapPairs } from '../src/rules/map-pairs.js';
import { loadYamlFile } from '../src/rules/yaml.js';
import { cat, generator, root } from './helpers.js';

const fx = (n: string) => path.resolve('test/fixtures/maps', n);
const newReporter = () => new Reporter({ tool: 't', version: '0', assetsRef: null, command: 'maps' }, true);
const opts = (files: string[], out: string, iconsOnly = false) => ({ files, out, iconsOnly, json: false, strict: false });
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

  it('file names drop apostrophes and join words with dashes', () => {
    expect(mapSheetFileName('The Blight', 'Blood Lodge')).toBe('The-Blight-Blood-Lodge-map.png');
    expect(mapSheetFileName('The Trapper', "Wrecker's Yard")).toBe('The-Trapper-Wreckers-Yard-map.png');
    expect(mapSheetFileName('The Nurse', 'Coal Tower 1')).toBe('The-Nurse-Coal-Tower-1-map.png');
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
      content: { map: { slug: 'coal-tower-1', name: 'Coal Tower 1' } },
    });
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
