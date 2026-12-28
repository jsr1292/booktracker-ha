// Launch images for the Home Screen app, linked from index.html as apple-touch-startup-image.
// One portrait PNG per iPhone size and appearance: a flat background with the 512 icon in the centre.
// Run: node scripts/generate-splashes.mjs
import sharp from 'sharp';
import { promises as fs } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const splashesDir = join(__dirname, '../public/splashes');
const iconFile = join(__dirname, '../public/icons/icon-512.png');

// The page background (--bg in src/index.css). Dark is the app's default; light follows the system.
const BACKGROUND = { dark: '#0b0b0d', light: '#ffffff' };

// [CSS width, CSS height, scale]. index.html has one <link> per line here and per appearance.
const DEVICES = [
  [390, 844, 3],  // iPhone 12, 13, 14
  [393, 852, 3],  // iPhone 14 Pro, 15, 16
  [402, 874, 3],  // iPhone 16 Pro
  [428, 926, 3],  // iPhone 12 Pro Max, 13 Pro Max, 14 Plus
  [430, 932, 3],  // iPhone 14 Pro Max, 15 Plus, 15 Pro Max, 16 Plus
  [440, 956, 3],  // iPhone 16 Pro Max
  [375, 812, 3],  // iPhone X, XS, 11 Pro, 12 mini, 13 mini
  [414, 896, 3],  // iPhone XS Max, 11 Pro Max
  [414, 896, 2],  // iPhone XR, 11
  [375, 667, 2],  // iPhone 6, 7, 8, SE (2nd and 3rd generation)
];

const ICON_WIDTH = 0.22; // share of the image width

// Drop launch images from earlier runs, so a renamed or retired size does not linger.
for (const file of await fs.readdir(splashesDir).catch(() => [])) {
  if (/^splash-.*\.png$/.test(file)) await fs.rm(join(splashesDir, file));
}
await fs.mkdir(splashesDir, { recursive: true });

for (const [cssWidth, cssHeight, scale] of DEVICES) {
  const width = cssWidth * scale;
  const height = cssHeight * scale;
  const size = Math.round(width * ICON_WIDTH);
  const icon = await sharp(iconFile).resize(size, size).png().toBuffer();

  for (const [scheme, background] of Object.entries(BACKGROUND)) {
    const file = join(splashesDir, `splash-${width}x${height}-${scheme}.png`);
    await sharp({ create: { width, height, channels: 3, background } })
      .composite([{ input: icon, left: Math.round((width - size) / 2), top: Math.round((height - size) / 2) }])
      // Compositing adds an alpha channel back; a launch image is a flat, opaque picture.
      .removeAlpha()
      .png({ compressionLevel: 9 })
      .toFile(file);
    console.log(`Created ${width}x${height}-${scheme}.png (${(await fs.stat(file)).size} bytes)`);
  }
}
