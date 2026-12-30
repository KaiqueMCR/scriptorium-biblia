import { describe, expect, it } from "vitest";
import { BOOKS, chapterRange, decodeBcv, encodeBcv, foldText, getBook, normalizeText } from "./index.ts";

describe("bcv", () => {
  it.each([
    [1, 1, 1, 1001001],
    [43, 3, 16, 43003016],
    [45, 8, 28, 45008028],
    [19, 3, 0, 19003000],
    [45, 0, 0, 45000000],
  ])("codifica e decodifica %i %i:%i", (book, chapter, verse, bcv) => {
    expect(encodeBcv(book, chapter, verse)).toBe(bcv);
    expect(decodeBcv(bcv)).toEqual({ book, chapter, verse });
  });

  it("recusa endereços impossíveis", () => {
    expect(() => encodeBcv(67, 1, 1)).toThrow(RangeError);
    expect(() => encodeBcv(1, 1000, 1)).toThrow(RangeError);
    expect(() => encodeBcv(1, 1, 1.5)).toThrow(RangeError);
    expect(() => decodeBcv(0)).toThrow(RangeError);
  });

  it("inclui o título no intervalo do capítulo", () => {
    expect(chapterRange(19, 3)).toEqual({ start: 19003000, end: 19003999 });
  });
});

describe("cânon", () => {
  it("tem 66 livros e 1189 capítulos", () => {
    expect(BOOKS).toHaveLength(66);
    expect(BOOKS.reduce((sum, book) => sum + book.chapters, 0)).toBe(1189);
    expect(new Set(BOOKS.map((book) => book.osis)).size).toBe(66);
  });

  it("mantém Romanos como livro 45", () => {
    expect(getBook(45)).toMatchObject({ osis: "Rom", name: "Romanos", chapters: 16 });
    expect(() => getBook(0)).toThrow(RangeError);
  });
});

describe("texto", () => {
  it("grava em NFC", () => {
    expect(normalizeText("Joa\u0303o")).toBe("João");
  });

  it("remove acentos do português, hebraico e grego", () => {
    expect(foldText("Princípio da Graça")).toBe("principio da graca");
    expect(foldText("בְּרֵאשִׁ֖ית")).toBe("בראשית");
    expect(foldText("עַל־פְּנֵ֣י")).toBe("על פני");
    expect(foldText("ἀγάπη")).toBe("αγαπη");
    expect(foldText("λόγος")).toBe("λογοσ");
  });
});
