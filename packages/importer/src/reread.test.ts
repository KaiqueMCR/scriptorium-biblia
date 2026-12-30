import { correctVerses, type Db, getWorkBlocks, type Highlight, listCommentaries, listOriginals, listOutdated, listResources, listSources, notesKey, openLibrary, openUser, removeCommentary, removeWorks, renameCommentary, verseCorrectorOf } from "@scriptorium/db";
import { afterEach, beforeEach, expect, it } from "vitest";
import { addBible, addDictionary, checkBible, checkDictionary, hashFile, importCommentary, openFile, READER, rereadWork, type SourceFile } from "./index.ts";

let library: Db;
beforeEach(() => {
  library = openLibrary(":memory:");
});
afterEach(() => library.close());

const file = (name: string, text: string): SourceFile => ({ name, bytes: new TextEncoder().encode(text) });
/** Finge que uma versão anterior do leitor gravou a biblioteca. */
const age = (change = "") => library.exec(`UPDATE resources SET reader = 0; ${change}`);

const NOTES = file("notas.md", "# Notas\n\n## Romanos 8:28\n\nTexto; veja Jo 3:16.");
const addNotes = () => importCommentary(library, NOTES.bytes, NOTES.name).key;
const texts = () => listCommentaries(library).flatMap(({ id }) => getWorkBlocks(library, id, 0, 100).map(({ text }) => text));

const VERSES = "Romanos 8\n1 Portanto, agora nenhuma condenação há.\n2 Porque a lei do Espírito me livrou.\n3 Porquanto o que era impossível à lei.";
const BIBLE = file("biblia.txt", VERSES);
const addOwn = () => {
  addBible(library, [BIBLE], { title: "Minha", language: "pt", hash: checkBible([BIBLE]).hash });
  return listResources(library).find(({ kind }) => kind === "bible")!;
};
const verse = (bcv: number) => library.prepare("SELECT text FROM verses WHERE bcv = ?").pluck().get(bcv);
const mark = (quote: string): Highlight => ({ id: "a", work: "", refStart: 45008002, refEnd: 45008002, quote, before: "", after: "", color: "", note: "" });

it("lembra o arquivo de cada obra e só acha antigas as que podem ser relidas", () => {
  const key = addNotes();
  expect(listSources(library, key)).toEqual([{ name: "notas.md", hash: hashFile(NOTES.bytes) }]);
  expect(listOutdated(library, READER)).toEqual([]);
  expect(listOutdated(library, READER + 1)).toEqual([key]);
  removeCommentary(library, listCommentaries(library)[0]!.id);
  expect(listOriginals(library).size).toBe(0);
  addNotes();
  age("DELETE FROM sources");
  expect(listOutdated(library, READER)).toEqual([]);
});

it("relê um material e mantém o título e o autor da pessoa", () => {
  const key = addNotes();
  const { id } = listCommentaries(library)[0]!;
  renameCommentary(library, id, "Meu título", "Eu");
  age("UPDATE blocks SET text = 'velho' WHERE kind = 'paragraph'");
  expect(rereadWork(library, key, [NOTES])).toBe("updated");
  expect(texts()).toContain("Texto; veja Jo 3:16.");
  // É pelo id novo que o leitor aberto percebe a troca.
  expect(listCommentaries(library)[0]!.id).not.toBe(id);
  expect(listCommentaries(library)).toMatchObject([{ key, title: "Meu título", author: "Eu" }]);
  expect(listSources(library, key)).toHaveLength(1);
  expect(listOutdated(library, READER)).toEqual([]);
});

it("não mexe em nada quando a leitura dá no mesmo", () => {
  const key = addNotes();
  const [before] = listCommentaries(library);
  age();
  expect(rereadWork(library, key, [NOTES])).toBe("same");
  expect(listCommentaries(library)).toEqual([before]);
  expect(listOutdated(library, READER)).toEqual([]);
});

it("não traz de volta o que a pessoa removeu ou trocou", () => {
  const key = addNotes();
  removeCommentary(library, listCommentaries(library)[0]!.id);
  expect(rereadWork(library, key, [NOTES])).toBe("gone");
  expect(listCommentaries(library)).toEqual([]);
});

it("relê uma Bíblia no mesmo lugar da lista", () => {
  const { id, key } = addOwn();
  age("UPDATE verses SET text = 'Porque a lei do Espírito 7 me livrou.' WHERE bcv = 45008002");
  expect(rereadWork(library, key!, [BIBLE], [mark("lei do Espírito")])).toBe("updated");
  expect(verse(45008002)).toBe("Porque a lei do Espírito me livrou.");
  expect(listResources(library)).toMatchObject([{ id, key, title: "Minha" }]);
  age();
  expect(rereadWork(library, key!, [BIBLE])).toBe("same");
});

