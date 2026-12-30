import { parseQuery, toMatchExpression } from "@scriptorium/core";
import { expect, it } from "vitest";
import { countComments, countVerses, insertBlocks, insertVerseMap, insertVerses, listAnnotations, openLibrary, openUser, replaceResource, saveNote, searchComments, searchVerses, setMarked } from "./index.ts";

const input = (key: string, kind: "bible" | "commentary") => ({ key, kind, title: key, language: "pt", license: "", attribution: "", sourceUrl: "", hash: key });
const match = (text: string) => toMatchExpression(parseQuery(text)!);

const ALL = { first: 1, last: 66, limit: 10 };

it("busca versículos na ordem da Bíblia, pelo endereço canônico", () => {
  const library = openLibrary(":memory:");
  replaceResource(library, input("a", "bible"), (id) => {
    insertVerses(library, id, [{ bcv: 45014024, text: "Glória ao Senhor" }, { bcv: 45015001, text: "A glória" }, { bcv: 45001001, text: "Paz" }]);
    insertVerseMap(library, id, [[45014024, 45016025]]);
  });
  expect(searchVerses(library, match("gloria"), ALL)).toMatchObject([{ bcv: 45015001 }, { bcv: 45016025 }]);
  expect(countVerses(library, match("gloria"))).toEqual([{ book: 45, total: 2 }]);
  expect(searchVerses(library, match("glo"), { ...ALL, limit: 1 })).toMatchObject([{ bcv: 45015001 }]);
  expect(searchVerses(library, match("glo"), { ...ALL, last: 44 })).toEqual([]);
  expect(searchVerses(library, match("nada"), ALL)).toEqual([]);
});

it("busca só nos comentários ligados", () => {
  const library = openLibrary(":memory:");
  replaceResource(library, input("b", "bible"), (id) => insertVerses(library, id, [{ bcv: 45001001, text: "Paulo" }, { bcv: 45008028, text: "E sabemos" }]));
  const block = (text: string, refStart: number | null) => ({ kind: "paragraph" as const, level: null, text, mentions: [], anchor: refStart ? { refStart, refEnd: refStart } : null });
  const id = replaceResource(library, input("c", "commentary"), (id) => insertBlocks(library, id, [block("A graça", 45008028), block("graça solta", null), block("graça em João", 43003016)]));
  expect(searchComments(library, match("graça"), [], { ...ALL, first: 43 })).toMatchObject([{ at: 0, refStart: 45008028, target: 45008028 }, { at: 2, refStart: 43003016, target: null }]);
  // O que não fala de um texto da Bíblia fica no livro 0.
  expect(countComments(library, match("graça"), [])).toEqual([{ book: 0, total: 1 }, { book: 43, total: 1 }, { book: 45, total: 1 }]);
  expect(searchComments(library, match("graça"), [], { ...ALL, first: 0, last: 0 })).toMatchObject([{ at: 1, refStart: null, target: null, text: "graça solta" }]);
  expect(countComments(library, match("graça"), [id])).toEqual([]);
  // Sem comentar um trecho, o bloco leva ao primeiro versículo que cita.
  const mention = (refStart: number, start: number) => ({ refStart, refEnd: refStart, start, end: start + 1 });
  replaceResource(library, input("e", "commentary"), (id) => insertBlocks(library, id, [{ ...block("só cita", null), mentions: [mention(45008028, 0), mention(45001001, 4)] }]));
  expect(searchComments(library, match("cita"), [], ALL)).toMatchObject([{ target: 45008028 }]);
  // A introdução do livro abre no começo dele.
  replaceResource(library, input("d", "commentary"), (id) => insertBlocks(library, id, [block("abertura", 45000000)]));
  expect(searchComments(library, match("abertura"), [], ALL)).toMatchObject([{ target: 45001001 }]);
});

it("guarda uma nota e uma marca por versículo", () => {
  const user = openUser(":memory:");
  saveNote(user, 45008028, "um");
  saveNote(user, 45008028, "dois\n");
  setMarked(user, 45008028, true);
  setMarked(user, 45008028, true);
  setMarked(user, 45001001, true);
  expect(listAnnotations(user)).toEqual([{ bcv: 45001001, marked: true, note: "" }, { bcv: 45008028, marked: true, note: "dois\n" }]);
  saveNote(user, 45008028, "  ");
  setMarked(user, 45001001, false);
  expect(listAnnotations(user)).toEqual([{ bcv: 45008028, marked: true, note: "" }]);
  expect(user.prepare("SELECT count(*) FROM annotations").pluck().get()).toBe(1);
});
