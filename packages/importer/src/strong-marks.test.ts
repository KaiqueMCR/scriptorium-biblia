import { type Db, listOutdated, listResources, openLibrary, removeWorks } from "@scriptorium/db";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addBible, checkBible, parseUsfm, READER, rereadWork, type SourceFile } from "./index.ts";

const read = (usfm: string) => parseUsfm(`\\id GEN teste\n\\c 1\n\\p\n${usfm}`);
/** Cada número com a palavra em que ele caiu. */
const words = (usfm: string) => read(usfm).map(({ text, strong = [] }) => strong.map(({ start, end, strongId }) => `${text.slice(start, end)}=${strongId}`));

describe("números Strong em USFM", () => {
  it("ligam cada número à sua palavra", () => {
    expect(words('\\v 1 No \\w princípio|strong="H7225"\\w* \\w criou|strong="H1254"\\w* \\w Deus|strong="H430"\\w* os \\w céus|strong="H8064"\\w*.')).toEqual([
      ["princípio=H7225", "criou=H1254", "Deus=H0430", "céus=H8064"],
    ]);
  });

  it("acertam o lugar depois da limpeza do texto", () => {
    // Sinal de parágrafo, espaços sobrando, quebra de linha, nota no meio e acento em duas partes.
    expect(words('\\v 1 ¶  Ele   \\w disse|strong="H559"\\w* ,\n\\f + \\ft nota\\f*\n\\q1 a\u0301gua \\w  viva |strong="H2416"\\w* ; \\w fim|strong="H7093"\\w*')).toEqual([
      ["disse=H0559", "viva=H2416", "fim=H7093"],
    ]);
  });

  it("aceitam expressões, mais de um número e marcas dentro de outras", () => {
    expect(words('\\v 1 \\wj \\+w deu à luz|strong="H3205"\\+w*\\wj* e \\w criou|lemma="x" strong="h0853,strong:H01254 H1254"\\w*')).toEqual([
      ["deu à luz=H3205", "criou=H0853", "criou=H1254"],
    ]);
  });

  it("não adivinham: número sem letra, zero e palavra vazia ficam de fora", () => {
    expect(read('\\v 1 \\w um|strong="1254"\\w* \\w dois|strong="H0"\\w* \\w três|lemma="y"\\w* \\w |strong="H1"\\w*fim')).toEqual([{ chapter: 1, verse: 1, text: "um dois três fim" }]);
  });

  it("acompanham o versículo partido em 1a e 1b", () => {
    expect(words('\\v 1a \\w Um|strong="H259"\\w* dia\n\\v 1b e \\w noite|strong="H3915"\\w*')).toEqual([["Um=H0259", "noite=H3915"]]);
  });
});

describe("números Strong na biblioteca", () => {
  const source = (text: string): SourceFile => ({ name: "genesis.usfm", bytes: new TextEncoder().encode(text) });
  const FILE = source('\\id GEN\n\\c 1\n\\p\n\\v 1 No \\w princípio|strong="H7225"\\w* \\w criou|strong="H1254"\\w* Deus.\n\\v 2 E a \\w terra|strong="H776"\\w*.');
  let library: Db;
  beforeEach(() => {
    library = openLibrary(":memory:");
    addBible(library, [FILE], { title: "Minha", language: "pt", hash: checkBible([FILE]).hash });
  });
  afterEach(() => library.close());

  const marks = () =>
    library.prepare("SELECT bcv, substr(text, start_offset + 1, end_offset - start_offset), strong_id FROM verse_strong JOIN verses ON verses.id = verse_id ORDER BY 1, start_offset").raw().all();
  const ALL = [[1001001, "princípio", "H7225"], [1001001, "criou", "H1254"], [1001002, "terra", "H0776"]];
  const key = () => listResources(library)[0]!.key!;

  it("são gravados com o versículo e saem com a Bíblia", () => {
    expect(marks()).toEqual(ALL);
    removeWorks(library, [key()]);
    expect(library.prepare("SELECT count(*) FROM verse_strong").pluck().get()).toBe(0);
  });

  it("entram na releitura de uma Bíblia importada antes deles", () => {
    library.exec("DELETE FROM verse_strong; UPDATE resources SET reader = 3");
    expect(rereadWork(library, key(), [FILE])).toBe("updated");
    expect(marks()).toEqual(ALL);
    library.exec("UPDATE resources SET reader = 3");
    expect(rereadWork(library, key(), [FILE])).toBe("same");
    expect(listOutdated(library, READER)).toEqual([]);
  });
});
