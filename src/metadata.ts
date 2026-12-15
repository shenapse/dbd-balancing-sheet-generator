import { RARITY, type GameMap, type Killer, type Perk, type PowerAddon } from './assets/catalog.js';
import type { BuildModel } from './rules/build-file.js';
import type { ClassifiedItemLimits } from './rules/item-limits.js';
import type { LimitBuckets } from './rules/perk-limits.js';
import { getPngText } from './png-text.js';
import type { Violation } from './report.js';

/**
 * Machine-readable data embedded in every sheet PNG (iTXt chunk {@link METADATA_KEYWORD}).
 *
 * It describes only the sheet and the generator: what the sheet shows, and which tool and assets
 * drew it. Nothing about the input files (paths, names, contents) and nothing from the
 * environment (directories, user, host) goes in. Spotting a stale sheet is up to the consumer,
 * by comparing its own input with `content`. See docs/metadata.md.
 */

/** PNG text keyword the metadata is stored under. */
export const METADATA_KEYWORD = 'dbd-sheet';
/** Schema identifier; bumped only for incompatible changes (fields are only added within one). */
export const METADATA_SCHEMA = 'dbd-sheet/v1';
export const TOOL_NAME = 'balancing-sheet-generator';
export const TOOL_REPOSITORY = 'https://github.com/shenapse/dbd-balancing-sheet-generator';

/** The tool build and the assets it drew from; the same for every sheet of a run. */
export interface GeneratorInfo {
  tool: {
    name: string;
    version: string;
    repository: string;
    /** Git commit the tool was built from; null when unknown (source checkouts). */
    revision: string | null;
  };
  assets: {
    /** Public URL of the dbd-assets repository; null for a local checkout. */
    repository: string | null;
    /** dbd-assets commit SHA; null when unknown. */
    ref: string | null;
  };
}

/** A catalog record: stable `slug` plus the canonical English `name`. */
export interface Ref {
  slug: string;
  name: string;
}

export type SheetKind =
  | 'killer-perks'
  | 'survivor-perks'
  | 'killer-addons'
  | 'items'
  | 'killer-builds'
  | 'survivor-builds'
  | 'killer-map';

/** Fields every sheet carries. They identify the sheet, so a sheet and its icons-only variant share them. */
interface Envelope extends GeneratorInfo {
  schema: typeof METADATA_SCHEMA;
  kind: SheetKind;
  iconsOnly: boolean;
  /** When the generator ran: ISO-8601 UTC, whole seconds. */
  generated: string;
  /** null only on a survivor build sheet without a killer. */
  killer: Ref | null;
  /** Balancing ruleset label; '' when the sheet shows none. */
  balancing: string;
}

export interface PerkSheetContent {
  /** Allowed perks, in the order the grid shows them. */
  perks: Ref[];
  /** Absent on icons-only sheets, which do not draw limits. */
  limits?: {
    /** Each listed perk may be brought by at most `max` members of `scope`; `perks` null = every perk. */
    duplicate: { scope: string; max: number; perks: Ref[] | null }[];
    /** `scope` may bring at most `max` perks of `perks` in total. */
    pick: { scope: string; max: number; perks: Ref[] }[];
    /** `perks` may not all be brought together within `scope`. */
    combo: { scope: string; perks: Ref[] }[];
  };
}

export interface AddonSheetContent {
  /** Allowed add-ons in sheet order: by rarity, then name. */
  addons: (Ref & { rarity: string })[];
}

export interface ItemSheetContent {
  /** Item types with at least one allowed item, in sheet order. */
  items: { type: Ref; variants: Ref[]; addons: Ref[] }[];
  /** Absent on icons-only sheets, which do not draw limits. */
  limits?: {
    /** Each listed item may be brought by at most `max` members of `scope`; `items` null = every item. */
    duplicate: { scope: string; max: number; items: Ref[] | null }[];
    /** `scope` may bring at most `max` items of `items` in total. */
    pick: { scope: string; max: number; items: Ref[] }[];
  };
}

export interface BuildSheetContent {
  /** Header title when the sheet shows a custom one, else null. */
  title: string | null;
  /** Build rows top to bottom. Empty slots are null. */
  rows: {
    perks: (Ref | null)[];
    offering: Ref | null;
    /** Always null on killer sheets. */
    item: Ref | null;
    addons: (Ref | null)[];
  }[];
  /** null when the sheet was drawn without rules (no violation status or outlines). */
  violations: Violation[] | null;
}

export interface MapSheetContent {
  /** The map shown next to the killer. */
  map: Ref;
  /** true when the sheet background is transparent (`--transparent`), false on the opaque sheet. */
  transparent: boolean;
}

export type SheetMetadata = Envelope &
  (
    | { kind: 'killer-perks' | 'survivor-perks'; content: PerkSheetContent }
    | { kind: 'killer-addons'; content: AddonSheetContent }
    | { kind: 'items'; content: ItemSheetContent }
    | { kind: 'killer-builds' | 'survivor-builds'; content: BuildSheetContent }
    | { kind: 'killer-map'; content: MapSheetContent }
  );

/** Per-run values shared by every sheet's envelope. */
export interface RunInfo {
  generator: GeneratorInfo;
  /** The run's clock reading. */
  now: Date;
}

