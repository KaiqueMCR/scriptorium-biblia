import { crc32, deflateSync } from "node:zlib";
import type { PDFPageProxy } from "pdfjs-dist";

const MAX_BYTES = 8_000_000;
/** Largura com que a capa de um PDF é guardada: o dobro da maior em que ela aparece. */
const WIDTH = 240;

/** PNG ou JPEG, pelos primeiros bytes. */
export const isImage = (bytes: Uint8Array) =>
  bytes.length <= MAX_BYTES && ((bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e) || (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff));

interface Pixels {
  width: number;
  height: number;
  data: Uint8Array | Uint8ClampedArray;
}

/** A imagem que ocupa a primeira página, como numa capa. Sem uma assim, não há capa. */
export async function firstPageImage(page: PDFPageProxy, paint: number): Promise<Uint8Array | undefined> {
  const { fnArray, argsArray } = await page.getOperatorList();
  const [, , pageWidth, pageHeight] = page.view as [number, number, number, number];
  const images = fnArray.flatMap((fn, i) => (fn === paint ? [argsArray[i] as [string, number, number]] : []));
  const [largest] = images.sort((a, b) => b[1] * b[2] - a[1] * a[2]);
  if (!largest || largest[1] < 200 || Math.abs(largest[1] / largest[2] / (pageWidth / pageHeight) - 1) > 0.15) return undefined;
  const [name] = largest;
  const image = await new Promise<Partial<Pixels> | null>((resolve) => (name.startsWith("g_") ? page.commonObjs : page.objs).get(name, resolve));
  if (!image?.data || !image.width || !image.height) return undefined;
  const channels = image.data.length / (image.width * image.height);
  return channels === 3 || channels === 4 ? toPng(shrink(image as Pixels, channels)) : undefined;
}

/** Cada ponto é a média dos que ele cobre. */
function shrink({ width, height, data }: Pixels, channels: number): Pixels {
  const scale = Math.max(1, width / WIDTH);
  const small = { width: Math.round(width / scale), height: Math.round(height / scale) };
  const pixels = new Uint8Array(small.width * small.height * 3);
  for (let y = 0, to = 0; y < small.height; y++) {
    const top = Math.floor(y * scale), bottom = Math.min(height, Math.max(top + 1, Math.floor((y + 1) * scale)));
    for (let x = 0; x < small.width; x++) {
      const left = Math.floor(x * scale), right = Math.min(width, Math.max(left + 1, Math.floor((x + 1) * scale)));
      for (let channel = 0; channel < 3; channel++) {
        let sum = 0;
        for (let row = top; row < bottom; row++) for (let column = left; column < right; column++) sum += data[(row * width + column) * channels + channel]!;
        pixels[to++] = sum / ((bottom - top) * (right - left));
      }
    }
  }
  return { ...small, data: pixels };
}

function toPng({ width, height, data }: Pixels): Uint8Array {
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) rows.set(data.subarray(y * width * 3, (y + 1) * width * 3), y * (width * 3 + 1) + 1);
  const chunk = (type: string, content: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), content]);
    const size = Buffer.alloc(4), sum = Buffer.alloc(4);
    size.writeUInt32BE(content.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  // 8 bits por cor, em RGB.
  header.set([8, 2], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}
