import { beforeEach, expect, test } from "vitest";
import { countBackup, correctedVerses, correctVerses, type Db, getChapter, getOwnCover, insertBlocks, insertNoteCalls, insertVerseMap, insertVerses, listHighlights, listVerseCorrections, notesKey, openLibrary, openUser, parseBackup, readBackup, replaceResource, restoreBackup, restoreVerseCorrections, saveHighlight, setOwnCover, TakenError, undoVerses, verseCorrectorOf } from "./index.ts";

const V = 45008000;
let library: Db, user: Db, id: number;
const base = { key: "minha:teste", kind: "bible", title: "Teste", language: "pt", license: "", attribution: "", sourceUrl: "", hash: "a" } as const;
const TEXTS = [
  { bcv: V + 27, text: "E aquele que examina os corações sabe.", strong: [{ start: 9, end: 20, strongId: "G2045" }] },
  { bcv: V + 28, text: "E sabmos que tudo coopera. 29 Porque os que dantes conheceu.", strong: [{ start: 2, end: 8, strongId: "G1492" }, { start: 50, end: 59, strongId: "G4267" }] },
  { bcv: V + 30, text: "E aos que predestinou chamou." },
];
const fill = () => {
  replaceResource(library, { ...base, key: notesKey(base.key), kind: "commentary", hash: "n" }, (notes) =>
    insertBlocks(library, notes, [{ kind: "paragraph", level: null, text: "Uma nota.", anchor: { refStart: V + 28, refEnd: V + 28 }, mentions: [] }]));
  return replaceResource(library, base, (own) => {
    insertVerses(library, own, TEXTS);
    insertVerseMap(library, own, [[V + 30, V + 30], [V + 30, V + 31]]);
    insertNoteCalls(library, own, [{ bcv: V + 28, at: 59, block: 0 }]);
  });
};
beforeEach(() => {
  library = openLibrary(":memory:");
  user = openUser(":memory:");
  id = fill();
});
const read = () => getChapter(library, [id], 45, 8);
const words = (bcv: number) => read().filter((verse) => verse.bcv === bcv).flatMap(({ text, words = [] }) => words.map(({ start, end, strongIds }) => [text.slice(start, end), ...strongIds]));
const split = () => correctVerses(library, user, id, [V + 28], [{ bcv: V + 28, text: "E sabemos que tudo coopera." }, { bcv: V + 29, text: " Porque os que dantes  conheceu. " }]);
const grifo = (quote: string, refStart: number, refEnd = refStart) => ({ id: quote, work: base.key, refStart, refEnd, quote, before: "", after: "", color: "yellow", note: "" });

test("divide um versículo: os números, a nota e o grifo vão com as palavras", () => {
  saveHighlight(user, grifo("dantes conheceu", V + 28));
  saveHighlight(user, grifo("sabmos que", V + 28));
  const before = read();
  split();
  expect(read().map(({ bcv, text }) => [bcv - V, text])).toEqual([[27, TEXTS[0]!.text], [28, "E sabemos que tudo coopera."], [29, "Porque os que dantes conheceu."], [30, TEXTS[2]!.text], [31, TEXTS[2]!.text]]);
  expect(words(V + 28)).toEqual([["sabemos", "G1492"]]);
  expect(words(V + 29)).toEqual([["conheceu", "G4267"]]);
  expect(read()[2]!.notes).toMatchObject([{ at: 29, text: "Uma nota." }]);
  expect(library.prepare("SELECT ref_start FROM links WHERE kind = 'anchor'").pluck().all()).toEqual([V + 29]);
  expect(listHighlights(user).map(({ quote, refStart }) => [quote, refStart - V])).toEqual([["sabemos que", 28], ["dantes conheceu", 29]]);
  expect(correctedVerses(listVerseCorrections(user))).toEqual([V + 28, V + 29]);

  undoVerses(library, user, id);
  expect(read()).toEqual(before);
  expect(library.prepare("SELECT ref_start FROM links WHERE kind = 'anchor'").pluck().all()).toEqual([V + 28]);
  expect(listHighlights(user).map(({ quote, refStart }) => [quote, refStart - V]).sort()).toEqual([["dantes conheceu", 28], ["sabmos que", 28]]);
  expect(listVerseCorrections(user)).toEqual([]);
});

