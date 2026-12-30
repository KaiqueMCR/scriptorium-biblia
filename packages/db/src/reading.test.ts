import { expect, it } from "vitest";
import {
  changeReading, insertBlocks, getWorkIndex, listIntroductions, openLibrary, openUser, parseBackup, readBackup, readingLog, type ReadingPoint, readWork,
  replaceResource, restoreBackup,
} from "./index.ts";

type Line = [text: string, refStart?: number, refEnd?: number];
const TEXT: Line[] = [["Sobre a obra."], ["Abertura.", 45000000, 45000999], ["Amém.", 45001001, 45001007], ["Um.", 45001001, 45001007], ["Dois.", 45002001, 45003004], ["Amém.", 45003005, 45003008]];

function work(library: ReturnType<typeof openLibrary>, lines: Line[], key = "obra") {
  return replaceResource(library, { key, kind: "commentary", title: "Obra", language: "pt", hash: key, license: "", attribution: "", sourceUrl: "" }, (id) =>
    insertBlocks(library, id, lines.map(([text, refStart, refEnd]) => ({ kind: "paragraph", level: null, text, anchor: refStart ? { refStart, refEnd: refEnd! } : null, mentions: [] }))));
}
const ats = (list: { at: number }[]) => list.map(({ at }) => at);

it("reencontra as marcas quando o arquivo é lido de novo", () => {
  const library = openLibrary(":memory:"), user = openUser(":memory:");
  let id = work(library, TEXT);
  for (const at of [5, 0, 4]) changeReading(library, user, { action: "mark", id, at });
  expect(ats(readWork(library, user, id).marks)).toEqual([0, 4, 5]);
  // Entrou um parágrafo, "Dois." se juntou ao de cima e "Amém." continua repetido.
  id = work(library, [["Capa."], TEXT[0]!, TEXT[1]!, TEXT[2]!, ["Um. Dois.", 45001001, 45003004], TEXT[5]!]);
  const { marks } = readWork(library, user, id);
  expect(ats(marks)).toEqual([1, 4, 5]);
  expect(marks.every(({ lost }) => !lost)).toBe(true);
  // O texto sumiu: fica o mais próximo no capítulo, avisado, e a marca ainda pode ser tirada.
  id = work(library, [["Outra."], ["Nova.", 45003001, 45003001], ["Fim."]]);
  const gone = readWork(library, user, id).marks.find(({ quote }) => quote === "Amém.")!;
  expect(gone).toMatchObject({ at: 1, lost: true });
  changeReading(library, user, { action: "remove", point: gone });
  expect(readingLog(user).marks).toHaveLength(2);
  expect(() => changeReading(library, user, { action: "mark", id, at: 99 })).toThrow("inválida");
});

it("guarda onde a pessoa parou, uma vez por leitura", () => {
  const library = openLibrary(":memory:"), user = openUser(":memory:");
  const id = work(library, TEXT), other = work(library, TEXT, "outra");
  const save = (id: number, at: number, after?: number) => changeReading(library, user, { action: "save", id, at, offset: 0.5, address: 45001002, ...(after !== undefined && { after }) });
  save(other, 1);
  const first = save(id, 1);
  // Ler do começo ao capítulo 2 é uma leitura só.
  save(id, 4, first);
  expect(ats(readWork(library, user, id).recent)).toEqual([4]);
  expect(readWork(library, user, id).last).toMatchObject({ at: 4, offset: 0.5, address: 45001002, refStart: 45002001 });
  expect(readWork(library, user, other).last).toBeNull();
  expect(ats(readWork(library, user, other).recent)).toEqual([1]);
});

it("restaura marcas sem duplicar nem trocar um ponto mais novo", () => {
  const point: ReadingPoint = { work: "obra-a", title: "Obra A", book: 40, chapter: 1, index: 7, quote: "Palavras do autor.", before: "Antes.", after: "Depois.", offset: 0.3, time: 100 };
  const user = openUser(":memory:");
  const copy = { ...readBackup(user, 8), format: 4, reading: { marks: [point, { ...point, book: 0, chapter: 0 }], recent: [point] } };
  restoreBackup(user, parseBackup(JSON.stringify({ ...copy, reading: { marks: [], recent: [{ ...point, index: 13, time: 200 }] } })));
  for (let i = 0; i < 2; i++) restoreBackup(user, parseBackup(JSON.stringify(copy)));
  expect(readingLog(user).marks).toHaveLength(2);
  expect(readingLog(user).recent.map(({ index }) => index)).toEqual([13]);
  expect(parseBackup(JSON.stringify(readBackup(user, 9)))).toMatchObject({ format: 4, reading: { recent: [{ index: 13 }] } });
  expect(() => parseBackup(JSON.stringify({ ...copy, reading: { marks: [{}], recent: [] } }))).toThrow();
  expect(() => parseBackup(JSON.stringify({ ...copy, reading: { marks: [{ ...point, chapter: 29 }], recent: [] } }))).toThrow();
});

it("diz onde começa cada capítulo no material", () => {
  const library = openLibrary(":memory:");
  const id = work(library, TEXT);
  // O capítulo 3 começa no trecho próprio dele, e não no que vem do 2.
  expect(getWorkIndex(library, id)).toEqual({ books: [45], complete: false, chapters: [{ book: 45, items: [{ chapter: 0, at: 1 }, { chapter: 1, at: 2 }, { chapter: 2, at: 4 }, { chapter: 3, at: 5 }] }] });
  // O nome do livro numa página sozinha não é introdução.
  const title = replaceResource(library, { key: "t", kind: "commentary", title: "T", language: "pt", hash: "t", license: "", attribution: "", sourceUrl: "" }, (id) =>
    insertBlocks(library, id, [
      { kind: "heading", level: 1, text: "ROMANOS", anchor: { refStart: 45000000, refEnd: 45000999 }, mentions: [] },
      { kind: "paragraph", level: null, text: "Um.", anchor: { refStart: 45001001, refEnd: 45001007 }, mentions: [] },
    ]));
  expect(getWorkIndex(library, title)).toEqual({ books: [45], complete: false, chapters: [] });
  expect(listIntroductions(library, 45).map(({ resourceId }) => resourceId)).toEqual([id]);
});

it("só oferece o sumário quando os capítulos vêm na ordem e quase sem falhas", () => {
  const library = openLibrary(":memory:");
  const index = (key: string, chapters: number[]) =>
    getWorkIndex(library, replaceResource(library, { key, kind: "commentary", title: key, language: "pt", hash: key, license: "", attribution: "", sourceUrl: "" }, (id) =>
      insertBlocks(library, id, chapters.map((chapter) => ({ kind: "paragraph", level: null, text: `Sobre ${chapter}.`, anchor: { refStart: 45_000_001 + chapter * 1000, refEnd: 45_000_003 + chapter * 1000 }, mentions: [] })))));
  const all = Array.from({ length: 16 }, (_, i) => i + 1);
  expect(index("inteiro", all)).toMatchObject({ complete: true, chapters: [{ items: { length: 16 } }] });
  expect(index("falhas", [1, 2, 8, 9, 16]).chapters).toEqual([]);
  expect(index("fora de ordem", all.toReversed())).toMatchObject({ complete: true, chapters: [] });
  expect(index("um só", [8]).chapters).toEqual([]);
});
