import { type Db, getWorkBlocks, listCommentaries, listCommentaryChapters, listWorkPlaces, openLibrary, removeCommentary, renameCommentary } from "@scriptorium/db";
import { afterEach, beforeEach, expect, it } from "vitest";
import { importCommentary } from "./index.ts";

let library: Db;
beforeEach(() => {
  library = openLibrary(":memory:");
});
afterEach(() => library.close());

const add = (text: string, name = "notas.md") => importCommentary(library, new TextEncoder().encode(text), name);
/** Os trechos ligados ao versículo, do mais específico ao mais amplo, até a introdução do livro. */
const shown = (bcv: number) => {
  const passages: [start: number, end: number, texts: string[]][] = [];
  for (const { refStart, refEnd, text } of listCommentaries(library).flatMap(({ id }) => getWorkBlocks(library, id, 0, 1000))) {
    if (refStart === null || refEnd === null) continue;
    const intro = refStart % 1_000_000 === 0 && Math.floor(refStart / 1_000_000) === Math.floor(bcv / 1_000_000);
    if (!intro && (refStart > bcv || refEnd < bcv)) continue;
    const last = passages.at(-1);
    if (last?.[0] === refStart && last[1] === refEnd) last[2].push(text);
    else passages.push([refStart, refEnd, [text]]);
  }
  return passages.sort((a, b) => Number(a[0] % 1_000_000 === 0) - Number(b[0] % 1_000_000 === 0) || a[1] - a[0] - (b[1] - b[0]));
};
const blocksOf = (id: number) => getWorkBlocks(library, id, 0, 1000);
const count = (table: string) => (library.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;

const NOTES = `# Notas de Romanos

Abertura.

## Romanos 8

O capítulo.

## Romanos 8:28-30

O trecho.

## Romanos 8:28

O versículo; veja Jo 3:16.

## Romanos 9

Outro.`;

it("mostra do mais específico ao mais amplo, sem vazar para os vizinhos", () => {
  expect(add(NOTES)).toMatchObject({ title: "Notas de Romanos", passages: 5, unlinked: 0, replaced: false });
  expect(shown(45008028)).toEqual([
    [45008028, 45008028, ["Romanos 8:28", "O versículo; veja Jo 3:16."]],
    [45008028, 45008030, ["Romanos 8:28-30", "O trecho."]],
    [45008000, 45008999, ["Romanos 8", "O capítulo."]],
    [45000000, 45000999, ["Notas de Romanos", "Abertura."]],
  ]);
  expect(shown(45008031).map(([start]) => start)).toEqual([45008000, 45000000]);
  expect(shown(45009001).map(([start]) => start)).toEqual([45009000, 45000000]);
  expect(shown(46008028)).toEqual([]);
  expect(blocksOf(1).find(({ text }) => text.startsWith("O versículo;"))!.mentions).toEqual([{ start: 18, end: 25, refStart: 43003016 }]);
});

it("reimportar troca o texto antigo, com ou sem mudança no nome do arquivo", () => {
  add(NOTES);
  expect(add(NOTES.replace("O trecho.", "Trecho novo.")).replaced).toBe(true);
  expect(shown(45008029)[0]![2]).toContain("Trecho novo.");
  add("## Romanos 8:1\n\nA", "a.md");
  expect(add("## Romanos 8:1\n\nA", "b.md").replaced).toBe(true);
  expect(listCommentaries(library)).toHaveLength(2);
});

it("remover não deixa restos nem apaga outro tipo de obra", () => {
  add(NOTES);
  removeCommentary(library, listCommentaries(library)[0]!.id);
  expect([count("resources"), count("blocks"), count("links")]).toEqual([0, 0, 0]);
  expect(library.prepare("SELECT count(*) AS n FROM blocks_fts WHERE blocks_fts MATCH 'capitulo'").get()).toEqual({ n: 0 });
  library.prepare("INSERT INTO resources (kind, title, language, hash, created_at) VALUES ('bible', 'B', 'pt', 'b', 0)").run();
  removeCommentary(library, 1);
  expect(count("resources")).toBe(1);
});

it("avisa o progresso, sempre para a frente, até o fim", () => {
  const seen: number[] = [];
  const text = Array.from({ length: 400 }, (_, i) => `## Romanos 8:${(i % 39) + 1}\n\n${"Texto longo. ".repeat(40)}`).join("\n\n");
  importCommentary(library, new TextEncoder().encode(text), "a.md", (fraction) => seen.push(fraction));
  expect(seen.length).toBeGreaterThan(5);
  expect(seen).toEqual([...seen].sort((a, b) => a - b));
  expect(seen.at(-1)).toBe(1);
});

it("comentários desligados não aparecem", () => {
  add(NOTES);
  const [work] = listCommentaries(library);
  expect(listWorkPlaces(library, 45008028)).toHaveLength(1);
  expect(listWorkPlaces(library, 45008028, [work!.id])).toEqual([]);
});

const cited = (bcv: number, hidden: number[] = []) =>
  listWorkPlaces(library, bcv, hidden).flatMap(({ resourceId, places }) => {
    const blocks = blocksOf(resourceId);
    return places.filter(({ cited }) => cited).map(({ at, refStart }) => [refStart, blocks[at]!.text]);
  });

it("aceita um livro que só cita, e mostra as citações das mais exatas às de capítulo", () => {
  const book = `# A graça

Sobre Romanos 8 inteiro.

## A segurança

Paulo diz isso em Rm 8:28 e repete em Rm 8:28-30.

Um parágrafo sem versículo.

- Também Rm 8:26-30; Jo 3:16.

Fora: Rm 8:29 e 1 Co 8:2.`;
  expect(add(book)).toMatchObject({ passages: 0, citations: 7, unlinked: 3 });
  expect(listWorkPlaces(library, 45008028)).toMatchObject([{ speaks: "cites", excerpt: "Paulo diz isso em Rm 8:28 e repete em Rm 8:28-30." }]);
  expect(cited(45008028)).toEqual([
    [45008028, "Paulo diz isso em Rm 8:28 e repete em Rm 8:28-30."],
    [45008026, "Também Rm 8:26-30; Jo 3:16."],
    [45008000, "Sobre Romanos 8 inteiro."],
  ]);
  expect(cited(45009001)).toEqual([]);
  expect(cited(45008028, [listCommentaries(library)[0]!.id])).toEqual([]);
});

it("não repete como citação o que já aparece como comentário do versículo", () => {
  add("# Romanos\n\nAbertura; o centro é Rm 8:28.\n\n## 8:28\n\nComo diz Rm 8:28.\n\n## 5:3\n\nVeja Rm 8:28.\n\n## Romanos 8\n\nTodo o capítulo 8 fala disso.");
  expect(cited(45008028)).toEqual([[45008028, "Abertura; o centro é Rm 8:28."], [45008028, "Veja Rm 8:28."]]);
});

it("recusa o que não dá para ligar, sem mudar a biblioteca", () => {
  expect(() => add("  \n")).toThrow("vazio");
  expect(() => add("Só um texto.")).toThrow("nenhum versículo");
  expect(() => add("a\0b")).toThrow("não é de texto");
  expect(count("resources")).toBe(0);
});

it("mantém os números de uma lista que pula versículos", () => {
  add("# Romanos 8\n\n28. Todas as coisas.\n30. Aos que predestinou.\n35. Quem nos separará?");
  expect(shown(45008028)[0]![2]).toEqual(["Romanos 8", "28. Todas as coisas.", "30. Aos que predestinou.", "35. Quem nos separará?"]);
});

it("cada livro de um comentário tem a sua introdução", () => {
  add("# Gálatas\n\nSobre Gálatas.\n\n# 1. A graça (Gálatas 1:1-5)\n\nTexto.\n\n# EFÉSIOS\n\n# Introdução\n\n### Autor\n\nPaulo.\n\n# 1. O plano (Efésios 1:1-14)\n\nTexto.\n\n# Apêndice\n\nSolto.");
  expect(shown(48001001).at(-1)![2]).toEqual(["Gálatas", "Sobre Gálatas."]);
  expect(shown(49001001).at(-1)![2]).toEqual(["EFÉSIOS", "Introdução", "Autor", "Paulo."]);
});

it("diz de que capítulos um material fala", () => {
  add("# Romanos\n\nAbertura.\n\n## Romanos 7:25-8:4\n\nPassagem.\n\n## Romanos 9\n\nOutro.\n\n## João 3:16\n\nAmor.");
  expect(listCommentaryChapters(library, listCommentaries(library)[0]!.id)).toEqual([{ book: 43, chapters: [3] }, { book: 45, chapters: [0, 7, 8, 9] }]);
});

it("mantém o título e o autor que a pessoa corrigiu ao importar de novo", () => {
  const named = () => listCommentaries(library).map(({ title, author }) => [title, author]);
  add(NOTES);
  // Sem correção, vale o que está no arquivo.
  expect(add(NOTES)).toMatchObject({ title: "Notas de Romanos", author: "" });
  renameCommentary(library, listCommentaries(library)[0]!.id, "Romanos em notas", "Fulano");
  expect(add(NOTES.replace("Outro.", "Outro, revisto."))).toMatchObject({ title: "Romanos em notas", author: "Fulano", replaced: true });
  expect(add(NOTES.replace("Outro.", "Outro, revisto."), "outro nome.md")).toMatchObject({ title: "Romanos em notas", replaced: true });
  expect(named()).toEqual([["Romanos em notas", "Fulano"]]);
});

it("não confunde o número de um nome repetido com uma correção", () => {
  add("# Estudo #2\n\n## Romanos 8:28\n\nPrimeiro texto.");
  const other = "# Estudo #2\n\n## Romanos 9:1\n\nOutra obra, bem diferente.";
  expect(add(other)).toMatchObject({ title: "Estudo #2 (2)", sameName: true });
  expect(add(other)).toMatchObject({ title: "Estudo #2 (2)", replaced: true });
});
