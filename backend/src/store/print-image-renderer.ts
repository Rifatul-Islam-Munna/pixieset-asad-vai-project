import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { Readable } from 'node:stream';
import sharp from 'sharp';
import type { StoreCropData } from './entities/store-order.entity';

const INPUT_LIMIT = 150 * 1024 * 1024;
const PIXEL_LIMIT = 60_000_000;
const MAX_SIDE = 16000;
let rendering = false;

export function normalizePrintCrop(input: any): StoreCropData | undefined {
  if (input == null) return undefined;
  if (typeof input !== 'object' || Array.isArray(input)) throw new BadRequestException('Invalid photo crop');
  const [w, h, ...rest] = String(input.aspectRatio || '4:3').split(':').map(Number);
  const ratio = w / h;
  const x = Number(input.x ?? 0), y = Number(input.y ?? 0);
  const zoom = Number(input.zoom ?? 1), rotation = Number(input.rotation ?? 0);
  if (rest.length || !Number.isFinite(ratio) || w <= 0 || h <= 0 || ratio < 0.05 || ratio > 20 ||
      ![x, y, zoom, rotation].every(Number.isFinite) || Math.abs(x) > 100 || Math.abs(y) > 100 ||
      zoom < 0.2 || zoom > 4 || rotation % 90 !== 0) throw new BadRequestException('Invalid photo crop');
  return { x, y, width: 100, height: 100, zoom, rotation: ((rotation % 360) + 360) % 360,
    aspectRatio: w + ':' + h, fit: input.fit === 'cover' ? 'cover' : 'contain' };
}

// Match the customer editor's frame percentages, fit, zoom, clockwise rotation and white background.
// Output uses the source pixel scale instead of a fixed preview resolution.
export async function renderPrintCrop(input: Buffer, rawCrop: StoreCropData) {
  const crop = normalizePrintCrop(rawCrop)!;
  const [rw, rh] = crop.aspectRatio.split(':').map(Number);
  const ratio = rw / rh;
  const metadata = await sharp(input, { limitInputPixels: PIXEL_LIMIT }).metadata();
  if (!metadata.width || !metadata.height || (metadata.pages || 1) > 1) throw new BadRequestException('Unsupported print image');
  const swapExif = (metadata.orientation || 1) >= 5;
  const sw = swapExif ? metadata.height : metadata.width;
  const sh = swapExif ? metadata.width : metadata.height;
  const nativeW = (crop.fit === 'contain' ? Math.max(sw, sh * ratio) : Math.min(sw, sh * ratio)) / crop.zoom;
  const nativeH = nativeW / ratio;
  const bound = Math.min(1, MAX_SIDE / nativeW, MAX_SIDE / nativeH, Math.sqrt(PIXEL_LIMIT / (nativeW * nativeH)));
  const width = Math.max(1, Math.floor(nativeW * bound)), height = Math.max(1, Math.floor(nativeH * bound));
  const scale = (crop.fit === 'contain' ? Math.min(width / sw, height / sh) : Math.max(width / sw, height / sh)) * crop.zoom;
  const swap = crop.rotation === 90 || crop.rotation === 270;
  const iw = swap ? sh : sw, ih = swap ? sw : sh;
  const left = width / 2 + width * crop.x / 100 - iw * scale / 2;
  const top = height / 2 + height * crop.y / 100 - ih * scale / 2;
  const x1 = Math.max(0, Math.ceil(left)), y1 = Math.max(0, Math.ceil(top));
  const x2 = Math.min(width, Math.floor(left + iw * scale)), y2 = Math.min(height, Math.floor(top + ih * scale));
  const canvas = sharp({ create: { width, height, channels: 3, background: '#ffffff' } });
  if (x2 > x1 && y2 > y1) {
    let source = input;
    if (metadata.orientation && metadata.orientation !== 1) {
      source = await sharp(source, { limitInputPixels: PIXEL_LIMIT }).rotate().png().toBuffer();
    }
    if (crop.rotation) source = await sharp(source, { limitInputPixels: PIXEL_LIMIT }).rotate(crop.rotation).png().toBuffer();
    const sx = Math.min(iw - 1, Math.max(0, Math.round((x1 - left) / scale)));
    const sy = Math.min(ih - 1, Math.max(0, Math.round((y1 - top) / scale)));
    const ex = Math.min(iw, Math.max(sx + 1, Math.round((x2 - left) / scale)));
    const ey = Math.min(ih, Math.max(sy + 1, Math.round((y2 - top) / scale)));
    const overlay = await sharp(source, { limitInputPixels: PIXEL_LIMIT })
      .extract({ left: sx, top: sy, width: ex - sx, height: ey - sy })
      .resize(x2 - x1, y2 - y1, { fit: 'fill', kernel: 'lanczos3' })
      .png().toBuffer();
    canvas.composite([{ input: overlay, left: x1, top: y1 }]);
  }
  return canvas.png().toBuffer();
}

export async function openEditedPrintAsset(asset: { filename: string; contentType: string; contentLength: number; body: Readable }, crop?: StoreCropData) {
  if (!crop) return asset;
  if (rendering) {
    asset.body.destroy();
    throw new ServiceUnavailableException('Print renderer is busy. Retry in a moment.');
  }
  rendering = true;
  try {
    if (asset.contentLength > INPUT_LIMIT) throw new BadRequestException('Original image is too large for print rendering');
    const chunks: Buffer[] = [];
    let length = 0;
    for await (const chunk of asset.body) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      length += buffer.length;
      if (length > INPUT_LIMIT) throw new BadRequestException('Original image is too large for print rendering');
      chunks.push(buffer);
    }
    const data = await renderPrintCrop(Buffer.concat(chunks, length), crop);
    return { filename: asset.filename.replace(/\.[^.]+$/, '') + '-print.png', contentType: 'image/png', contentLength: data.length, body: Readable.from([data]) };
  } finally {
    asset.body.destroy();
    rendering = false;
  }
}
