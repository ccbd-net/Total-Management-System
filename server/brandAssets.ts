import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import sharp from 'sharp';

const ROOT_DIR = process.cwd();
const PUBLIC_DIR = path.resolve(ROOT_DIR, 'public');
const DIST_DIR = path.resolve(ROOT_DIR, 'dist');
const BRAND_DATA_DIR = path.resolve(ROOT_DIR, 'data', 'brand');
const DEFAULT_SOURCE_IMAGE = path.resolve(
  PUBLIC_DIR,
  'assets',
  'aistudio',
  '1795788013102_417ccb35.jpg'
);

export const BRAND_ASSET_FILENAMES = [
  'logo.png',
  'logo.jpg',
  'favicon.png',
  'favicon.ico',
  'apple-touch-icon.png',
  'pwa-192x192.png',
  'pwa-512x512.png',
  'pwa-maskable-512x512.png',
] as const;

export type BrandAssetFilename = (typeof BRAND_ASSET_FILENAMES)[number];

export function ensureBrandDir() {
  if (!fs.existsSync(BRAND_DATA_DIR)) {
    fs.mkdirSync(BRAND_DATA_DIR, { recursive: true });
  }
}

export function resolveBrandAssetFile(filename: BrandAssetFilename): string {
  const customFile = path.join(BRAND_DATA_DIR, filename);
  if (fs.existsSync(customFile)) {
    return customFile;
  }
  return path.join(PUBLIC_DIR, filename);
}

