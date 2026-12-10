import type { ImageCodec, RasterInput } from '../pdf/compress';

/** Re-encodes images with the browser's own decoders, inside a worker. */
export const browserCodec: ImageCodec = {
  async toJpeg(input: RasterInput, width: number, height: number, quality: number) {
    let source: ImageBitmap | OffscreenCanvas;
    if (input.kind === 'jpeg') {
      source = await createImageBitmap(new Blob([input.bytes as BlobPart], { type: 'image/jpeg' }), {
        resizeWidth: width,
        resizeHeight: height,
        resizeQuality: 'high'
      });
    } else {
      const raw = new OffscreenCanvas(input.width, input.height);
      const ctx = raw.getContext('2d')!;
      const image = ctx.createImageData(input.width, input.height);
      const px = input.width * input.height;
      const d = image.data;
      if (input.components === 3) {
        for (let i = 0; i < px; i++) {
          d[i * 4] = input.data[i * 3];
          d[i * 4 + 1] = input.data[i * 3 + 1];
          d[i * 4 + 2] = input.data[i * 3 + 2];
          d[i * 4 + 3] = 255;
        }
      } else {
        for (let i = 0; i < px; i++) {
          const v = input.data[i];
          d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v;
          d[i * 4 + 3] = 255;
        }
      }
      ctx.putImageData(image, 0, 0);
      source = raw;
    }
    const out = new OffscreenCanvas(width, height);
    const ctx = out.getContext('2d', { alpha: false })!;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(source, 0, 0, width, height);
    if ('close' in source) source.close();
    const blob = await out.convertToBlob({ type: 'image/jpeg', quality });
    return new Uint8Array(await blob.arrayBuffer());
  }
};