const ref = (r: { slug: string; name: string }): Ref => ({ slug: r.slug, name: r.name });
const refOrNull = (r: { slug: string; name: string } | null | undefined): Ref | null => (r ? ref(r) : null);

/** ISO-8601 UTC without milliseconds. */
const isoSeconds = (d: Date): string => d.toISOString().replace(/\.\d+Z$/, 'Z');

function envelope(run: RunInfo, kind: SheetKind, iconsOnly: boolean, killer: Killer | null, balancing: string): Envelope {
  return {
    schema: METADATA_SCHEMA,
    tool: { ...run.generator.tool },
    assets: { ...run.generator.assets },
    kind,
    iconsOnly,
    generated: isoSeconds(run.now),
    killer: refOrNull(killer),
    balancing,
  };
}

/** Metadata of a perk sheet; `limits` are only described when the sheet draws them. */
export function perkSheetMetadata(
  run: RunInfo,
  a: { side: 'killer' | 'survivor'; killer: Killer; balancing: string; perks: Perk[]; limits: LimitBuckets; iconsOnly: boolean },
): SheetMetadata {
  const content: PerkSheetContent = { perks: a.perks.map(ref) };
  if (!a.iconsOnly) {
    content.limits = {
      duplicate: a.limits.duplicate.map((l) => ({ scope: l.scope, max: l.max, perks: l.perks?.map(ref) ?? null })),
      pick: a.limits.pick.map((l) => ({ scope: l.scope, max: l.max, perks: (l.perks ?? []).map(ref) })),
      combo: a.limits.combo.map((l) => ({ scope: l.scope, perks: (l.perks ?? []).map(ref) })),
    };
  }
  return {
    ...envelope(run, a.side === 'killer' ? 'killer-perks' : 'survivor-perks', a.iconsOnly, a.killer, a.balancing),
    kind: a.side === 'killer' ? 'killer-perks' : 'survivor-perks',
    content,
  };
}

/** Metadata of a power add-on sheet; `addons` must already be in sheet order. */
export function addonSheetMetadata(
  run: RunInfo,
  a: { killer: Killer; balancing: string; addons: PowerAddon[]; iconsOnly: boolean },
): SheetMetadata {
  return {
    ...envelope(run, 'killer-addons', a.iconsOnly, a.killer, a.balancing),
    kind: 'killer-addons',
    content: { addons: a.addons.map((x) => ({ ...ref(x), rarity: RARITY[x.rarity] ?? String(x.rarity) })) },
  };
}

/** Metadata of an item sheet; `groups` are the rendered item groups, in sheet order. */
export function itemSheetMetadata(
  run: RunInfo,
  a: {
    killer: Killer;
    balancing: string;
    groups: { item: { slug: string; name: string }; variants: Ref[]; addons: Ref[] }[];
    limits: ClassifiedItemLimits;
    iconsOnly: boolean;
  },
): SheetMetadata {
  const content: ItemSheetContent = {
    items: a.groups.map((g) => ({ type: ref(g.item), variants: g.variants.map(ref), addons: g.addons.map(ref) })),
  };
  if (!a.iconsOnly) {
    content.limits = {
      duplicate: a.limits.duplicate.map((l) => ({ scope: l.scope, max: l.max, items: l.items?.map(ref) ?? null })),
      pick: a.limits.pick.map((l) => ({ scope: l.scope, max: l.max, items: (l.items ?? []).map(ref) })),
    };
  }
  return { ...envelope(run, 'items', a.iconsOnly, a.killer, a.balancing), kind: 'items', content };
}

/** Metadata of a build sheet. `violations` (null without rules) in the `--json` summary's shape. */
export function buildSheetMetadata(
  run: RunInfo,
  a: { model: BuildModel; violations: Violation[] | null; iconsOnly: boolean },
): SheetMetadata {
  const { model } = a;
  const kind = model.isSurvivorSheet ? 'survivor-builds' : 'killer-builds';
  return {
    ...envelope(run, kind, a.iconsOnly, model.killer, model.balancing),
    kind,
    content: {
      title: model.title || null,
      rows: model.rows.map((r) => ({
        perks: r.perks.map(refOrNull),
        offering: refOrNull(r.offering),
        item: refOrNull(r.item),
        addons: r.addons.map(refOrNull),
      })),
      violations: a.violations,
    },
  };
}

/** Metadata of a killer/map sheet. The sheet shows no balancing label, so `balancing` is ''. */
export function mapSheetMetadata(run: RunInfo, a: { killer: Killer; map: GameMap; transparent: boolean }): SheetMetadata {
  return {
    ...envelope(run, 'killer-map', false, a.killer, ''),
    kind: 'killer-map',
    content: { map: ref(a.map), transparent: a.transparent },
  };
}

/** Serialized form stored in the PNG. */
export const serializeMetadata = (m: SheetMetadata): string => JSON.stringify(m);

/** The metadata embedded in a PNG, or null if it has none. Throws if the file is not a PNG or the JSON is broken. */
export function readMetadata(png: Buffer): unknown {
  const text = getPngText(png, METADATA_KEYWORD);
  return text === null ? null : (JSON.parse(text) as unknown);
}
