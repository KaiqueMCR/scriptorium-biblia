import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { BOOKS } from "@scriptorium/core";
import { getChapter, type Highlight, listHighlights, listResources, moveHighlights, openLibrary, openUser, saveHighlight } from "@scriptorium/db";
import { strToU8, zipSync } from "fflate";
import { expect, it } from "vitest";
import { BOOK_CODES, CATALOG, type CatalogItem, getCatalogItem, installItem, isOutdated, moveHighlight, updateItem } from "./index.ts";

const bible = (romans: string) =>
  zipSync(Object.fromEntries(BOOKS.map(({ number, chapters }, i) => [
    `${number}.usfm`,
    strToU8(`\\id ${BOOK_CODES[i]} x\n` + (number === 45 ? romans : "") + Array.from({ length: chapters - (number === 45 ? 1 : 0) }, (_, c) => `\\c ${c + (number === 45 ? 2 : 1)}\n\\p\n\\v 1 Texto\n`).join("")),
  ])));
const OLD = bible("\\c 1\n\\p\n\\v 1 Esperamos compaciencia, e o pais todo.\n\\v 2 Porque o Senhor sustem os justos.\n\\v 3 Fim.\n");
const NEW = bible("\\c 1\n\\p\n\\v 1 Esperamos com paciência, e o país todo.\n\\v 2 Porque o Senhor sustém os justos.\n\\v 3 Fim.\n");
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const almeida = getCatalogItem("almeida1911");
const item = (bytes: Uint8Array): CatalogItem => ({ ...almeida, bundled: { file: "x.zip", sha256: sha256(bytes) } });
const mark = (id: string, refStart: number, refEnd: number, quote: string): Highlight => ({ id, work: almeida.key, refStart, refEnd, quote, before: "", after: "", color: "amarelo", note: "minha" });

it("o resumo no catálogo é o do arquivo que vai no app", () => {
  for (const { bundled } of CATALOG) {
    if (bundled) expect(sha256(readFileSync(new URL(`../../../apps/desktop/resources/${bundled.file}`, import.meta.url)))).toBe(bundled.sha256);
  }
});

it("troca a obra no mesmo lugar, e os grifos seguem as palavras corrigidas", () => {
  const library = openLibrary(":memory:"), user = openUser(":memory:");
  installItem(library, item(OLD), [OLD]);
  installItem(library, getCatalogItem("blivre"), [bible("\\c 1\n\\p\n\\v 1 Outra.\n")]);
  const order = listResources(library).map(({ id, key }) => [id, key]);
  const marks = [
    mark("a", 45001001, 45001001, "compaciencia"),
    mark("b", 45001001, 45001001, "o pais"),
    mark("c", 45001001, 45001002, "pais todo.\nPorque o Senhor sustem"),
    mark("d", 45001002, 45001002, "Porque"),
    { ...mark("e", 45001001, 45001001, "compaciencia"), work: "blivre" },
  ];
  for (const highlight of marks) saveHighlight(user, highlight);
  expect(isOutdated(library, item(OLD))).toBe(false);
  expect(isOutdated(library, item(NEW))).toBe(true);

  expect(updateItem(library, item(NEW), [NEW], listHighlights(user), (moved) => moveHighlights(user, moved))).toBe(true);
  expect(listResources(library).map(({ id, key }) => [id, key])).toEqual(order);
  expect(getChapter(library, [order[0]![0] as number], 45, 1)[0]!.text).toBe("Esperamos com paciência, e o país todo.");
  const after = new Map(listHighlights(user).map((highlight) => [highlight.id, highlight]));
  // Vários erros no mesmo versículo contam como um trecho só: o grifo pode crescer, mas nunca se perde.
  expect(getChapter(library, [order[0]![0] as number], 45, 1)[0]!.text).toContain(after.get("a")!.quote);
  expect(after.get("a")!.quote).toContain("com paciência");
  expect(after.get("b")!.quote).toContain("o país");
  expect(after.get("c")!.quote.split("\n")[1]).toBe("Porque o Senhor sustém");
  expect(after.get("d")).toEqual(marks[3]);
  expect(after.get("e")).toEqual(marks[4]);
  expect(after.get("a")).toMatchObject({ color: "amarelo", note: "minha" });
  // Em dia, ou removida: nada a fazer.
  expect(updateItem(library, item(NEW), [NEW], [], () => {})).toBe(false);
  expect(isOutdated(openLibrary(":memory:"), item(NEW))).toBe(false);
});

it("se os grifos não puderem ser gravados, o texto antigo continua", () => {
  const library = openLibrary(":memory:");
  installItem(library, item(OLD), [OLD]);
  expect(() => updateItem(library, item(NEW), [NEW], [mark("a", 45001001, 45001001, "compaciencia")], () => { throw new Error("disco cheio"); })).toThrow("disco cheio");
  expect(isOutdated(library, item(NEW))).toBe(true);
  expect(getChapter(library, [1], 45, 1)[0]!.text).toContain("compaciencia");
});

it("um grifo que já não era achado fica como está", () => {
  expect(moveHighlight(mark("a", 1, 1, "nada disso"), ["um texto"], ["outro texto"])).toBeNull();
  expect(moveHighlight(mark("a", 1, 1, "um só"), ["um só pais"], ["um só país"])).toBeNull();
  expect(moveHighlight(mark("a", 1, 1, "so"), ["eis so"], ["eis só"])).toMatchObject({ quote: "só", before: "eis ", after: "" });
});
