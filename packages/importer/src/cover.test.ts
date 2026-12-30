import { crc32, inflateSync } from "node:zlib";
import type { PDFPageProxy } from "pdfjs-dist";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { firstPageImage } from "./cover.ts";
import { openFile } from "./open.ts";

const PAINT = 85;
/** Uma página de 100 × 150 com as imagens dadas, todas de uma cor só. */
const page = (...images: [name: string, width: number, height: number][]) =>
  ({
    view: [0, 0, 100, 150],
    getOperatorList: async () => ({ fnArray: images.map(() => PAINT), argsArray: images }),
    objs: {
      get: (name: string, done: (image: unknown) => void) => {
        const [, width, height] = images.find((image) => image[0] === name)!;
        done({ width, height, data: new Uint8Array(width * height * 3).fill(120) });
      },
    },
  }) as unknown as PDFPageProxy;

describe("capa", () => {
  it("guarda pequena, em PNG válido, a imagem que ocupa a primeira página", async () => {
    const png = Buffer.from((await firstPageImage(page(["selo", 210, 40], ["capa", 480, 720]), PAINT))!);
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([240, 360]);
    // O bloco IDAT vem depois do cabeçalho: tamanho, nome, pontos e soma.
    const size = png.readUInt32BE(33), body = png.subarray(37, 41 + size);
    expect(png.readUInt32BE(41 + size)).toBe(crc32(body));
    const rows = inflateSync(body.subarray(4));
    expect(rows).toHaveLength((240 * 3 + 1) * 360);
    expect([...rows.subarray(0, 4)]).toEqual([0, 120, 120, 120]);
  });

  it("não inventa capa de um logotipo, de uma foto pequena nem de uma página de texto", async () => {
    expect(await firstPageImage(page(["faixa", 600, 200]), PAINT)).toBeUndefined();
    expect(await firstPageImage(page(["selo", 100, 150]), PAINT)).toBeUndefined();
    expect(await firstPageImage(page(), PAINT)).toBeUndefined();
  });

  it("lê a capa indicada por um EPUB, e só se for uma imagem", async () => {
    const book = (image: Uint8Array) => ({
      name: "livro.epub",
      bytes: zipSync({
        "META-INF/container.xml": strToU8('<container><rootfiles><rootfile full-path="OPS/livro.opf"/></rootfiles></container>'),
        "OPS/livro.opf": strToU8('<package><metadata><dc:title>Livro</dc:title></metadata><manifest><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/><item id="c" href="capa.png" media-type="image/png" properties="cover-image"/></manifest><spine><itemref idref="a"/></spine></package>'),
        "OPS/a.xhtml": strToU8("<html><body><h1>Romanos 8:28</h1><p>Texto.</p></body></html>"),
        "OPS/capa.png": image,
      }),
    });
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    expect((await openFile(book(png))).document!.cover).toEqual(png);
    expect((await openFile(book(strToU8("<svg/>")))).document!.cover).toBeUndefined();
  });
});
