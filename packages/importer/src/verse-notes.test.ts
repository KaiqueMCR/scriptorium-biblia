import { encodeBcv, getBook, lastVerse } from "@scriptorium/core";
import { expect, test } from "vitest";
import { linkBlocks, openFile, parseCommentary, toMaterial } from "./index.ts";
import type { TextBlock } from "./markdown.ts";

const block = (text: string, more: Partial<TextBlock> = {}): TextBlock => ({ kind: "paragraph", level: null, text, lead: "", ...more });
/** Uma nota inventada para cada versículo, de dois em dois. */
const notes = (book: number, sign = "", dot = ":") =>
  Array.from({ length: getBook(book).chapters }, (_, c) =>
    Array.from({ length: Math.ceil(lastVerse(book, c + 1) / 2) }, (_, v) => block(`${sign}${getBook(book).chapters === 1 ? "" : `${c + 1}${dot}`}${v * 2 + 1} palavra. Uma explicação inventada.`)),
  ).flat();
const link = (blocks: TextBlock[]) => linkBlocks({ fields: { title: "Notas de estudo" }, blocks }, "notas.epub").blocks;
const at = (blocks: ReturnType<typeof link>, text: string) => blocks.find((item) => item.text.startsWith(text))?.anchor;
const verse = (book: number, chapter: number, from: number, to = from) => ({ refStart: encodeBcv(book, chapter, from), refEnd: encodeBcv(book, chapter, to) });

test("cada livro começa quando a contagem volta ao capítulo 1, mesmo anunciado numa linha comum", () => {
  const blocks = link([block("EVANGELHO SEGUNDO MARCOS", { kind: "heading", level: 2 }), ...notes(41, "* ", "."), block("Romanos"), ...notes(45, "* ", "."), block("1 Coríntios"), ...notes(46, "* ", ".")]);
  const of = (book: number) => blocks.filter(({ anchor }) => anchor && Math.floor(anchor.refStart / 1_000_000) === book);
  expect([41, 45, 46].map((book) => new Set(of(book).map(({ anchor }) => Math.floor((anchor!.refStart % 1_000_000) / 1000))).size)).toEqual([17, 17, 17]);
  expect(of(45)[0]).toMatchObject({ kind: "heading", text: "Romanos", anchor: { refStart: 45000000 } });
  expect(blocks.every(({ anchor }) => anchor)).toBe(true);
});

test("a continuação fica com a nota de cima, e uma citação no começo da linha não muda o lugar", () => {
  const [first, second, ...rest] = notes(45);
  const blocks = link([block("Romanos", { kind: "heading", level: 2 }), first!, block("Continua aqui, sem endereço."), block("12.4-6), como o autor já explicou antes."), second!, block("1:4-6 filho. Vale para três versículos."), ...rest.slice(1)]);
  expect(at(blocks, "Continua")).toEqual(verse(45, 1, 1));
  expect(at(blocks, "12.4-6)")).toEqual(verse(45, 1, 1));
  expect(at(blocks, "1:4-6")).toEqual(verse(45, 1, 4, 6));
});

test("nos livros de um capítulo só, basta o versículo; 2 e 3 João podem vir sem nome", () => {
  const blocks = link([block("1 João", { kind: "heading", level: 2 }), ...notes(62, "* "), ...notes(63, "* "), ...notes(64, "* "), block("Judas"), ...notes(65, "* ")]);
  const books = blocks.map(({ anchor }) => Math.floor(anchor!.refStart / 1_000_000));
  expect([...new Set(books)]).toEqual([62, 63, 64, 65]);
  expect(blocks.filter((_, i) => books[i] === 64).map(({ anchor }) => anchor)).toEqual(notes(64).map((_, i) => verse(64, 1, i * 2 + 1)));
});

test("tabelas e quadros não abrem livros nem viram notas", () => {
  const all = notes(45);
  const middle = all.findIndex(({ text }) => text.startsWith("8:29"));
  const table = ["QUADRO DAS PASSAGENS", "Mateus", "Marcos", "Lucas", "1:1", "5:1a", "46.500 (v. 2)", "João"].map((text) => block(text));
  const blocks = link([block("Romanos", { kind: "heading", level: 2 }), ...all.slice(0, middle), ...table, ...all.slice(middle), block("Introdução às outras cartas", { kind: "heading", level: 1 }), block("Um texto que não é de Romanos.")]);
  expect(at(blocks, "QUADRO")).toEqual({ refStart: 45008000, refEnd: 45008999 });
  expect(at(blocks, "Lucas")).toEqual(at(blocks, "QUADRO"));
  expect(at(blocks, "8:29")).toEqual(verse(45, 8, 29));
  expect(at(blocks, "Um texto que não")).toBeNull();
});

test("as linhas do esboço entre as notas são títulos do trecho", () => {
  const blocks = link([block("Romanos", { kind: "heading", level: 2 }), block("I. A abertura (1:1-17)"), block("II. O resto (1:18—16:27)"), block("I. A abertura (1:1-17)"), ...notes(45)]);
  expect(blocks.slice(1, 4).map(({ kind, anchor }) => [kind, anchor!.refStart])).toEqual([["paragraph", 45000000], ["paragraph", 45000000], ["heading", 45001001]]);
});

test("um comentário que só cita versículos continua no leitor de títulos", () => {
  const { blocks } = parseCommentary(`# Romanos 8\n\n${Array.from({ length: 80 }, (_, i) => `Um parágrafo do autor sobre o tema ${i}.`).join("\n\n")}\n\n1:3 é uma citação solta.`, "romanos.md");
  expect(blocks.at(-1)!.anchor).toMatchObject({ refStart: 45008000 });
});

test("um título vazio diz o nome no atributo; a capa não vira texto", async () => {
  const html = `<html><body><h1 title="Capa"></h1><h2 title="Romanos"><img src="r.jpg"/></h2><p>Texto do autor.</p></body></html>`;
  const { document } = await openFile({ name: "notas.html", bytes: new TextEncoder().encode(html) });
  expect(toMaterial(document!).blocks.map(({ kind, level, text }) => [kind, level, text])).toEqual([["heading", 2, "Romanos"], ["paragraph", null, "Texto do autor."]]);
});
