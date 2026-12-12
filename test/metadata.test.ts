import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { publicRepositoryUrl, readAssetsRepository } from '../src/assets/root.js';
import { inspectFile } from '../src/commands/inspect.js';
import { SheetError } from '../src/errors.js';
import { METADATA_KEYWORD, readMetadata } from '../src/metadata.js';
import { getPngText, setPngText } from '../src/png-text.js';
import { savePng } from '../src/render/primitives.js';
import { runInfo } from './generator.js';

async function samplePng(): Promise<Buffer> {
  const canvas = createCanvas(3, 2);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ff0000';
  ctx.fillRect(0, 0, 3, 2);
  return canvas.encode('png');
}

/** Chunk types of a PNG in file order. */
function chunkTypes(png: Buffer): string[] {
  const types: string[] = [];
  for (let pos = 8; pos < png.length; ) {
    const len = png.readUInt32BE(pos);
    types.push(png.toString('latin1', pos + 4, pos + 8));
    pos += 12 + len;
  }
  return types;
}

describe('PNG text chunks', () => {
  it('round-trips UTF-8 text right after IHDR, with valid CRCs, keeping the image', async () => {
    const png = await samplePng();
    const text = JSON.stringify({ name: 'Déjà Vu', note: 'ペルク' });
    const out = setPngText(png, 'dbd-sheet', text);
    expect(getPngText(out, 'dbd-sheet')).toBe(text);
    expect(getPngText(out, 'other')).toBeNull();
    expect(chunkTypes(out).slice(0, 2)).toEqual(['IHDR', 'iTXt']);
    // Every chunk's CRC covers its type and data.
    for (let pos = 8; pos < out.length; ) {
      const len = out.readUInt32BE(pos);
      const crc = zlib.crc32(out.subarray(pos + 4, pos + 8 + len));
      expect(out.readUInt32BE(pos + 8 + len)).toBe(crc);
      pos += 12 + len;
    }
    const img = await loadImage(out);
    expect([img.width, img.height]).toEqual([3, 2]);
  });

  it('replaces an existing chunk with the same keyword and keeps others', async () => {
    const png = setPngText(setPngText(await samplePng(), 'a', 'one'), 'b', 'two');
    const out = setPngText(png, 'a', 'three');
    expect(getPngText(out, 'a')).toBe('three');
    expect(getPngText(out, 'b')).toBe('two');
    expect(chunkTypes(out).filter((t) => t === 'iTXt')).toHaveLength(2);
  });

  it('reads compressed iTXt chunks written by other tools', async () => {
    const png = await samplePng();
    const data = Buffer.concat([Buffer.from('k\0\x01\0\0\0', 'latin1'), zlib.deflateSync(Buffer.from('zipped'))]);
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write('iTXt', 4, 'latin1');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(data, zlib.crc32(head.subarray(4))), 0);
    const out = Buffer.concat([png.subarray(0, 33), head, data, crc, png.subarray(33)]);
    expect(getPngText(out, 'k')).toBe('zipped');
  });

  it('rejects non-PNG input and bad keywords', async () => {
    expect(() => getPngText(Buffer.from('not a png'), 'k')).toThrow(/not a PNG/);
    const truncated = (await samplePng()).subarray(0, 40);
    expect(() => getPngText(truncated, 'k')).toThrow(/truncated/);
    expect(() => setPngText(Buffer.alloc(0), 'k', 'x')).toThrow(/not a PNG/);
    for (const bad of ['', ' lead', 'x'.repeat(80), 'ü']) {
      expect(() => setPngText(Buffer.alloc(0), bad, 'x')).toThrow(/keyword/);
    }
  });
});

describe('sheet metadata in files', () => {
  let tmp: string | undefined;
  afterEach(() => {
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
    tmp = undefined;
  });

  it('savePng embeds it and inspect reads it back; files without it are errors', async () => {
    const dir = (tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-meta-')));
    const meta = {
      schema: 'dbd-sheet/v1' as const,
      ...runInfo.generator,
      kind: 'killer-addons' as const,
      iconsOnly: false,
      generated: '2026-01-01T12:00:00Z',
      killer: { slug: 'the-trapper', name: 'The Trapper' },
      balancing: '',
      content: { addons: [] },
    };
    const file = path.join(dir, 'sheet.png');
    await savePng(createCanvas(4, 4), file, meta);
    expect(readMetadata(fs.readFileSync(file))).toEqual(meta);
    expect(inspectFile(file)).toEqual(meta);

    const plain = path.join(dir, 'plain.png');
    fs.writeFileSync(plain, await samplePng());
    expect(() => inspectFile(plain)).toThrow(SheetError);
    expect(() => inspectFile(plain)).toThrow(/carries no sheet metadata/);
    const text = path.join(dir, 'x.yaml');
    fs.writeFileSync(text, 'killer: x');
    expect(() => inspectFile(text)).toThrow(/not a PNG/);
    expect(() => inspectFile(path.join(dir, 'missing.png'))).toThrow(/ENOENT/);
    const broken = path.join(dir, 'broken.png');
    fs.writeFileSync(broken, setPngText(await samplePng(), METADATA_KEYWORD, '{'));
    expect(() => inspectFile(broken)).toThrow(SheetError);
  });
});

describe('assets repository', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('publishes URLs without credentials, query or fragment', () => {
    expect(publicRepositoryUrl('https://github.com/shenapse/dbd-assets.git')).toBe('https://github.com/shenapse/dbd-assets.git');
    expect(publicRepositoryUrl('https://user:tok@github.com/o/r/?x=1#f')).toBe('https://github.com/o/r');
    expect(publicRepositoryUrl('https://ghp_secret@git.example.com:8443/o/r')).toBe('https://git.example.com:8443/o/r');
    expect(publicRepositoryUrl('ssh://git@github.com/o/r.git')).toBe('ssh://github.com/o/r.git');
    expect(publicRepositoryUrl('git@github.com:o/r.git')).toBe('ssh://github.com/o/r.git');
    expect(publicRepositoryUrl('  https://github.com/o/r\n')).toBe('https://github.com/o/r');
  });

  it('never publishes local paths', () => {
    for (const local of ['/home/alice/dbd-assets', '../dbd-assets', 'C:\\Users\\alice\\assets', 'file:///home/alice/a', '']) {
      expect(publicRepositoryUrl(local)).toBeNull();
    }
  });

  it('reads a remote DBD_ASSETS_ROOT, else <root>/.source; a local checkout gives null', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-src-'));
    try {
      vi.stubEnv('DBD_ASSETS_ROOT', 'https://me:pw@github.com/me/fork.git');
      expect(readAssetsRepository(root)).toBe('https://github.com/me/fork.git');
      vi.stubEnv('DBD_ASSETS_ROOT', root);
      expect(readAssetsRepository(root)).toBeNull();
      fs.writeFileSync(path.join(root, '.source'), 'https://github.com/shenapse/dbd-assets\n');
      expect(readAssetsRepository(root)).toBe('https://github.com/shenapse/dbd-assets');
      fs.writeFileSync(path.join(root, '.source'), '/home/alice/dbd-assets\n');
      expect(readAssetsRepository(root)).toBeNull();
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
