import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { SheetError } from '../errors.js';
import { readMetadata } from '../metadata.js';

/**
 * `dbd-sheet inspect <sheet.png...>`: print the metadata embedded in each sheet as a JSON array
 * of `{ "file": <path as given>, "metadata": {...} }` on stdout. Needs no assets.
 * @returns the exit code
 * @throws SheetError when a file cannot be read, is not a PNG, or carries no metadata
 */
export function inspect(argv: string[], usage: string): number {
  let values, positionals;
  try {
    ({ values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: { help: { type: 'boolean', short: 'h', default: false } },
    }));
  } catch (e) {
    throw new SheetError(`${(e as Error).message}\n\nUsage: dbd-sheet inspect <sheet.png...>`);
  }
  if (values.help) {
    process.stdout.write(usage);
    return 0;
  }
  if (positionals.length === 0) throw new SheetError('inspect: no input files given.\n\nUsage: dbd-sheet inspect <sheet.png...>');

  const result = positionals.map((file) => ({ file, metadata: inspectFile(file) }));
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  return 0;
}

/** The metadata embedded in `file`. */
export function inspectFile(file: string): unknown {
  let png: Buffer;
  try {
    png = fs.readFileSync(file);
  } catch (e) {
    throw new SheetError(`Cannot read "${file}": ${(e as NodeJS.ErrnoException).code ?? (e as Error).message}.`);
  }
  let metadata: unknown;
  try {
    metadata = readMetadata(png);
  } catch (e) {
    throw new SheetError(`"${file}": ${(e as Error).message}.`);
  }
  if (metadata === null) {
    throw new SheetError(`"${file}" carries no sheet metadata (not made by dbd-sheet, or by a version from before it was added).`);
  }
  return metadata;
}
