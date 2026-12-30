import { formatReference } from "@scriptorium/core";
import { strToU8 } from "fflate";
import { expect, it } from "vitest";
import { getChapter, openLibrary } from "@scriptorium/db";
import { addBible, checkBible, readBibleFiles } from "./bible.ts";
import { openFile } from "./open.ts";
import { rereadWork } from "./reread.ts";

const read = async (name: string, text: string) =>
  readBibleFiles([await openFile({ name, bytes: strToU8(text) })]).notes.map(({ anchor, text }) => [anchor ? formatReference(anchor) : "-", text]);

it("liga a nota de um USFM ao versículo da chamada", async () => {
  expect(await read("rm.usfm", `\\id ROM x
\\c 8
\\s Vida\\f + \\ft Sobre o título.\\f*
\\p
\\v 1 Nenhuma condenação\\f + \\fr 8.1 \\ft Ou \\fqa nenhum juízo\\f* há.
\\v 2 A lei\\x - \\xo 8.2 \\xt Jo 3.16\\x* me livrou.
\\v 3 \\f + \\ft Alguns manuscritos omitem este versículo.\\f*
\\v 4 Fim.`)).toEqual([
    ["Romanos 8", "Sobre o título."], ["Romanos 8:1", "Ou nenhum juízo"], ["Romanos 8:2", "Jo 3.16"], ["Romanos 8:3", "Alguns manuscritos omitem este versículo."],
  ]);
});

const page = (notes: string) => `<h1>Romanos</h1><h2>8<sup><a id="c0" href="#n0">x</a></sup></h2>
  <p><sup>1</sup>Um.<sup><a id="c1" href="#n1">a</a></sup> <sup>2</sup>Dois. <sup>3</sup>Três.<sup><a id="c2" href="#n2">b</a></sup></p>${notes}`;
const note = (id: number, label: string, text: string) => `<p id="n${id}"><a href="#c${id}">${label}</a> ${text}</p>`;

it("completa o versículo com o endereço escrito na nota, mas a chamada decide", async () => {
  expect(await read("rm.html", page(note(0, "x", "8 título Em grego.") + note(1, "a", "8.1-2 Ou primeiro.") + note(2, "b", "7.3 Ou terceiro.")))).toEqual([
    ["Romanos 8", "Em grego."], ["Romanos 8:1–2", "Ou primeiro."], ["Romanos 8:3", "7.3 Ou terceiro."],
  ]);
});

it("guarda as notas reunidas no fim do livro, até a que não tem chamada", async () => {
  expect(await read("rm.txt", "Romanos 8\n1 Um[a].\n2 Dois[b].\n3 Três[c].\n[a] Ou primeiro. [b] Ou segundo. [c] Ou terceiro. [d] 8:2 Outra. [e] Solta.")).toEqual([
    ["Romanos 8:1", "Ou primeiro."], ["Romanos 8:2", "Ou segundo."], ["Romanos 8:2", "Outra."], ["Romanos 8:3", "Ou terceiro."], ["-", "Solta."],
  ]);
});

/** O texto de cada versículo com um * onde a nota é chamada. */
const marked = async (name: string, text: string) => {
  const { verses, notes } = readBibleFiles([await openFile({ name, bytes: strToU8(text) })]);
  return verses.map(({ bcv, text }) =>
    notes.flatMap(({ call }) => (call?.bcv === bcv ? [call.at] : [])).sort((a, b) => b - a).reduce((line, at) => `${line.slice(0, at)}*${line.slice(at)}`, text));
};

it("guarda o ponto do texto em que cada formato chama a nota", async () => {
  expect(await marked("rm.usfm", `\\id ROM x
\\c 8
\\p
\\v 1 Nenhuma  condenação\\f + \\ft Ou juízo\\f* , há\\f + \\ft Ou havia\\f*.
\\v 2a A lei
\\v 2b me\\f + \\ft Ou te\\f* livrou.`)).toEqual(["Nenhuma condenação*, há*.", "A lei me* livrou."]);
  expect(await marked("rm.html", page(note(0, "x", "Em grego.") + note(1, "a", "Ou primeiro.") + note(2, "b", "Ou terceiro.")))).toEqual(["Um.*", "Dois.", "Três.*"]);
  expect(await marked("rm.txt", "Romanos 8\n1 Um[a] só.\n2 Dois[b] e[c] três.\n3 Fim.\n[a] Ou primeiro. [b] Ou segundo. [c] Ou terceiro.")).toEqual(["Um* só.", "Dois* e* três.", "Fim."]);
});

it("sem chamada no arquivo, a nota fica no começo do versículo que ela diz", async () => {
  const { notes } = readBibleFiles([await openFile({ name: "rm.txt", bytes: strToU8("Romanos 8\n1 Um[a].\n2 Dois[b].\n3 Três[c].\n[a] Ou primeiro. [b] Ou segundo. [c] Ou terceiro. [d] 8:2 Outra.") })]);
  expect(notes.find(({ text }) => text === "Outra.")?.call).toEqual({ bcv: 45_008_002, at: 0 });
});

it("a releitura acrescenta as chamadas a uma Bíblia importada antes delas", async () => {
  const library = openLibrary(":memory:");
  const files = [await openFile({ name: "rm.usfm", bytes: strToU8("\\id ROM x\n\\c 8\n\\p\n\\v 1 Um\\f + \\ft Ou primeiro\\f* só.") })];
  addBible(library, files, { title: "Minha", language: "pt", hash: checkBible(files).hash });
  const { key, id } = library.prepare("SELECT key, id FROM resources WHERE kind = 'bible'").get() as { key: string; id: number };
  library.prepare("DELETE FROM note_calls").run();
  expect(rereadWork(library, key, files)).toBe("updated");
  expect(getChapter(library, [id], 45, 8)[0]).toMatchObject({ text: "Um só.", notes: [{ at: 2, text: "Ou primeiro" }] });
  expect(rereadWork(library, key, files)).toBe("same");
  library.close();
});
