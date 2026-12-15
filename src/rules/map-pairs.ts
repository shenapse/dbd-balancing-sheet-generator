import { z } from 'zod';
import type { Catalog, GameMap, Killer } from '../assets/catalog.js';
import { SheetError } from '../errors.js';
import { findKiller, findMap } from '../match/lookup.js';
import { formatZodError } from './yaml.js';

/** One `{ killer, map }` entry; unknown keys are rejected so a typo does not go unnoticed. */
const pairSchema = z.strictObject({
  killer: z.string().min(1),
  map: z.string().min(1),
});

/**
 * Killer/map pairs file: only `pairs:` (at least one). There is no `balancing:` label: the sheet
 * draws no text, and its metadata holds only what the sheet shows.
 */
export const mapPairsSchema = z.strictObject({
  pairs: z.array(pairSchema).min(1),
});

/** A pair resolved against the catalog. */
export interface MapPair {
  killer: Killer;
  map: GameMap;
}

/** Parsed and resolved pairs file. */
export interface MapPairsDoc {
  /** In file order. */
  pairs: MapPair[];
}

/**
 * Validate a loaded YAML document (see loadYamlFile) as a pairs file and resolve its names.
 * @throws SheetError on a non-object document, a schema violation, or an unknown or ambiguous name
 */
export function parseMapPairs(cat: Catalog, doc: unknown, source: string): MapPairsDoc {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    throw new SheetError(`File "${source}" does not contain a YAML object.`);
  }
  const r = mapPairsSchema.safeParse(doc);
  if (!r.success) throw new SheetError(formatZodError(source, r.error));
  const pairs = r.data.pairs.map((p, i) => {
    const killer = findKiller(cat, p.killer);
    if (!killer) throw new SheetError(`${source}: pairs[${i}].killer: Unknown killer "${p.killer}". No matching killer in dbd-assets.`);
    const map = findMap(cat, p.map);
    if (!map) throw new SheetError(`${source}: pairs[${i}].map: Unknown map "${p.map}". No matching map in dbd-assets.`);
    return { killer, map };
  });
  const seen = new Map<string, number>();
  pairs.forEach(({ killer, map }, i) => {
    const key = `${killer.slug}\n${map.slug}`;
    const first = seen.get(key);
    if (first !== undefined) {
      throw new SheetError(`${source}: pairs[${i}]: ${killer.name} on ${map.name} is already listed at pairs[${first}].`);
    }
    seen.set(key, i);
  });
  return { pairs };
}
