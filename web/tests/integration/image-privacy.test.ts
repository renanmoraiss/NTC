import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import exifr from 'exifr';
import { expect, it } from 'vitest';

function webpExif(bytes: Buffer) {
  // WebP armazena o bloco EXIF em um contêiner RIFF, alinhado a dois bytes.
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const length = bytes.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (bytes.toString('ascii', offset, offset + 4) === 'EXIF') {
      const tiff = bytes.toString('ascii', start, start + 6) === 'Exif\0\0' ? start + 6 : start;
      return bytes.subarray(tiff, start + length);
    }
    offset = start + length + (length % 2);
  }
}

it('imagens públicas JPEG, PNG e WebP não expõem coordenadas EXIF', async () => {
  const root = join(process.cwd(), 'public', 'images');
  for (const path of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
    if (!/\.(jpe?g|png|webp)$/i.test(path)) continue;
    const bytes = readFileSync(join(root, path));
    const source = /\.webp$/i.test(path) ? webpExif(bytes) : bytes;
    if (!source) continue;
    const tags = await exifr.parse(source, {
      pick: ['GPSLatitude', 'GPSLongitude', 'GPSDestLatitude', 'GPSDestLongitude'],
    });
    expect(Boolean(tags && Object.keys(tags).length), path).toBe(false);
  }
});
