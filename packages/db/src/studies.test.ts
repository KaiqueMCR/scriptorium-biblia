import { expect, it } from "vitest";
import { countBackup, listStudies, mergeStudies, openUser, parseBackup, readBackup, restoreBackup, type SavedStudy, saveStudies } from "./index.ts";

const study = (name: string, more: Partial<SavedStudy> = {}): SavedStudy => ({
  name, savedAt: 1, book: 45, chapter: 8, verse: 45008028, top: 45008026, columns: ["nvi"], study: true, view: "comments", pin: null, ...more,
});

it("lista do mais recente ao mais antigo e ignora o que está estragado", () => {
  const user = openUser(":memory:");
  expect(listStudies(user)).toEqual([]);
  saveStudies(user, [study("a"), { name: "b" }, study(" "), study("c", { savedAt: 2, pin: { bcv: 45008028, group: "relacionadas", work: null } }), study("d", { book: 99 })]);
  expect(listStudies(user).map(({ name }) => name)).toEqual(["c", "a"]);
});

it("vai na cópia de segurança, e restaurar duas vezes não repete", () => {
  const from = openUser(":memory:");
  saveStudies(from, [study("Romanos 8:28"), study("Graça", { chapter: 5, verse: null })]);
  const copy = parseBackup(JSON.stringify(readBackup(from, 5)));
  expect(copy.format).toBe(3);
  expect(countBackup(copy).studies).toBe(2);
  const to = openUser(":memory:");
  saveStudies(to, [study("romanos 8:28", { view: "original" })]);
  restoreBackup(to, copy);
  restoreBackup(to, copy);
  expect(listStudies(to).map(({ name }) => name).toSorted()).toEqual(["Graça", "Romanos 8:28 (cópia)", "romanos 8:28"]);
  expect(() => parseBackup(JSON.stringify({ ...copy, studies: [{ name: "x" }] }))).toThrow("danificada");
});

it("não perde um terceiro ponto com o mesmo nome", () => {
  const all = mergeStudies([study("a"), study("a (cópia)", { chapter: 2 })], [study("a", { chapter: 3 })]);
  expect(all.map(({ name }) => name)).toEqual(["a", "a (cópia)", "a (cópia 2)"]);
});
