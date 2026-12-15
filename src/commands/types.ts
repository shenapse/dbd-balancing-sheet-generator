import type { Catalog } from '../assets/catalog.js';
import type { GeneratorInfo } from '../metadata.js';
import type { Reporter } from '../report.js';

/** Parsed shared CLI flags. */
export interface CommandOptions {
  /** Positional input files (YAML). */
  files: string[];
  /** Output directory (default `./output`). */
  out: string;
  /** Icon columns (perk/add-on sheets); undefined = command default. */
  columns?: number;
  /** `--rules` file (builds). */
  rules?: string;
  /** `--universes-dir` (perks/builds). */
  universesDir?: string;
  iconsOnly: boolean;
  /** `--transparent` (maps): leave the portrait background transparent. */
  transparent?: boolean;
  json: boolean;
  strict: boolean;
}

/** Shared services handed to every command. */
export interface CommandContext {
  catalog: Catalog;
  /** Absolute dbd-assets root (pass to the *ImagePath helpers). */
  assetsRoot: string;
  reporter: Reporter;
  /** Tool build and assets, embedded in every sheet's metadata. */
  generator: GeneratorInfo;
}

/** Signature each src/commands/<name>.ts must export. */
export type RunCommand = (opts: CommandOptions, ctx: CommandContext) => Promise<void>;
