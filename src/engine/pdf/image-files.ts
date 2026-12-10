/** Reads sizes and orientation straight from JPEG and PNG headers. */

export type ImageHeader = {
  kind: 'jpeg' | 'png' | 'other';
  width: number;
  height: number;
  /** EXIF orientation (1 = upright). JPEG only. */
  orientation: number;
};

export function sniffImage(bytes: Uint8Array): ImageHeader {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { kind: 'png', width: view.getUint32(16), height: view.getUint32(20), orientation: 1 };
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return readJpeg(bytes);
  return { kind: 'other', width: 0, height: 0, orientation: 1 };
}

function readJpeg(bytes: Uint8Array): ImageHeader {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;
  let orientation = 1;
  while (offset + 4 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset++;
      continue;
    }
    const marker = bytes[offset + 1];
    const length = view.getUint16(offset + 2);
    if (marker === 0xe1 && bytes[offset + 4] === 0x45 && bytes[offset + 5] === 0x78) {
      orientation = readExifOrientation(view, offset + 10) ?? 1;
    }
    // SOF0..SOF15 except DHT (C4), JPG (C8), DAC (CC).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return {
        kind: 'jpeg',
        height: view.getUint16(offset + 5),
        width: view.getUint16(offset + 7),
        orientation
      };
    }
    offset += 2 + length;
  }
  return { kind: 'jpeg', width: 0, height: 0, orientation };
}

function readExifOrientation(view: DataView, tiff: number): number | null {
  try {
    const little = view.getUint16(tiff) === 0x4949;
    const ifd = tiff + view.getUint32(tiff + 4, little);
    const entries = view.getUint16(ifd, little);
    for (let i = 0; i < entries; i++) {
      const entry = ifd + 2 + i * 12;
      if (view.getUint16(entry, little) === 0x0112) return view.getUint16(entry + 8, little);
    }
  } catch {
    return null;
  }
  return null;
}

/** JPEG components (1 gray, 3 RGB, 4 CMYK) from the SOF header. */
export function jpegComponents(bytes: Uint8Array): number {
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset++;
      continue;
    }
    const marker = bytes[offset + 1];
    const length = (bytes[offset + 2] << 8) | bytes[offset + 3];
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return bytes[offset + 9];
    }
    offset += 2 + length;
  }
  return 3;
}
