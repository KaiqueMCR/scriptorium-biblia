import { expect, it } from "vitest";
import { type Highlight, listAnnotations, listHighlights, openUser, parseBackup, readBackup, restoreBackup, saveHighlight, saveNote, setMarked } from "./index.ts";

const item = (id: string, change: Partial<Highlight> = {}): Highlight => ({
  id, work: "biblia", refStart: 45008028, refEnd: 45008028, quote: "todas as coisas", before: "que ", after: " juntamente", color: "yellow", note: "", ...change,
});
const all = (user: ReturnType<typeof openUser>) => [listAnnotations(user), listHighlights(user)];
const copyOf = (user: ReturnType<typeof openUser>) => parseBackup(JSON.stringify(readBackup(user, 1)));

function filled() {
  const user = openUser(":memory:");
  saveNote(user, 45008028, "Nota com “aspas”,\nduas linhas e Παῦλος 📖");
  setMarked(user, 45008028, true);
  setMarked(user, 1001001, true);
  saveHighlight(user, item("a", { note: "do trecho" }));
  saveHighlight(user, item("b", { refEnd: 45008029, quote: "um\ndois", color: "blue" }));
  return user;
}

it("devolve tudo a um computador vazio", () => {
  const user = filled();
  const other = openUser(":memory:");
  restoreBackup(other, copyOf(user));
  expect(all(other)).toEqual(all(user));
  expect(readBackup(other, 1)).toEqual(readBackup(user, 1));
});

it("junta sem apagar nem repetir", () => {
  const copy = copyOf(filled());
  const user = openUser(":memory:");
  saveNote(user, 45008028, "Outra nota.");
  saveNote(user, 43003016, "Só aqui.");
  // O mesmo trecho, grifado de novo aqui: a cor daqui fica.
  saveHighlight(user, item("c", { color: "green", note: "daqui" }));
  restoreBackup(user, copy);
  const once = all(user);
  expect(once).toEqual([
    [
      { bcv: 1001001, marked: true, note: "" },
      { bcv: 43003016, marked: false, note: "Só aqui." },
      { bcv: 45008028, marked: true, note: "Outra nota.\n\nNota com “aspas”,\nduas linhas e Παῦλος 📖" },
    ],
    expect.arrayContaining([item("c", { color: "green", note: "daqui\n\ndo trecho" }), item("b", { refEnd: 45008029, quote: "um\ndois", color: "blue" })]),
  ]);
  expect(once[1]).toHaveLength(2);
  restoreBackup(user, copy);
  expect(all(user)).toEqual(once);
});

it("não toma uma palavra dentro de outra por nota repetida", () => {
  const copy = openUser(":memory:"), user = openUser(":memory:");
  saveNote(copy, 45008028, "graça");
  saveNote(user, 45008028, "desgraçado");
  restoreBackup(user, copyOf(copy));
  expect(listAnnotations(user)[0]!.note).toBe("desgraçado\n\ngraça");
});

it("recusa o que não é uma cópia inteira", () => {
  const good = readBackup(filled(), 1);
  const text = JSON.stringify(good);
  expect(() => parseBackup(text.slice(0, -40))).toThrow("incompleto");
  expect(() => parseBackup("[]")).toThrow("não é uma cópia");
  expect(() => parseBackup(JSON.stringify({ ...good, format: 7 }))).toThrow("versão mais nova");
  for (const change of [{ ref_start: 99001001 }, { kind: "outro" }, { body: null }, { created_at: "ontem" }]) {
    expect(() => parseBackup(JSON.stringify({ ...good, annotations: [{ ...good.annotations[0], ...change }] }))).toThrow("danificada");
  }
});
