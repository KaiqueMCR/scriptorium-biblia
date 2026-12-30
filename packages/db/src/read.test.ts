import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  type Db,
  getChapter,
  getLexicon,
  getWords,
  listOccurrences,
  listRenderings,
  listWordUses,
  insertLexicon,
  insertTokens,
  insertVerseMap,
  insertVerses,
  listResources,
  openLibrary,
  replaceResource,
  type ResourceInput,
} from "./index.ts";

let library: Db;
beforeEach(() => {
  library = openLibrary(":memory:");
});
afterEach(() => library.close());

const resource = (key: string, kind: ResourceInput["kind"] = "bible"): ResourceInput => ({
  key, kind, title: key, language: "pt", license: "teste", attribution: "teste", sourceUrl: "", hash: key,
});

it("lista onde uma palavra aparece no livro, com o texto alinhado", () => {
  const bible = replaceResource(library, resource("a"), (id) => {
    insertVerses(library, id, [{ bcv: 45001001, text: "um" }, { bcv: 45014024, text: "doxologia" }]);
    insertVerseMap(library, id, [[45014024, 45016025]]);
  });
  const word = { position: 1, part: 0, word: "x", lemma: "x", strongId: "G1", morph: "", translit: "", gloss: "" };
  replaceResource(library, resource("g", "original"), (id) =>
    insertTokens(library, id, [
      { ...word, bcv: 45001001 }, { ...word, bcv: 45001001, position: 2 }, { ...word, bcv: 45014024 },
      { ...word, bcv: 45016025 }, { ...word, bcv: 46001001 }, { ...word, bcv: 45001002, strongId: "G2" },
    ]),
  );
  expect(listOccurrences(library, "G1", 45, bible)).toEqual([
    { bcv: 45001001, text: "um" }, { bcv: 45014024, text: "" }, { bcv: 45016025, text: "doxologia" },
  ]);
});

it("conta como uma Bíblia com números Strong traduziu uma palavra", () => {
  const mark = (start: number, end: number, strongId = "G0025") => ({ start, end, strongId });
  const other = replaceResource(library, resource("sem"), (id) => insertVerses(library, id, [{ bcv: 45001001, text: "outra" }]));
  const bible = replaceResource(library, resource("com"), (id) => {
    insertVerses(library, id, [
      { bcv: 45001001, text: "Ama e amam", strong: [mark(0, 3), mark(6, 10), mark(6, 10, "G2316")] },
      { bcv: 45014024, text: "ama", strong: [mark(0, 3)] },
      { bcv: 46001001, text: "ama", strong: [mark(0, 3)] },
    ]);
    insertVerseMap(library, id, [[45014024, 45016025]]);
  });
  expect(listRenderings(library, "G0025", bible)).toEqual([{ text: "ama", total: 3 }, { text: "amam", total: 1 }]);
  expect(listOccurrences(library, "G0025", 45, other, bible)).toEqual([{ bcv: 45001001, text: "outra" }, { bcv: 45016025, text: "" }]);
  // Na própria Bíblia dos números, a lista diz onde a palavra está; os usos vêm da Bíblia inteira, pelo endereço comum.
  expect(listOccurrences(library, "G0025", 45, bible, bible)).toEqual([
    { bcv: 45001001, text: "Ama e amam", marks: [{ start: 0, end: 3 }, { start: 6, end: 10 }] },
    { bcv: 45016025, text: "ama", marks: [{ start: 0, end: 3 }] },
  ]);
  expect(listWordUses(library, "G0025", bible)).toEqual([
    { bcv: 45001001, text: "Ama" }, { bcv: 45001001, text: "amam" }, { bcv: 45016025, text: "ama" }, { bcv: 46001001, text: "ama" },
  ]);
  expect(listWordUses(library, "G0025")).toEqual([]);
  const [verse] = getChapter(library, [bible], 45, 1);
  expect(verse!.words).toEqual([{ start: 0, end: 3, strongIds: ["G0025"] }, { start: 6, end: 10, strongIds: ["G0025", "G2316"] }]);
  expect(getChapter(library, [other], 45, 1)[0]).not.toHaveProperty("words");
  expect(getChapter(library, [bible], 45, 16)[0]!.words).toHaveLength(1);
});

describe("getChapter", () => {
  it("alinha traduções com numeração diferente", () => {
    const a = replaceResource(library, resource("a"), (id) =>
      insertVerses(library, id, [{ bcv: 45014023, text: "a14" }, { bcv: 45016025, text: "a16" }]),
    );
    const b = replaceResource(library, resource("b"), (id) => {
      insertVerses(library, id, [{ bcv: 45014023, text: "b14" }, { bcv: 45014024, text: "b doxologia" }]);
      insertVerseMap(library, id, [[45014024, 45016025]]);
    });
    expect(getChapter(library, [a, b], 45, 14).map((verse) => verse.text)).toEqual(["a14", "b14"]);
    expect(getChapter(library, [a, b], 45, 16)).toEqual([
      { resourceId: a, bcv: 45016025, sourceBcv: 45016025, text: "a16" },
      { resourceId: b, bcv: 45016025, sourceBcv: 45014024, text: "b doxologia" },
    ]);
  });

  it("traz só as obras pedidas e inclui o título", () => {
    const a = replaceResource(library, resource("a"), (id) =>
      insertVerses(library, id, [{ bcv: 19003000, text: "Salmo de Davi" }, { bcv: 19003001, text: "SENHOR" }]),
    );
    replaceResource(library, resource("b"), (id) => insertVerses(library, id, [{ bcv: 19003001, text: "outra" }]));
    expect(getChapter(library, [a], 19, 3).map((verse) => verse.text)).toEqual(["Salmo de Davi", "SENHOR"]);
    expect(getChapter(library, [], 19, 3)).toEqual([]);
  });
});

describe("replaceResource", () => {
  it("substitui sem duplicar e volta atrás se falhar", () => {
    const fill = (text: string) => (id: number) => insertVerses(library, id, [{ bcv: 45001001, text }]);
    replaceResource(library, resource("a"), fill("antigo"));
    const id = replaceResource(library, resource("a"), fill("novo"));
    expect(listResources(library)).toHaveLength(1);
    expect(getChapter(library, [id], 45, 1)[0]!.text).toBe("novo");

    expect(() => replaceResource(library, resource("a"), () => { throw new Error("falhou"); })).toThrow("falhou");
    expect(getChapter(library, [id], 45, 1)[0]!.text).toBe("novo");
  });
});

describe("texto original", () => {
  it("liga a palavra ao verbete", () => {
    replaceResource(library, resource("grego", "original"), (id) =>
      insertTokens(library, id, [
        { bcv: 45008028, position: 2, part: 0, word: "δὲ", lemma: "δέ", strongId: "G1161", morph: "CONJ", translit: "de", gloss: "now" },
        { bcv: 45008028, position: 1, part: 0, word: "Οἴδαμεν", lemma: "εἴδω", strongId: "G6063", morph: "V", translit: "", gloss: "" },
      ]),
    );
    replaceResource(library, resource("lexico", "lexicon"), (id) =>
      insertLexicon(library, id, [{ strongId: "G1161", lemma: "δέ", translit: "de", shortDef: "but/and", fullDef: "" }]),
    );
    const words = getWords(library, 45008028);
    expect(words.map((word) => word.word)).toEqual(["Οἴδαμεν", "δὲ"]);
    expect(getLexicon(library, words[1]!.strongId!)[0]!.shortDef).toBe("but/and");
    expect(getLexicon(library, "G9999")).toEqual([]);
  });
});
