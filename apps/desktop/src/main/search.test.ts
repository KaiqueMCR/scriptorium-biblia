import { type Db, insertVerses, openLibrary, openUser, replaceResource, saveHighlight, saveNote, setMarked } from "@scriptorium/db";
import { importCommentary } from "@scriptorium/importer";
import { expect, it } from "vitest";
import type { SearchOptions } from "../shared/api.ts";
import { listAnnotated, search as searchAll } from "./search.ts";

const DEFAULTS: SearchOptions = { section: "verses", scope: null, exact: false, limit: 50, bibles: [] };
const search = (library: Db, user: Db, text: string, options: Partial<SearchOptions> = {}) => searchAll(library, user, text, [], { ...DEFAULTS, ...options });

it("junta endereço, Bíblia e notas", () => {
  const library = openLibrary(":memory:");
  const user = openUser(":memory:");
  const id = replaceResource(
    library,
    { key: "a", kind: "bible", title: "Bíblia A", language: "pt", license: "", attribution: "", sourceUrl: "", hash: "a" },
    (id) => insertVerses(library, id, [{ bcv: 45001001, text: "Paulo, servo" }, { bcv: 45001002, text: "Graça a vós" }]),
  );
  saveNote(user, 45001002, "Ver paulo");
  setMarked(user, 45001001, true);

  expect(search(library, user, "rm 1:2").reference).toEqual({ label: "Romanos 1:2", bcv: 45001002 });
  expect(search(library, user, "Romanos").reference).toMatchObject({ bcv: 45001001 });
  expect(search(library, user, "jo 3:16").reference).toEqual({ label: "João 3:16", bcv: null });
  expect(search(library, user, "p")).toEqual({ reference: null, found: null });
  const verse = { bcv: 45001001, label: "Romanos 1:1", source: "Bíblia A", language: "pt", text: "Paulo, servo", ranges: [{ start: 0, end: 5 }], others: [] };
  const totals = { verses: 1, comments: 0, notes: 1 };
  expect(search(library, user, "PAU")).toEqual({ reference: null, found: { totals, section: "verses", books: [{ book: 45, total: 1 }], total: 1, hits: [verse] } });
  const note = { bcv: 45001002, label: "Romanos 1:2", source: "", language: "", text: "Ver paulo", ranges: [{ start: 4, end: 9 }], others: [] };
  expect(search(library, user, "PAU", { section: "notes" }).found).toEqual({ totals, section: "notes", books: [{ book: 45, total: 1 }], total: 1, hits: [note] });
  // Uma seção vazia dá lugar à primeira que tem algo.
  expect(search(library, user, "ver", { section: "comments" }).found).toMatchObject({ section: "notes", total: 1 });
  const plain = { work: "a", title: "Bíblia A", language: "pt", ids: [] };
  expect(listAnnotated(library, user, id)).toEqual([
    { bcv: 45001001, label: "Romanos 1:1", marked: true, note: "", passages: [{ ...plain, verses: [{ bcv: 45001001, text: "Paulo, servo" }] }] },
    { bcv: 45001002, label: "Romanos 1:2", marked: false, note: "Ver paulo", passages: [{ ...plain, verses: [{ bcv: 45001002, text: "Graça a vós" }] }] },
  ]);

  const grifo = { id: "g", work: "a", refStart: 45001001, refEnd: 45001002, quote: "servo\nGraça", before: "", after: "", color: "pink", note: "" };
  saveHighlight(user, grifo);
  // O grifo se junta ao versículo em que começa, com o texto inteiro até onde termina.
  expect(listAnnotated(library, user, id)[0]).toEqual({
    bcv: 45001001, label: "Romanos 1:1–2", marked: true, note: "",
    passages: [{ ...plain, verses: [{ bcv: 45001001, text: "Paulo, servo" }, { bcv: 45001002, text: "Graça a vós" }], ids: ["g"] }],
  });
  // Sem a tradução na biblioteca, ele continua na lista.
  saveHighlight(user, { ...grifo, id: "fora", work: "removida" });
  expect(listAnnotated(library, user, id)[0]!.passages[1]).toEqual({ work: "removida", title: "", language: "", verses: [], ids: ["fora"] });
  saveHighlight(user, { ...grifo, note: "Paulo outra vez" });
  expect(search(library, user, "PAU", { section: "notes" }).found!.hits.map(({ label }) => label)).toEqual(["Romanos 1:1–2", "Romanos 1:2"]);
});