export function getDynamicManifest(version: number | string) {
  const v = encodeURIComponent(String(version || '2026112701'));
  return {
    id: '/',
    name: 'Transport Organization Management System',
    short_name: 'Transport Org',
    description: 'Transport Organization Management System - Powered by Data&Code',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait-primary',
    background_color: '#f8fafc',
    theme_color: '#f8fafc',
    categories: ['business', 'travel', 'productivity'],
    icons: [
      {
        src: `/pwa-192x192.png?v=${v}`,
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: `/pwa-512x512.png?v=${v}`,
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: `/pwa-maskable-512x512.png?v=${v}`,
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}

function syncFileToDestinations(srcPath: string, filename: BrandAssetFilename) {
  const destinations = [
    path.join(BRAND_DATA_DIR, filename),
    path.join(PUBLIC_DIR, filename),
  ];

  if (fs.existsSync(DIST_DIR)) {
    destinations.push(path.join(DIST_DIR, filename));
  }

  if (filename === 'favicon.ico') {
    destinations.push(path.join(ROOT_DIR, 'favicon.ico'));
  }

  for (const dest of destinations) {
    if (path.resolve(dest) === path.resolve(srcPath)) continue;
    try {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(srcPath, dest);
    } catch {
      // Ignore optional mirror errors (e.g. if dist doesn't exist)
    }
  }
}

function buildIcoFromPngBuffers(frames: Array<{ size: number; data: Buffer }>): Buffer {
  const count = frames.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // Reserved
  header.writeUInt16LE(1, 2); // Icon type = 1
  header.writeUInt16LE(count, 4);

  const directory = Buffer.alloc(16 * count);
  let offset = 6 + 16 * count;

  frames.forEach((frame, index) => {
    const entryOffset = index * 16;
    const dim = frame.size >= 256 ? 0 : frame.size;
    directory.writeUInt8(dim, entryOffset + 0); // Width
    directory.writeUInt8(dim, entryOffset + 1); // Height
    directory.writeUInt8(0, entryOffset + 2); // Color palette
    directory.writeUInt8(0, entryOffset + 3); // Reserved
    directory.writeUInt16LE(1, entryOffset + 4); // Color planes
    directory.writeUInt16LE(32, entryOffset + 6); // Bits per pixel
    directory.writeUInt32LE(frame.data.length, entryOffset + 8); // Image size
    directory.writeUInt32LE(offset, entryOffset + 12); // Image offset
    offset += frame.data.length;
  });

  return Buffer.concat([header, directory, ...frames.map((f) => f.data)]);
}

async function detectCornerColor(
  rotatedInputBuffer: Buffer
): Promise<{ opaque: { r: number; g: number; b: number }; transparent: boolean }> {
  const fallback = { r: 248, g: 250, b: 252 };
  try {
    const { data, info } = await sharp(rotatedInputBuffer)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    if (info.width > 0 && info.height > 0 && info.channels >= 4) {
      const sampleX = Math.min(4, info.width - 1);
      const sampleY = Math.min(4, info.height - 1);
      const idx = (sampleY * info.width + sampleX) * info.channels;
      const r = data[idx] ?? fallback.r;
      const g = data[idx + 1] ?? fallback.g;
      const b = data[idx + 2] ?? fallback.b;
      const alpha = data[idx + 3] ?? 255;
      if (alpha < 245) {
        return { opaque: fallback, transparent: true };
      }
      return { opaque: { r, g, b }, transparent: false };
    }
  } catch {
    // Fallback to deep navy
  }
  return { opaque: fallback, transparent: false };
}

export async function generateBrandAssetsFromBuffer(imageBuffer: Buffer): Promise<void> {
  ensureBrandDir();

  // Pre-rotate once according to EXIF orientation
  const rotatedSourceBuffer = await sharp(imageBuffer).rotate().png().toBuffer();
  const { opaque: cornerRgb, transparent: hasTransparentCorner } = await detectCornerColor(rotatedSourceBuffer);

  const containBg = hasTransparentCorner
    ? { r: 0, g: 0, b: 0, alpha: 0 }
    : { r: cornerRgb.r, g: cornerRgb.g, b: cornerRgb.b, alpha: 1 };
  const opaqueBg = { r: cornerRgb.r, g: cornerRgb.g, b: cornerRgb.b, alpha: 1 };

  const outLogoPng = path.join(BRAND_DATA_DIR, 'logo.png');
  const outLogoJpg = path.join(BRAND_DATA_DIR, 'logo.jpg');
  const outPwa512 = path.join(BRAND_DATA_DIR, 'pwa-512x512.png');
  const outPwa192 = path.join(BRAND_DATA_DIR, 'pwa-192x192.png');
  const outApple = path.join(BRAND_DATA_DIR, 'apple-touch-icon.png');
  const outFaviconPng = path.join(BRAND_DATA_DIR, 'favicon.png');
  const outFaviconIco = path.join(BRAND_DATA_DIR, 'favicon.ico');
  const outMaskable = path.join(BRAND_DATA_DIR, 'pwa-maskable-512x512.png');

  // 1. Master 512x512 PNG logo (preserves full artwork cleanly without cropping wide logos)
  const logoPngBuffer = await sharp(rotatedSourceBuffer)
    .resize(512, 512, {
      fit: 'contain',
      background: containBg,
    })
    .png({ compressionLevel: 9 })
    .toBuffer();
  fs.writeFileSync(outLogoPng, logoPngBuffer);

  // 2. JPG logo variant
  const logoJpgBuffer = await sharp(logoPngBuffer)
    .flatten({ background: opaqueBg })
    .jpeg({ quality: 92 })
    .toBuffer();
  fs.writeFileSync(outLogoJpg, logoJpgBuffer);

  // 3. PWA 512x512 any
  fs.writeFileSync(outPwa512, logoPngBuffer);

  // 4. PWA 192x192 any
  const pwa192Buffer = await sharp(logoPngBuffer)
    .resize(192, 192)
    .png({ compressionLevel: 9 })
    .toBuffer();
  fs.writeFileSync(outPwa192, pwa192Buffer);

  // 5. iOS Apple Touch Icon 180x180 (opaque for clean iOS home screen icon)
  const appleBuffer = await sharp(logoPngBuffer)
    .resize(180, 180)
    .flatten({ background: opaqueBg })
    .png({ compressionLevel: 9 })
    .toBuffer();
  fs.writeFileSync(outApple, appleBuffer);

  // 6. PNG Favicon 64x64
  const favicon64Buffer = await sharp(logoPngBuffer)
    .resize(64, 64)
    .png({ compressionLevel: 9 })
    .toBuffer();
  fs.writeFileSync(outFaviconPng, favicon64Buffer);

  // 7. Multi-size ICO Favicon (16, 32, 48, 64)
  const icoSizes = [16, 32, 48, 64];
  const icoFrames = await Promise.all(
    icoSizes.map(async (size) => ({
      size,
      data:
        size === 64
          ? favicon64Buffer
          : await sharp(logoPngBuffer).resize(size, size).png({ compressionLevel: 9 }).toBuffer(),
    }))
  );
  fs.writeFileSync(outFaviconIco, buildIcoFromPngBuffers(icoFrames));

  // 8. Android Maskable 512x512 (centered inside 400x400 safe zone with matching background)
  const maskableForeground = await sharp(logoPngBuffer)
    .resize(400, 400, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
  const maskableBuffer = await sharp({
    create: {
      width: 512,
      height: 512,
      channels: 3,
      background: cornerRgb,
    },
  })
    .composite([{ input: maskableForeground, gravity: 'center' }])
    .png({ compressionLevel: 9 })
    .toBuffer();
  fs.writeFileSync(outMaskable, maskableBuffer);

  // Mirror to public/, dist/ (if built), and root favicon.ico
  for (const fname of BRAND_ASSET_FILENAMES) {
    syncFileToDestinations(path.join(BRAND_DATA_DIR, fname), fname);
  }
}

export async function restoreDefaultBrandAssets(): Promise<void> {
  if (!fs.existsSync(DEFAULT_SOURCE_IMAGE)) {
    throw new Error('ডিফল্ট লোগো ফাইল পাওয়া যায়নি।');
  }
  const buffer = fs.readFileSync(DEFAULT_SOURCE_IMAGE);
  await generateBrandAssetsFromBuffer(buffer);
}

export function readBrandAssetsAsBase64Map(): Record<string, string> {
  const result: Record<string, string> = {};
  for (const fname of BRAND_ASSET_FILENAMES) {
    const customPath = path.join(BRAND_DATA_DIR, fname);
    if (fs.existsSync(customPath)) {
      try {
        result[fname] = fs.readFileSync(customPath).toString('base64');
      } catch {
        // ignore read error
      }
    }
  }
  return result;
}

export function restoreBrandAssetsFromBase64Map(assets: Record<string, string>): void {
  if (!assets || typeof assets !== 'object') return;
  const entries = Object.entries(assets).filter(([, b64]) => typeof b64 === 'string' && b64.length > 0);
  if (entries.length === 0) return;

  ensureBrandDir();
  for (const [fname, b64] of entries) {
    if (!(BRAND_ASSET_FILENAMES as readonly string[]).includes(fname)) continue;
    try {
      const targetPath = path.join(BRAND_DATA_DIR, fname);
      const buf = Buffer.from(b64, 'base64');
      fs.writeFileSync(targetPath, buf);
      syncFileToDestinations(targetPath, fname as BrandAssetFilename);
    } catch {
      // ignore restore error
    }
  }
}

const companyIconCache = new Map<string, Buffer>();
const MAX_COMPANY_ICON_CACHE_ENTRIES = 200;

export function getCompanyLogoHash(logoUrl?: string | null): string {
  if (!logoUrl || typeof logoUrl !== 'string') return '';
  return crypto.createHash('sha1').update(logoUrl).digest('hex').slice(0, 10);
}

export async function normalizeCompanyLogoDataUrl(imageBuffer: Buffer): Promise<string> {
  const rotatedSourceBuffer = await sharp(imageBuffer).rotate().png().toBuffer();
  const { opaque: cornerRgb, transparent: hasTransparentCorner } = await detectCornerColor(rotatedSourceBuffer);
  const containBg = hasTransparentCorner
    ? { r: 0, g: 0, b: 0, alpha: 0 }
    : { r: cornerRgb.r, g: cornerRgb.g, b: cornerRgb.b, alpha: 1 };

  const normalizedPng = await sharp(rotatedSourceBuffer)
    .resize(512, 512, {
      fit: 'contain',
      background: containBg,
    })
    .png({ compressionLevel: 9 })
    .toBuffer();

  return `data:image/png;base64,${normalizedPng.toString('base64')}`;
}

export async function renderCompanyBrandIcon(
  logoUrl: string,
  filename: BrandAssetFilename
): Promise<Buffer | null> {
  if (!logoUrl || !logoUrl.startsWith('data:image/')) {
    return null;
  }

  const hash = getCompanyLogoHash(logoUrl);
  const cacheKey = `${hash}:${filename}`;
  const cached = companyIconCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const commaIdx = logoUrl.indexOf(',');
  if (commaIdx === -1) return null;
  const rawBase64 = logoUrl.slice(commaIdx + 1);
  if (!rawBase64) return null;

  const sourceBuffer = Buffer.from(rawBase64, 'base64');
  const rotatedSourceBuffer = await sharp(sourceBuffer).rotate().png().toBuffer();
  const { opaque: cornerRgb, transparent: hasTransparentCorner } = await detectCornerColor(rotatedSourceBuffer);
  const containBg = hasTransparentCorner
    ? { r: 0, g: 0, b: 0, alpha: 0 }
    : { r: cornerRgb.r, g: cornerRgb.g, b: cornerRgb.b, alpha: 1 };
  const opaqueBg = { r: cornerRgb.r, g: cornerRgb.g, b: cornerRgb.b, alpha: 1 };

  const logo512 = await sharp(rotatedSourceBuffer)
    .resize(512, 512, { fit: 'contain', background: containBg })
    .png({ compressionLevel: 9 })
    .toBuffer();

  let outBuffer: Buffer;
  switch (filename) {
    case 'logo.png':
    case 'pwa-512x512.png':
      outBuffer = logo512;
      break;
    case 'logo.jpg':
      outBuffer = await sharp(logo512).flatten({ background: opaqueBg }).jpeg({ quality: 92 }).toBuffer();
      break;
    case 'pwa-192x192.png':
      outBuffer = await sharp(logo512).resize(192, 192).png({ compressionLevel: 9 }).toBuffer();
      break;
    case 'apple-touch-icon.png':
      outBuffer = await sharp(logo512).resize(180, 180).flatten({ background: opaqueBg }).png({ compressionLevel: 9 }).toBuffer();
      break;
    case 'favicon.png':
      outBuffer = await sharp(logo512).resize(64, 64).png({ compressionLevel: 9 }).toBuffer();
      break;
    case 'favicon.ico': {
      const icoSizes = [16, 32, 48, 64];
      const frames = await Promise.all(
        icoSizes.map(async (size) => ({
          size,
          data: await sharp(logo512).resize(size, size).png({ compressionLevel: 9 }).toBuffer(),
        }))
      );
      outBuffer = buildIcoFromPngBuffers(frames);
      break;
    }
    case 'pwa-maskable-512x512.png': {
      const foreground = await sharp(logo512)
        .resize(400, 400, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .png()
        .toBuffer();
      outBuffer = await sharp({
        create: {
          width: 512,
          height: 512,
          channels: 3,
          background: cornerRgb,
        },
      })
        .composite([{ input: foreground, gravity: 'center' }])
        .png({ compressionLevel: 9 })
        .toBuffer();
      break;
    }
    default:
      outBuffer = logo512;
  }

  if (companyIconCache.size >= MAX_COMPANY_ICON_CACHE_ENTRIES) {
    const oldestKey = companyIconCache.keys().next().value;
    if (oldestKey) companyIconCache.delete(oldestKey);
  }
  companyIconCache.set(cacheKey, outBuffer);
  return outBuffer;
}


