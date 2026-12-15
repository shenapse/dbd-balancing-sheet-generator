import path from 'node:path';
import { now } from '../clock.js';
import { SheetError } from '../errors.js';
import { mapSheetMetadata, type RunInfo } from '../metadata.js';
import { renderMapSheet } from '../render/map-sheet.js';
import { savePng } from '../render/primitives.js';
import { parseMapPairs } from '../rules/map-pairs.js';
import { loadYamlFile } from '../rules/yaml.js';
import type { RunCommand } from './types.js';

/** Filename part for a display name: apostrophes dropped, other non-alphanumeric runs -> `-`. */
const fileWord = (name: string): string =>
  name
    .replace(/['’]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

/**
 * Output filename of one pair, e.g. `The-Blight-Blood-Lodge-map.png`, or
 * `The-Blight-Blood-Lodge-map-transparent.png` for the transparent variant.
 */
export const mapSheetFileName = (killerName: string, mapName: string, transparent = false): string =>
  `${fileWord(killerName)}-${fileWord(mapName)}-map${transparent ? '-transparent' : ''}.png`;

/** `dbd-sheet maps`: one killer/map sheet per pair in each pairs file. */
export const run: RunCommand = async (opts, ctx) => {
  if (opts.files.length === 0) throw new SheetError('maps: no input files given.');
  if (opts.iconsOnly) throw new SheetError('--icons-only is not supported by "maps" (the sheet has no text).');
  const { catalog, assetsRoot, reporter } = ctx;
  const runInfo: RunInfo = { generator: ctx.generator, now: now() };
  const outDir = path.resolve(opts.out);
  const transparent = opts.transparent ?? false;

  for (const input of opts.files) {
    const abs = path.resolve(input);
    reporter.file(input);
    const doc = parseMapPairs(catalog, loadYamlFile(abs), abs);

    for (const { killer, map } of doc.pairs) {
      const sheet = await renderMapSheet({ killer, map, assetsRoot, transparent });
      const sheetPath = path.join(outDir, mapSheetFileName(killer.name, map.name, transparent));
      reporter.claim(input, sheetPath);
      await savePng(sheet.canvas, sheetPath, mapSheetMetadata(runInfo, { killer, map, transparent }));
      reporter.output(input, sheetPath);
      for (const m of sheet.missing) reporter.warn(`missing image (drawn as placeholder): ${m}`, input);
      reporter.log(`[${killer.name}] map: ${map.name}`);
    }
  }
};
