import { insertLexicon, insertTokens, insertVerses, openLibrary, openUser, replaceResource, setSetting } from "@scriptorium/db";
import { expect, it } from "vitest";
import { readCommentaries, readStartup, describeStrong, readStudy, showCommentaries } from "./reader.ts";

const input = (key: string, kind: "bible" | "original" | "lexicon", language: string) => ({
  key, kind, title: key, language, license: "", attribution: "", sourceUrl: "", hash: key,
});

it("monta a abertura e junta as partes de uma palavra composta", () => {
  const library = openLibrary(":memory:");
  const user = openUser(":memory:");
  expect(readStartup(library, user)).toEqual({
    catalog: expect.any(Array), toInstall: "almeida1911", ownBibles: [], dictionary: null, numbered: false,
    bibles: [], contents: [], commentaries: [], annotations: [], highlights: [], studies: [], credits: [], session: null, appearance: { theme: "system", color: "green", zoom: 1, bibleSize: 1, commentSize: 1, preachSize: 1, noteSigns: true },
  });

  replaceResource(library, input("b", "bible", "pt"), (id) =>
    insertVerses(library, id, [{ bcv: 45003007, text: "x" }, { bcv: 45004001, text: "y" }]),
  );
  replaceResource(library, input("lex", "lexicon", "en"), (id) =>
    insertLexicon(library, id, [
      { strongId: "G1473", lemma: "ἐγώ", translit: "egō", shortDef: "I", fullDef: "" },
      { strongId: "G2532", lemma: "καί", translit: "kai", shortDef: "and", fullDef: "" },
    ]),
  );
  replaceResource(library, input("tr", "original", "grc"), (id) =>
    insertTokens(library, id, [
      { bcv: 45003007, position: 1, part: 0, word: "κἀγὼ", lemma: "ἐγώ", strongId: "G1473", morph: "P-1NS", translit: "", gloss: "" },
      { bcv: 45003007, position: 1, part: 1, word: "", lemma: "καί", strongId: "G2532", morph: "", translit: "", gloss: "" },
    ]),
  );
  setSetting(user, "theme", "dark");

  const startup = readStartup(library, user);
  expect(startup.contents).toEqual([{ book: 45, name: "Romanos", chapters: [3, 4] }]);
  expect(startup.bibles.map(({ key }) => key)).toEqual(["b"]);
  expect(startup.appearance.theme).toBe("dark");

  const [text] = readStudy(library, 45003007);
  expect(text!.words).toHaveLength(1);
  expect(text!.words[0]!.entries.map(({ definition }) => definition)).toEqual(["I", "and"]);
  expect(text!.words[0]!.entries.map(({ analysis }) => analysis)).toEqual(["pronome pessoal, 1ª pessoa, nominativo singular", ""]);
  expect(readStudy(library, 45004001)).toEqual([]);
  library.close();
  user.close();
});

it("traz o verbete do dicionário da pessoa junto com o do texto grego", () => {
  const library = openLibrary(":memory:");
  const user = openUser(":memory:");
  replaceResource(library, input("lex", "lexicon", "en"), (id) => insertLexicon(library, id, [{ strongId: "G0435G", lemma: "ἀνήρ", translit: "anēr", shortDef: "man", fullDef: "" }]));
  const token = { bcv: 45004008, part: 0, translit: "", gloss: "", morph: "" };
  replaceResource(library, input("tr", "original", "grc"), (id) =>
    insertTokens(library, id, [
      { ...token, translit: "anēr", position: 1, word: "ἀνὴρ", lemma: "ἀνήρ", strongId: "G0435G" },
      { ...token, position: 2, word: "ᾧ", lemma: "ὅς", strongId: "G3739" },
    ]),
  );
  replaceResource(library, input("dicionario:strong", "lexicon", "pt"), (id) =>
    insertLexicon(library, id, [
      { strongId: "G0435", lemma: "", translit: "aner", shortDef: "", fullDef: "1) homem\n1a) marido" },
      { strongId: "G3739", lemma: "", translit: "hos", shortDef: "", fullDef: "1) que" },
    ]),
  );
  expect(readStudy(library, 45004008)[0]!.words.map(({ translit }) => translit)).toEqual(["anēr", ""]);
  const words = readStudy(library, 45004008)[0]!.words.map(({ entries }) => entries);
  expect(words[0]).toMatchObject([{ strongId: "G0435G", lemma: "ἀνήρ", definition: "man", translation: { senses: [{ text: "homem", details: [{ label: "a", text: "marido" }] }] } }]);
  // Sem o léxico que vem com o texto grego, o da pessoa basta.
  expect(words[1]).toMatchObject([{ strongId: "G3739", lemma: "ὅς", translit: "hos", definition: "", translation: { senses: [{ text: "que" }] } }]);
  const startup = readStartup(library, user);
  expect(startup.dictionary?.title).toBe("dicionario:strong");
  expect(startup.credits.map(({ title }) => title)).toEqual(["lex", "tr"]);
  library.close();
  user.close();
});

