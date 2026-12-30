import { expect, it } from "vitest";
import { type Db, getWorkBlocks, insertBlocks, listWorkPlaces, openLibrary, replaceResource } from "./index.ts";

const VERSE = 45008028, CHAPTER = 45008000;
type Range = readonly [start: number, end: number] | null;
const add = (library: Db, key: string, items: { range: Range; cites?: Range; heading?: boolean }[]) =>
  replaceResource(library, { key, kind: "commentary", title: key, author: "", language: "pt", license: "", attribution: "", sourceUrl: "", hash: key }, (id) =>
    insertBlocks(library, id, items.map(({ range, cites, heading }, at) => ({
      kind: heading ? "heading" : "paragraph", level: heading ? 1 : null, text: `${key} ${at}`,
      anchor: range && { refStart: range[0], refEnd: range[1] }, mentions: cites ? [{ start: 0, end: 1, refStart: cites[0], refEnd: cites[1] }] : [],
    }))));
const at = (library: Db, address: number) => listWorkPlaces(library, address).map(({ speaks, places }) => [speaks, places.map(({ at, cited }) => (cited ? `cita ${at}` : at))]);

it("lê um pedaço do arquivo na ordem do autor, com o que não tem versículo", () => {
  const library = openLibrary(":memory:");
  const id = add(library, "a", [{ range: null }, { range: [VERSE, VERSE] }, { range: null, cites: [VERSE, VERSE] }]);
  expect(getWorkBlocks(library, id, 1, 5)).toMatchObject([{ at: 1, refStart: VERSE, mentions: [] }, { at: 2, refStart: null, mentions: [{ refStart: VERSE }] }]);
  expect(getWorkBlocks(library, id, 0, 1)).toMatchObject([{ at: 0, text: "a 0" }]);
  library.close();
});

it("abre no trecho mais próximo do versículo e guarda os outros lugares", () => {
  const library = openLibrary(":memory:");
  add(library, "a", [
    { range: [45000000, 45000999] },
    { range: [45008026, 45008030] },
    { range: [45008026, 45008026] },
    { range: [VERSE, VERSE], heading: true },
    { range: [VERSE, VERSE] },
    { range: [45008026, 45008030] },
    { range: [45009001, 45009001], cites: [VERSE, VERSE] },
  ]);
  // 3 e 5 são trechos seguidos do mesmo assunto: um lugar só.
  expect(at(library, VERSE)).toEqual([["about", [3, 1, "cita 6"]]]);
  expect(listWorkPlaces(library, VERSE)[0]!.excerpt).toBe("a 4");
  // Sem trecho próprio, vale o que vem logo antes no capítulo.
  expect(at(library, 45008033)).toEqual([["about", [5]]]);
  expect(at(library, CHAPTER)).toEqual([["about", [1]]]);
  expect(at(library, 45003001)).toEqual([["introduces", [0]]]);
  expect(at(library, 43003016)).toEqual([]);
  library.close();
});

it("separa quem só cita, das citações mais exatas às de capítulo", () => {
  const library = openLibrary(":memory:");
  add(library, "a", [{ range: null, cites: [CHAPTER, 45008999] }, { range: null, cites: [VERSE, VERSE] }]);
  expect(at(library, VERSE)).toEqual([["cites", ["cita 1", "cita 0"]]]);
  expect(at(library, CHAPTER)).toEqual([["cites", ["cita 0"]]]);
  library.close();
});
