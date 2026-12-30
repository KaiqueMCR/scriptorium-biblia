import { BOOKS } from "@scriptorium/core";
import { getChapter, listResources, openLibrary } from "@scriptorium/db";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { CATALOG, type CatalogItem, getCatalogItem, installItem, readBible } from "./index.ts";

const CODES = "GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV".split(" ");

/** Uma Bíblia inteira com um versículo por capítulo. */
function bible(change: Record<string, string | undefined> = {}): Uint8Array {
  const books = Object.fromEntries(
    BOOKS.map(({ chapters }, i) => [CODES[i]!, `\\id ${CODES[i]} x\n` + Array.from({ length: chapters }, (_, c) => `\\c ${c + 1}\n\\p\n\\v 1 Texto ${c + 1}\n`).join("")]),
  );
  const files = Object.entries({ ...books, ...change }).flatMap(([code, text]) => (text === undefined ? [] : [[`${code}x.usfm`, strToU8(text)]]));
  return zipSync(Object.fromEntries(files) as Record<string, Uint8Array>);
}

describe("readBible", () => {
  it("lê os 66 livros na ordem do cânon e ignora os outros arquivos", () => {
    const verses = readBible(bible({ TOB: "\\id TOB x\n\\ip Introdução", FRT: "\\id FRT x" }));
    expect(verses).toHaveLength(1189);
    expect(verses[0]).toEqual({ bcv: 1001001, text: "Texto 1" });
    expect(verses.at(-1)).toEqual({ bcv: 66022001, text: "Texto 22" });
  });

  it("recusa uma Bíblia com buracos", () => {
    expect(() => readBible(bible({ JHN: undefined }))).toThrow("Falta o livro João");
    expect(() => readBible(bible({ JUD: "\\id JUD x" }))).toThrow("Judas tem 0 capítulos");
  });
});

describe("installItem", () => {
  it("alinha o que a obra numera de outro jeito, e só se ela trouxer o trecho", () => {
    const library = openLibrary(":memory:");
    const nbv = getCatalogItem("nbv");
    installItem(library, nbv, [bible({ "3JN": "\\id 3JN x\n\\c 1\n\\p\n\\v 14 Espero vê-lo.\n\\v 15 A paz." })]);
    const [{ id } = { id: 0 }] = listResources(library);
    expect(getChapter(library, [id], 64, 1).map(({ bcv, text }) => [bcv, text])).toEqual([[64001014, "Espero vê-lo."], [64001014, "A paz."]]);
  });

  it("não muda nada quando o arquivo não serve", () => {
    const library = openLibrary(":memory:");
    const blivre = getCatalogItem("blivre");
    installItem(library, blivre, [bible()]);
    expect(() => installItem(library, blivre, [bible({ GEN: undefined })])).toThrow();
    expect(() => installItem(library, getCatalogItem("step-tr"), [strToU8("a"), strToU8("b"), strToU8("c")])).toThrow(/inesperado/);
    const pinned: CatalogItem = { ...blivre, files: [{ ...blivre.files[0]!, sha256: "0" }] };
    expect(() => installItem(library, pinned, [bible()])).toThrow(/inesperado/);
    expect(listResources(library).map(({ key }) => key)).toEqual(["blivre"]);
    expect(getChapter(library, [1], 1, 1)).toHaveLength(1);
  });
});

it("o catálogo traz crédito, licença e origem segura de tudo", () => {
  expect(new Set(CATALOG.map(({ key }) => key)).size).toBe(CATALOG.length);
  for (const { license, attribution, files, bundled } of CATALOG) {
    expect(license && attribution).toBeTruthy();
    expect(files.length > 0).toBe(!bundled);
    for (const { url } of files) expect(url).toMatch(/^https:/);
  }
});
