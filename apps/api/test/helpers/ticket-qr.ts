import { execFileSync } from 'node:child_process';
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const jsQR = createRequire(import.meta.url)(
  'jsqr',
) as typeof import('jsqr').default;

export function decodeTicketQr(pdf: Buffer) {
  const directory = mkdtempSync(join(tmpdir(), 'younity-ticket-'));
  try {
    // Decode the actual rendered pages, including vector QR paths.
    const source = join(directory, 'ticket.pdf');
    writeFileSync(source, pdf);
    execFileSync('pdftoppm', ['-r', '110', source, join(directory, 'page')], {
      timeout: 5000,
    });
    const pages = readdirSync(directory).filter((name) =>
      name.endsWith('.ppm'),
    );
    if (!pages.length) throw new Error('No rasterized ticket pages');
    for (const page of pages) {
      const ppm = readFileSync(join(directory, page));
      const header = /^P6\s+(\d+)\s+(\d+)\s+255\n/.exec(
        ppm.toString('ascii', 0, 64),
      );
      if (!header) throw new Error('Unexpected Poppler raster format');
      const width = Number(header[1]);
      const height = Number(header[2]);
      const rgb = ppm.subarray(header[0].length);
      if (rgb.length !== width * height * 3)
        throw new Error('Unexpected Poppler raster size');
      const rgba = new Uint8ClampedArray(width * height * 4);
      for (let i = 0, j = 0; i < rgb.length; i += 3, j += 4) {
        rgba[j] = rgb[i];
        rgba[j + 1] = rgb[i + 1];
        rgba[j + 2] = rgb[i + 2];
        rgba[j + 3] = 255;
      }
      const decoded = jsQR(rgba, width, height, {
        inversionAttempts: 'dontInvert',
      });
      if (decoded) return decoded.data;
    }
    return null;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