it("lembra os comentários desligados pela chave, mesmo depois de reimportar", () => {
  const library = openLibrary(":memory:");
  const user = openUser(":memory:");
  const add = (key: string) => replaceResource(library, { ...input(key, "lexicon", "pt"), kind: "commentary" }, () => {});
  const state = () => readCommentaries(library, user).map(({ key, visible }) => `${key} ${visible}`);
  add("a");
  add("b");
  showCommentaries(user, ["a"], false);
  add("a");
  expect(state()).toEqual(["a false", "b true"]);
  showCommentaries(user, ["a", "b"], false);
  showCommentaries(user, ["b"], true);
  expect(state()).toEqual(["a false", "b true"]);
});

it("lê as palavras de uma Bíblia com números Strong, também para outra Bíblia", () => {
  const library = openLibrary(":memory:");
  const plain = replaceResource(library, input("sem", "bible", "pt"), (id) => insertVerses(library, id, [{ bcv: 1001001, text: "outra" }, { bcv: 45008028, text: "outra" }]));
  const numbered = replaceResource(library, input("com", "bible", "pt"), (id) =>
    insertVerses(library, id, [
      { bcv: 1001001, text: "criou Deus", strong: [{ start: 0, end: 5, strongId: "H1254" }] },
      { bcv: 45008028, text: "amam a Deus", strong: [{ start: 0, end: 4, strongId: "G0025" }] },
    ]),
  );
  const [hebrew] = readStudy(library, 1001001, plain);
  expect(hebrew).toMatchObject({ title: "com", numberedId: numbered, words: [{ word: "criou", entries: [{ lemma: "בָּרָא".normalize("NFC"), translation: null }] }] });
  // Sem dicionário, sobra como ela foi traduzida.
  expect(describeStrong(library, "H1254", numbered)).toMatchObject({ language: "hbo", meaning: null, total: 1, renderings: [{ text: "criou", total: 1 }] });

  replaceResource(library, input("dicionario:strong", "lexicon", "pt"), (id) =>
    insertLexicon(library, id, [{ strongId: "G0025", lemma: "", translit: "agapao", shortDef: "", fullDef: "1) com respeito às pessoas\n1a) acolher" }]),
  );
  replaceResource(library, input("tr", "original", "grc"), (id) =>
    insertTokens(library, id, [{ bcv: 45008028, position: 1, part: 0, word: "ἀγαπῶσιν", lemma: "ἀγαπάω", strongId: "G0025", morph: "", translit: "", gloss: "" }]),
  );
  const texts = readStudy(library, 45008028, plain);
  expect(texts.map(({ numberedId }) => numberedId)).toEqual([numbered, undefined]);
  expect(texts[0]!.words[0]!.entries[0]).toMatchObject({ lemma: "ἀγαπάω", form: "ἀγαπῶσιν", translation: { senses: [{ text: "com respeito às pessoas" }] } });
  expect(describeStrong(library, "G0025", numbered).meaning).toEqual({ text: "acolher", language: "pt" });
  library.close();
});
