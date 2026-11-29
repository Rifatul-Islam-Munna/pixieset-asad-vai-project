jest.mock('@ai-sdk/google', () => ({ createGoogleGenerativeAI: jest.fn() }));
jest.mock('ai', () => ({ generateText: jest.fn(), Output: {} }));
import { Readable } from 'node:stream';
import sharp from 'sharp';
import { ImageMetadataAiService } from './image-metadata-ai.service';

function prepare(source: Buffer, contentType: string, contentLength = source.length) {
  const service = Object.create(ImageMetadataAiService.prototype) as any;
  const body = Readable.from([source]);
  service.minioService = { openReadStream: jest.fn().mockResolvedValue({ body, contentType, contentLength }) };
  return { result: service.prepareAiImage('original'), body };
}

describe('AI metadata image preparation', () => {
  it('passes small supported image bytes through unchanged', async () => {
    const source = await sharp({ create: { width: 24, height: 16, channels: 3, background: '#3478bf' } }).png().toBuffer();
    const { result, body } = prepare(source, 'image/png');
    const image = await result;
    expect(image.mediaType).toBe('image/png');
    expect(image.buffer.equals(source)).toBe(true);
    expect(body.destroyed).toBe(true);
  });

  it('produces the same 512px JPEG preview as the former stream transform', async () => {
    const source = await sharp({ create: { width: 1000, height: 700, channels: 3, background: '#3478bf' } }).png().toBuffer();
    const oldPipeline = sharp({ sequentialRead: true }).rotate()
      .resize({ width: 512, height: 512, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 62, mozjpeg: true });
    Readable.from([source]).pipe(oldPipeline);
    const previous = await oldPipeline.toBuffer();
    const { result, body } = prepare(source, 'image/tiff');
    const image = await result;
    expect(image.mediaType).toBe('image/jpeg');
    expect(image.buffer.equals(previous)).toBe(true);
    expect(body.destroyed).toBe(true);
  });

  it('releases the download stream when an image cannot be processed', async () => {
    const { result, body } = prepare(Buffer.from('not an image'), 'image/tiff');
    await expect(result).rejects.toThrow();
    expect(body.destroyed).toBe(true);
  });
});
