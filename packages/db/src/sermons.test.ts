import { expect, it } from "vitest";
import { countBackup, getSermon, listSermons, openUser, parseBackup, readBackup, removeSermon, restoreBackup, saveNote, saveSermon, type Sermon } from "./index.ts";

const sermon = (id: string, change: Partial<Sermon> = {}): Sermon => ({
  id, title: "Quando não sabemos orar", refStart: 45008026, refEnd: 45008030, body: '{"type":"doc"}', updatedAt: 1, ...change,
});
const copyOf = (user: ReturnType<typeof openUser>) => parseBackup(JSON.stringify(readBackup(user, 1)));

it("cria, muda, lista e remove", () => {
  const user = openUser(":memory:");
  saveSermon(user, sermon("a"));
  saveSermon(user, sermon("b", { refStart: null, refEnd: null, updatedAt: 2 }));
  expect(listSermons(user).map(({ id }) => id)).toEqual(["b", "a"]);
  saveSermon(user, sermon("a", { title: "Outro", updatedAt: 3 }));
  expect(listSermons(user).map(({ id }) => id)).toEqual(["a", "b"]);
  expect(getSermon(user, "a")).toEqual(sermon("a", { title: "Outro", updatedAt: 3 }));
  removeSermon(user, "a");
  expect(getSermon(user, "a")).toBeNull();
  expect(() => saveSermon(user, sermon("c", { body: "{" }))).toThrow();
});

it("vai na cópia e volta sem apagar nem repetir", () => {
  const from = openUser(":memory:"), user = openUser(":memory:");
  saveSermon(from, sermon("a"));
  saveSermon(from, sermon("b", { title: "Igual" }));
  const copy = copyOf(from);
  expect([copy.format, countBackup(copy).sermons]).toEqual([2, 2]);
  // Mudado aqui depois da cópia: ficam as duas versões.
  saveSermon(user, sermon("a", { body: '{"type":"doc","novo":1}' }));
  restoreBackup(user, copy);
  restoreBackup(user, copy);
  expect(listSermons(user)).toHaveLength(3);
  expect(getSermon(user, "a")!.body).toContain("novo");
  expect(getSermon(user, "b")).toEqual(sermon("b", { title: "Igual" }));
});

it("uma cópia sem sermões continua legível pela versão anterior", () => {
  const user = openUser(":memory:");
  saveNote(user, 45008028, "nota");
  expect(readBackup(user, 1)).toMatchObject({ format: 1 });
  expect(readBackup(user, 1)).not.toHaveProperty("sermons");
});

it("recusa um sermão estragado na cópia", () => {
  const user = openUser(":memory:");
  saveSermon(user, sermon("a"));
  const good = readBackup(user, 1);
  for (const change of [{ body: "{" }, { ref_end: null }, { ref_start: 45009001 }, { title: 1 }]) {
    expect(() => parseBackup(JSON.stringify({ ...good, sermons: [{ ...good.sermons![0], ...change }] }))).toThrow("danificada");
  }
});
