import { insertLexicon, insertTokens, getLexicon, listResources, openLibrary, replaceResource } from "@scriptorium/db";
import { expect, it } from "vitest";
import { addDictionary, checkDictionary, type PdfItem, type PdfPage, readStrong } from "./index.ts";

type Row = [text: string, size?: number, x?: number];
/** Verbetes inventados, no desenho do dicionário: número e palavra maiores, sentidos na margem. */
function page(rows: Row[]): PdfPage {
  let y = 800;
  const items = rows.flatMap(([text, size = 12, x = 66]): PdfItem[] => {
    y -= 18;
    // O número e a palavra vêm em pedaços, a palavra repetida para parecer mais escura.
    const parts = size > 12 ? text.split(/(?<=\d) /) : [text];
    return parts.map((part, i) => ({ text: i > 0 ? ` ${part}` : part, x: x + i * 30, y: y + i * 0.2, width: 50, size, bold: false }));
  });
  return { width: 595, height: 842, items };
}
const word = (number: string, name: string, ...senses: string[]): Row[] => [[`${number} ${name}`, 14, 85], ["de origem incerta; n m", 12, 85], ...senses.map((sense): Row => [sense])];
const filler = Array.from({ length: 20 }, (_, i) => word(String(100 + i), "λογος logos", "1) palavra")).flat();

it("lê número, transliteração e sentidos, e para onde as palavras acabam", () => {
  const entries = readStrong([
    page([...word("089", "אגא ’Age’", "1) nome inventado"), ...word("01000", "בבב babab", "1) mil")]),
    page([
      ...word("25", "αγαπαω agapao", "1) gostar de", "1a) gostar muito, em uma frase que", "continua na outra linha", "Sinônimos ver verbete 5914", "1) isto já não é do verbete"),
      ["26 εχω echo incluindo uma forma", 14, 85], ["σχεω scheo", 13, 85], ["verbo", 12, 85], ["1) ter"],
      ...word("26", "αλλος allos", "1) repetido"),
      ...word("5914", "αλλος allos", "1) sinônimos, e não uma palavra"),
    ]),
    page(filler),
    page([["Apêndice", 20], ["1) um texto qualquer"]]),
  ]);
  expect(entries.slice(0, 4)).toEqual([
    { strongId: "H0089", translit: "’Age’", senses: "1) nome inventado" },
    { strongId: "H1000", translit: "babab", senses: "1) mil" },
    { strongId: "G0025", translit: "agapao", senses: "1) gostar de\n1a) gostar muito, em uma frase que continua na outra linha" },
    { strongId: "G0026", translit: "echo incluindo uma forma", senses: "1) ter" },
  ]);
  expect(entries).toHaveLength(24);
  expect(entries.at(-1)).toEqual({ strongId: "G0119", translit: "logos", senses: "1) palavra" });
});

it("não confunde um livro com capítulos numerados com um dicionário", () => {
  const chapters = Array.from({ length: 40 }, (_, i): Row[] => [[`${i + 1} A graça`, 16], ["1) um ponto do capítulo"]]);
  expect(readStrong(chapters.map(page))).toEqual([]);
  expect(readStrong([page(filler.slice(0, 9))])).toEqual([]);
});

it("confere e grava um dicionário só, sem tocar no que veio com o texto grego", () => {
  const library = openLibrary(":memory:");
  const file = { name: "d.pdf", bytes: new Uint8Array([1]) };
  const entries = [{ strongId: "G4286", translit: "prothesis", senses: "1) propósito" }];
  expect(checkDictionary(library, file, entries)).toMatchObject({ covered: null, greek: 1, hebrew: 0, replaces: null, sample: { word: "prothesis" } });

  const input = { title: "x", language: "grc", license: "", attribution: "", sourceUrl: "" };
  replaceResource(library, { ...input, key: "lex", hash: "lex", kind: "lexicon" }, (id) => insertLexicon(library, id, [{ strongId: "G4286", lemma: "πρόθεσις", translit: "", shortDef: "purpose", fullDef: "" }]));
  const token = { bcv: 45008028, part: 0, word: "x", lemma: "", morph: "", translit: "", gloss: "" };
  replaceResource(library, { ...input, key: "tr", hash: "tr", kind: "original" }, (id) =>
    insertTokens(library, id, [{ ...token, position: 1, strongId: "G4286" }, { ...token, position: 2, strongId: "G4286G" }, { ...token, position: 3, strongId: "G0001" }, { bcv: 45008028, position: 4, part: 0, word: "x", lemma: "", strongId: null as never, morph: "", translit: "", gloss: "" }]));
  const check = checkDictionary(library, file, entries);
  expect(check.covered).toBeCloseTo(2 / 3);
  expect(check.sample.word).toBe("πρόθεσις");

  expect(() => addDictionary(library, file, entries, { title: " ", hash: check.hash })).toThrow("nome");
  expect(() => addDictionary(library, { ...file, bytes: new Uint8Array([2]) }, entries, { title: "A", hash: check.hash })).toThrow("mudou");
  expect(addDictionary(library, file, entries, { title: "A", hash: check.hash })).toEqual({ title: "A", replaced: false });
  expect(checkDictionary(library, file, entries).replaces).toBe("A");
  expect(addDictionary(library, file, entries, { title: "B", hash: check.hash })).toEqual({ title: "B", replaced: true });
  expect(listResources(library).map(({ title }) => title)).toEqual(["x", "x", "B"]);
  expect(getLexicon(library, "G4286").map(({ shortDef, fullDef }) => shortDef + fullDef)).toEqual(["purpose", "1) propósito"]);
  library.close();
});