it("traz as notas de uma Bíblia que já estava aqui, e as leva embora com ela", async () => {
  const source = await openFile(file("b.html", `<h1>Romanos</h1><h2>8</h2>
    <p><sup>1</sup>Nenhuma condenação há.<sup><a id="c1" href="#n1">a</a></sup> <sup>2</sup>A lei me livrou. <sup>3</sup>Deus o fez.<sup><a id="c2" href="#n2">b</a></sup></p>
    <p id="n1"><a href="#c1">a</a> 8.1 Ou nenhum juízo.</p><p id="n2"><a href="#c2">b</a> Ver Jo 3:16.</p>`));
  expect(addBible(library, [source], { title: "Minha", language: "pt", hash: checkBible([source]).hash }).notes).toBe(2);
  const { key } = listResources(library).find(({ kind }) => kind === "bible")!;
  const [notes] = listCommentaries(library);
  expect(notes).toMatchObject({ key: notesKey(key!), title: "Notas: Minha" });
  const read = () => getWorkBlocks(library, listCommentaries(library)[0]!.id, 0, 9).map(({ kind, text, refStart, mentions }) => [kind, text, refStart, mentions.length]);
  const whole = [["heading", "Romanos 8", 45008000, 0], ["paragraph", "Ou nenhum juízo.", 45008001, 0], ["paragraph", "Ver Jo 3:16.", 45008003, 1]];
  expect(read()).toEqual(whole);

  // Como na versão que jogava as notas fora.
  age("DELETE FROM resources WHERE kind = 'commentary'");
  expect(rereadWork(library, key!, [source])).toBe("updated");
  expect(read()).toEqual(whole);
  expect(rereadWork(library, key!, [source])).toBe("same");
  expect(listOutdated(library, READER)).toEqual([]);

  // Um nome novo na Bíblia muda o das notas, a menos que a pessoa já o tenha trocado.
  const rename = (title: string) => addBible(library, [source], { title, language: "pt", hash: checkBible([source]).hash });
  rename("Outra");
  expect(listCommentaries(library)[0]!.title).toBe("Notas: Outra");
  renameCommentary(library, listCommentaries(library)[0]!.id, "Rodapé", "");
  rename("Mais uma");
  expect(listCommentaries(library)[0]!.title).toBe("Rodapé");
  expect(listResources(library).filter(({ kind }) => kind === "bible")).toMatchObject([{ key }]);

  removeWorks(library, [key!]);
  expect(listResources(library)).toEqual([]);
});

it("recusa a leitura que perderia um versículo ou um grifo", () => {
  const { id, key } = addOwn();
  age("UPDATE verses SET text = 'Porque a lei do Espírito 7 me livrou.' WHERE bcv = 45008002");
  expect(rereadWork(library, key!, [BIBLE], [mark("Espírito 7 me")])).toBe("kept");
  expect(verse(45008002)).toContain("7");
  expect(listOutdated(library, READER)).toEqual([]);
  age(`INSERT INTO verses (resource_id, bcv, text, text_fold) VALUES (${id}, 45008004, 'Mais um.', 'mais um.')`);
  expect(rereadWork(library, key!, [BIBLE])).toBe("kept");
  expect(verse(45008004)).toBe("Mais um.");
});

it("relê o dicionário sem perder verbetes", () => {
  const entries = [{ strongId: "G1", translit: "a", senses: "1) alfa" }, { strongId: "G2", translit: "b", senses: "1) beta" }] as never[];
  const own: SourceFile = { ...file("strong.pdf", "pdf"), document: { title: "", author: "", language: "", blocks: [], strong: entries } };
  addDictionary(library, own, entries, { title: "Strong", hash: checkDictionary(library, own, entries).hash });
  const { key } = listResources(library)[0]!;
  age("UPDATE lexicon SET full_def = 'velho' WHERE strong_id = 'G1'");
  expect(rereadWork(library, key!, [own])).toBe("updated");
  expect(rereadWork(library, key!, [own])).toBe("same");
  expect(rereadWork(library, key!, [{ ...own, document: { ...own.document!, strong: entries.slice(1) } }])).toBe("kept");
});

it("refaz as correções da Bíblia ao reler e ao importar de novo", () => {
  const user = openUser(":memory:");
  const { id, key } = addOwn();
  correctVerses(library, user, id, [45008002], [{ bcv: 45008002, text: "Porque a lei do Espírito" }, { bcv: 45008004, text: "me livrou." }]);
  age();
  expect(rereadWork(library, key!, [BIBLE], [], undefined, verseCorrectorOf(user))).toBe("same");
  expect(verse(45008004)).toBe("me livrou.");
  addBible(library, [BIBLE], { title: "Minha", language: "pt", hash: checkBible([BIBLE]).hash }, verseCorrectorOf(user));
  expect(verse(45008002)).toBe("Porque a lei do Espírito");
  expect(verse(45008004)).toBe("me livrou.");
  user.close();
});