it("um resultado por versículo, com filtro, palavra exata e lista até o fim", () => {
  const library = openLibrary(":memory:");
  const user = openUser(":memory:");
  const add = (key: string, verses: [number, string][]) =>
    replaceResource(library, { key, kind: "bible", title: key, language: "pt", license: "", attribution: "", sourceUrl: "", hash: key }, (id) =>
      insertVerses(library, id, verses.map(([bcv, text]) => ({ bcv, text }))),
    );
  add("A", [[1001001, "dar graças"], ...Array.from({ length: 300 }, (_, i): [number, string] => [19001001 + i, "graça"]), [45001005, "a graça em A"]]);
  const second = add("B", [[1001001, "a graça"], [45001005, "a graça em B"], [45001007, "graça e paz"]]);
  const found = (options: Partial<SearchOptions>) => search(library, user, "graça", options).found!;

  expect(found({})).toMatchObject({ totals: { verses: 303 }, total: 303, books: [{ book: 1, total: 1 }, { book: 19, total: 300 }, { book: 45, total: 2 }] });
  expect(found({}).hits).toHaveLength(50);
  expect(found({ limit: 350 }).hits.at(-1)!.label).toBe("Romanos 1:7");
  // O filtro vale antes do limite: Romanos aparece mesmo depois de 300 salmos.
  const romans = found({ scope: 45, bibles: [second] });
  expect(romans).toMatchObject({ totals: { verses: 303 }, total: 2 });
  expect(romans.hits.map(({ label, source, others }) => [label, source, others.map(({ text }) => text)])).toEqual([["Romanos 1:5", "B", ["a graça em A"]], ["Romanos 1:7", "B", []]]);
  expect([found({ scope: "old" }).total, found({ scope: "new" }).total, found({ scope: 40 }).total]).toEqual([301, 2, 0]);
  // "graças" fica de fora, mas a outra tradução ainda traz o versículo.
  const exact = found({ exact: true }).hits[0]!;
  expect([exact.text, exact.others]).toEqual(["a graça", []]);
});

it("um endereço leva primeiro ao comentário, e não ao sumário", () => {
  const library = openLibrary(":memory:");
  const user = openUser(":memory:");
  const add = (name: string, text: string) => importCommentary(library, new TextEncoder().encode(text), name);
  const contents = ["1:1-17", "1:18-25", "2:1-12", "2:13-23", "3:1-12"].map((place) => `Mateus ${place} • Título`).join("\n\n");
  add("Um.md", `# Um\n\n${contents}\n\nUma apresentação da coleção, com texto de verdade.\n\n## Mateus 1:1-17\n\nA genealogia, comentada.\n\n## Mateus 2:1-12\n\nOs magos, como em Mateus 1:1.`);
  add("Mateus.md", "# Mateus\n\n## Capítulo 1\n\nOutro autor.");
  const hits = (text: string, options: Partial<SearchOptions> = {}) =>
    search(library, user, text, { section: "comments", ...options }).found!.hits.map(({ source, label, text }) => `${source}: ${label}: ${text}`);

  expect(hits("Mateus 1").slice(0, 2)).toEqual(["Um: Mateus 1:1–17: Mateus 1:1-17", "Mateus: Mateus 1: Capítulo 1"]);
  expect(hits("mt 1:5")).toEqual([]);
  expect(hits("mateus 1:1")[0]).toBe("Um: Mateus 1:1–17: Mateus 1:1-17");
  expect(new Set(hits("Mateus 1")).size).toBe(hits("Mateus 1").length);
  // O sumário continua na busca, depois.
  expect(hits("Mateus 1").some((hit) => hit.endsWith("Mateus 1:18-25 • Título"))).toBe(true);
  expect(hits("Mateus 1", { limit: 1 })).toHaveLength(1);
  expect(hits("genealogia")).toEqual(["Um: Mateus 1:1–17: A genealogia, comentada."]);
});
