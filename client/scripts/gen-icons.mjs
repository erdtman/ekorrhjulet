// Generates PWA icons (solid background + white dumbbell) as PNGs without
// any image dependencies — raw RGBA scanlines deflated into a minimal PNG.
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');
mkdirSync(outDir, { recursive: true });

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};

function png(size, draw) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = draw(x, y, size);
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// Background #10b981 (emerald), rounded corners; white dumbbell.
function draw(x, y, size) {
  const s = size;
  const radius = s * 0.18;
  const inCorner = (cx, cy) => Math.hypot(x - cx, y - cy) > radius;
  if (
    (x < radius && y < radius && inCorner(radius, radius)) ||
    (x >= s - radius && y < radius && inCorner(s - radius - 1, radius)) ||
    (x < radius && y >= s - radius && inCorner(radius, s - radius - 1)) ||
    (x >= s - radius && y >= s - radius && inCorner(s - radius - 1, s - radius - 1))
  ) {
    return [0, 0, 0, 0];
  }
  const cx = s / 2;
  const cy = s / 2;
  const barHalfH = s * 0.045;
  const barHalfW = s * 0.26;
  const plateHalfH = s * 0.16;
  const plateHalfW = s * 0.055;
  const plateOffset = s * 0.21;
  const inBar = Math.abs(y - cy) < barHalfH && Math.abs(x - cx) < barHalfW;
  const inPlateL = Math.abs(x - (cx - plateOffset)) < plateHalfW && Math.abs(y - cy) < plateHalfH;
  const inPlateR = Math.abs(x - (cx + plateOffset)) < plateHalfW && Math.abs(y - cy) < plateHalfH;
  if (inBar || inPlateL || inPlateR) return [255, 255, 255, 255];
  return [16, 185, 129, 255];
}

for (const size of [180, 192, 512]) {
  writeFileSync(join(outDir, `icon-${size}.png`), png(size, draw));
  console.log(`wrote icons/icon-${size}.png`);
}
