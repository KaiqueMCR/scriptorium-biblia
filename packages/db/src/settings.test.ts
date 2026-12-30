import { expect, it } from "vitest";
import { getSetting, insertVerses, listChapters, openLibrary, openUser, replaceResource, setSetting } from "./index.ts";

it("guarda e substitui preferências", () => {
  const user = openUser(":memory:");
  expect(getSetting(user, "theme")).toBeUndefined();
  setSetting(user, "theme", "dark");
  setSetting(user, "theme", { a: 1 });
  expect(getSetting(user, "theme")).toEqual({ a: 1 });
  user.close();
});

it("lista só capítulos que têm texto em alguma Bíblia, sem introduções", () => {
  const library = openLibrary(":memory:");
  const add = (key: string, kind: "bible" | "original", bcvs: number[]) =>
    replaceResource(
      library,
      { key, kind, title: key, language: "pt", license: "", attribution: "", sourceUrl: "", hash: key },
      (id) => insertVerses(library, id, bcvs.map((bcv) => ({ bcv, text: "x" }))),
    );
  add("a", "bible", [45002001, 45001001, 45000000]);
  add("b", "bible", [45001001, 1001001]);
  add("c", "original", [40001001]);
  expect(listChapters(library)).toEqual([
    { book: 1, chapter: 1 },
    { book: 45, chapter: 1 },
    { book: 45, chapter: 2 },
  ]);
  library.close();
});