test("muda o número levando os seguintes, e recusa um que já existe", () => {
  expect(() => correctVerses(library, user, id, [V + 27], [{ bcv: V + 28, text: "x" }])).toThrow(TakenError);
  expect(listVerseCorrections(user)).toEqual([]);
  const run = read().filter(({ bcv }) => bcv < V + 31);
  correctVerses(library, user, id, run.map(({ bcv }) => bcv), run.map(({ bcv, text }) => ({ bcv: bcv + 1, text })));
  // O versículo que respondia por dois continua respondendo.
  expect(read().map(({ bcv }) => bcv - V)).toEqual([28, 29, 31, 32]);
  expect(words(V + 28)).toEqual([["que examina", "G2045"]]);
});

test("voltar um versículo ao arquivo desfaz tudo o que o ligou a outros, e só isso", () => {
  const before = read();
  correctVerses(library, user, id, [V + 27], [{ bcv: V + 27, text: "Outro." }]);
  split();
  correctVerses(library, user, id, [V + 29], [{ bcv: V + 29, text: "Mudado de novo." }]);
  undoVerses(library, user, id, V + 28);
  expect(read().slice(1)).toEqual(before.slice(1));
  expect(read()[0]!.text).toBe("Outro.");
});

test("uma leitura nova recebe as correções; se o texto dali mudou, elas esperam", () => {
  split();
  const reading = { verses: TEXTS, pairs: [], calls: [{ bcv: V + 28, at: 59, block: 0 }], notes: [{ kind: "paragraph" as const, level: null, text: "n", anchor: { refStart: V + 28, refEnd: V + 28 }, mentions: [] }] };
  const again = verseCorrectorOf(user)(base.key, reading);
  expect(again.verses.map(({ bcv }) => bcv - V)).toEqual([27, 28, 29, 30]);
  expect(again.notes[0]!.anchor!.refStart).toBe(V + 29);
  expect(again.calls).toEqual([{ bcv: V + 29, at: 29, block: 0 }]);
  verseCorrectorOf(user)(base.key, { ...reading, verses: [{ bcv: V + 28, text: "Outro texto." }] }).settle();
  expect(listVerseCorrections(user)[0]!.missed).toBe(true);
  // A leitura já certa não perde nada.
  const done = verseCorrectorOf(user)(base.key, { ...reading, verses: again.verses });
  done.settle();
  expect(done.verses.map(({ text }) => text)).toEqual(again.verses.map(({ text }) => text));
  expect(listVerseCorrections(user)[0]!.missed).toBe(false);
});

test("as correções e as capas vão na cópia e voltam em outro computador", () => {
  split();
  setOwnCover(user, "material", Buffer.from("imagem"));
  const copy = parseBackup(JSON.stringify(readBackup(user, 1)));
  expect(copy.format).toBe(6);
  expect(countBackup(copy)).toMatchObject({ corrections: 1, covers: 1 });
  const after = read();
  user = openUser(":memory:");
  library = openLibrary(":memory:");
  id = fill();
  for (let i = 0; i < 2; i++) {
    restoreBackup(user, copy);
    restoreVerseCorrections(library, user, copy.verses!);
  }
  expect(read()).toEqual(after);
  expect(listVerseCorrections(user)).toHaveLength(1);
  expect(getOwnCover(user, "material")?.toString()).toBe("imagem");
  expect(() => parseBackup(JSON.stringify({ ...copy, verses: [{ id: "x" }] }))).toThrow();
});
