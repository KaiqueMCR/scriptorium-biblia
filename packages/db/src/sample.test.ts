import { expect, it } from "vitest";
import { type BlockInput, getWorkSample, insertBlocks, openLibrary, replaceResource } from "./index.ts";

const library = openLibrary(":memory:");
const block = (text: string, anchor?: number, mention?: number, kind: BlockInput["kind"] = "paragraph"): BlockInput =>
  ({ kind, level: 0, text, ...(anchor && { anchor: { refStart: anchor, refEnd: anchor } }), mentions: mention ? [{ start: 0, end: 2, refStart: mention, refEnd: mention }] : [] }) as BlockInput;
const add = (key: string, blocks: BlockInput[]) => {
  let found = 0;
  replaceResource(library, { key, kind: "commentary", title: key, author: "", language: "pt", license: "", attribution: "", sourceUrl: "", hash: key }, (id) => {
    found = id;
    insertBlocks(library, id, blocks);
  });
  return found;
};
const long = (word: string) => `${word} `.repeat(20).trim();

it("mostra um parágrafo comentado, e não o título nem uma linha solta", () => {
  const id = add("a", [block(long("rosto")), block(long("titulo"), 45008028, undefined, "heading"), block("Curto.", 45008028), block(long("comentário"), 45008028)]);
  expect(getWorkSample(library, id)).toEqual({ text: long("comentário"), refStart: 45008028, refEnd: 45008028, cites: false });
});

it("sem comentário próprio, mostra onde o material cita um versículo", () => {
  expect(getWorkSample(library, add("b", [block(long("cita"), undefined, 43003016)]))).toMatchObject({ refStart: 43003016, cites: true });
});

it("corta um texto longo entre palavras, e não inventa amostra", () => {
  const text = getWorkSample(library, add("c", [block("palavra ".repeat(200), 45001001)]))!.text;
  expect(text.length).toBeLessThan(330);
  expect(text).toMatch(/palavra…$/);
  expect(getWorkSample(library, add("d", [block("Nada.")]))).toBeUndefined();
});
