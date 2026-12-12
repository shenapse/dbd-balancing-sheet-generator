import zlib from 'node:zlib';

/**
 * Minimal PNG text-chunk support: write and read one iTXt (international text, UTF-8) chunk by
 * keyword. @napi-rs/canvas cannot attach text when encoding, so the chunk is spliced into the
 * encoded bytes.
 */

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

interface Chunk {
  type: string;
  /** Offset of the chunk's length field. */
  start: number;
  /** Offset just past the chunk's CRC. */
  end: number;
  data: Buffer;
}

function* chunks(png: Buffer): Generator<Chunk> {
  if (png.length < SIGNATURE.length || !png.subarray(0, SIGNATURE.length).equals(SIGNATURE)) {
    throw new Error('not a PNG file');
  }
  let pos = SIGNATURE.length;
  while (pos + 12 <= png.length) {
    const length = png.readUInt32BE(pos);
    const end = pos + 12 + length;
    if (end > png.length) throw new Error('truncated PNG file');
    const type = png.toString('latin1', pos + 4, pos + 8);
    yield { type, start: pos, end, data: png.subarray(pos + 8, pos + 8 + length) };
    if (type === 'IEND') return;
    pos = end;
  }
  throw new Error('truncated PNG file');
}

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(data, zlib.crc32(head.subarray(4))), 0);
  return Buffer.concat([head, data, crc]);
}

function checkKeyword(keyword: string): void {
  if (!/^[\x20-\x7e]{1,79}$/.test(keyword) || keyword !== keyword.trim() || keyword.includes('  ')) {
    throw new Error(`invalid PNG text keyword ${JSON.stringify(keyword)}`);
  }
}

/** Keyword and text of an iTXt chunk, or null if it is malformed. */
function parseITXt(data: Buffer): { keyword: string; text: string } | null {
  const k = data.indexOf(0);
  if (k < 1 || k + 3 > data.length) return null;
  const compressed = data[k + 1] === 1;
  const lang = data.indexOf(0, k + 3);
  if (lang === -1) return null;
  const translated = data.indexOf(0, lang + 1);
  if (translated === -1) return null;
  const body = data.subarray(translated + 1);
  return {
    keyword: data.toString('latin1', 0, k),
    text: (compressed ? zlib.inflateSync(body) : body).toString('utf8'),
  };
}

/**
 * Return `png` with an uncompressed iTXt chunk `keyword` = `text` placed right after IHDR, so
 * readers that stop at the image data still see it. An existing chunk with the same keyword is
 * replaced.
 */
export function setPngText(png: Buffer, keyword: string, text: string): Buffer {
  checkKeyword(keyword);
  const all = [...chunks(png)];
  if (all[0]?.type !== 'IHDR') throw new Error('PNG file does not start with IHDR');
  const data = Buffer.concat([
    Buffer.from(keyword, 'latin1'),
    Buffer.from([0, 0, 0]), // keyword terminator, compression flag, compression method
    Buffer.from([0, 0]), // empty language tag and translated keyword
    Buffer.from(text, 'utf8'),
  ]);
  const parts: Buffer[] = [png.subarray(0, all[0].end), chunk('iTXt', data)];
  for (const c of all.slice(1)) {
    if (c.type === 'iTXt' && parseITXt(c.data)?.keyword === keyword) continue;
    parts.push(png.subarray(c.start, c.end));
  }
  return Buffer.concat(parts);
}

/** Text of the first iTXt chunk named `keyword`, or null if there is none. Throws if `png` is not a PNG. */
export function getPngText(png: Buffer, keyword: string): string | null {
  for (const c of chunks(png)) {
    if (c.type !== 'iTXt') continue;
    const t = parseITXt(c.data);
    if (t?.keyword === keyword) return t.text;
  }
  return null;
}
