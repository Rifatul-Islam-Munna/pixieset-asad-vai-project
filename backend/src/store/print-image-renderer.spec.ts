import { Readable } from 'node:stream';
import sharp from 'sharp';
import { normalizePrintCrop, openEditedPrintAsset, renderPrintCrop } from './print-image-renderer';
import { PrintLabNotificationService } from './print-lab-notification.service';

const crop = { x: 0, y: 0, width: 100, height: 100, zoom: 1, rotation: 0, aspectRatio: '2:1', fit: 'contain' as const };

async function original() {
  const data = Buffer.alloc(120 * 60 * 3);
  for (let y = 0; y < 60; y++) for (let x = 0; x < 120; x++) {
    const i = (y * 120 + x) * 3;
    if (x < 60) data[i] = 255;
    else data[i + 2] = 255;
  }
  return sharp(data, { raw: { width: 120, height: 60, channels: 3 } }).png().toBuffer();
}

async function pixel(input: Buffer, x: number, y: number) {
  const data = await sharp(input).extract({ left: x, top: y, width: 1, height: 1 }).removeAlpha().raw().toBuffer();
  return [...data];
}

describe('original-resolution print rendering', () => {
  it('returns the exact original stream for an unedited item', async () => {
    const data = await original();
    const source = { filename: 'photo.png', contentType: 'image/png', contentLength: data.length, body: Readable.from([data]) };
    expect(await openEditedPrintAsset(source)).toBe(source);
    const chunks: Buffer[] = [];
    for await (const chunk of source.body) chunks.push(chunk);
    expect(Buffer.concat(chunks)).toEqual(data);
  });

  it('preserves native dimensions, zooms and crops at native pixel scale', async () => {
    const data = await original();
    const unzoomed = await renderPrintCrop(data, crop);
    expect(await sharp(unzoomed).metadata()).toMatchObject({ width: 120, height: 60 });
    expect(await pixel(unzoomed, 10, 10)).toEqual([255, 0, 0]);
    expect(await pixel(unzoomed, 100, 10)).toEqual([0, 0, 255]);
    const zoomed = await renderPrintCrop(data, { ...crop, zoom: 2, x: 50 });
    expect(await sharp(zoomed).metadata()).toMatchObject({ width: 60, height: 30 });
    expect(await pixel(zoomed, 30, 15)).toEqual([255, 0, 0]);
  });

  it('applies the saved quarter-turn and position instead of returning the original', async () => {
    const data = await original();
    const turned = await renderPrintCrop(data, { ...crop, rotation: 90, aspectRatio: '1:1' });
    expect(await sharp(turned).metadata()).toMatchObject({ width: 120, height: 120 });
    expect(await pixel(turned, 60, 20)).toEqual([255, 0, 0]);
    expect(await pixel(turned, 60, 100)).toEqual([0, 0, 255]);
    expect(await pixel(turned, 10, 10)).toEqual([255, 255, 255]);
    const shifted = await renderPrintCrop(data, { ...crop, x: 50 });
    expect(await pixel(shifted, 10, 10)).toEqual([255, 255, 255]);
    expect(await pixel(shifted, 90, 10)).toEqual([255, 0, 0]);
  });

  it('keeps high resolution instead of using the 1600-pixel browser preview', async () => {
    const source = await sharp({ create: { width: 4000, height: 3000, channels: 3, background: '#abcdef' } }).jpeg().toBuffer();
    const result = await renderPrintCrop(source, { ...crop, aspectRatio: '4:3' });
    expect(await sharp(result).metadata()).toMatchObject({ width: 4000, height: 3000, format: 'png' });
  });

  it('rejects invalid edit parameters rather than silently sending an unedited photo', () => {
    expect(() => normalizePrintCrop({ zoom: 100 })).toThrow('Invalid photo crop');
    expect(() => normalizePrintCrop({ rotation: 12 })).toThrow('Invalid photo crop');
    expect(() => normalizePrintCrop({ aspectRatio: '0:1' })).toThrow('Invalid photo crop');
    expect(normalizePrintCrop({ ...crop, rotation: -90 })?.rotation).toBe(270);
  });
});

describe('per-line print lab authorization', () => {
  it('uses the same private original but different edits for two order items, rejects digital items', async () => {
    const data = await original();
    const service = Object.create(PrintLabNotificationService.prototype) as any;
    const order = { items: [
      { imageId: 'image', type: 'print', crop },
      { imageId: 'image', type: 'print', crop: { ...crop, zoom: 2 } },
      { imageId: 'image', type: 'digital-download' },
    ] };
    service.validatedOrder = jest.fn().mockResolvedValue(order);
    service.authorizeOrderImage = jest.fn().mockResolvedValue({ objectKey: 'private-direct/owner/photo.png', filename: 'photo.png', contentType: 'image/png' });
    service.minioService = { openPrivateReadStream: jest.fn(async () => ({ body: Readable.from([data]), contentLength: data.length, contentType: 'image/png' })) };
    const first = await service.openPrintItem('order', 0, 'token');
    const second = await service.openPrintItem('order', 1, 'token');
    expect(first.filename).toBe('photo-item-1-print.png');
    expect(second.filename).toBe('photo-item-2-print.png');
    const buffer = async (stream: Readable) => { const chunks: Buffer[] = []; for await (const chunk of stream) chunks.push(chunk); return Buffer.concat(chunks); };
    expect(await sharp(await buffer(first.body)).metadata()).toMatchObject({ width: 120, height: 60 });
    expect(await sharp(await buffer(second.body)).metadata()).toMatchObject({ width: 60, height: 30 });
    expect(service.minioService.openPrivateReadStream).toHaveBeenCalledTimes(2);
    await expect(service.openPrintItem('order', 2, 'token')).rejects.toThrow('Print order unavailable');
    await expect(service.openPrintItem('order', 99, 'token')).rejects.toThrow('Print order unavailable');
    expect(service.minioService.openPrivateReadStream).toHaveBeenCalledTimes(2);
  });
});
