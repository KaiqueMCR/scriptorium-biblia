import { expect, it } from "vitest";
import { booksOf, formsOf, placeAmong, withForm } from "./uses.ts";

const uses = [
  { bcv: 43003016, text: "Amou" }, { bcv: 43013001, text: "amou" }, { bcv: 43013001, text: "amou" },
  { bcv: 45008028, text: "amam" }, { bcv: 45008037, text: "amou" },
];

it("junta as formas e conta por livro", () => {
  expect(formsOf(uses)).toEqual([{ text: "amou", total: 4 }, { text: "amam", total: 1 }]);
  expect(withForm(uses, "amou")).toHaveLength(4);
  expect(withForm(uses, null)).toHaveLength(5);
  expect(booksOf(uses)).toEqual([{ book: 43, total: 3 }, { book: 45, total: 2 }]);
});

it("anda de versículo em versículo, mesmo partindo de um que não tem a palavra", () => {
  expect(placeAmong(uses, 43013001)).toEqual({ position: 2, total: 4, previous: 43003016, next: 45008028 });
  expect(placeAmong(uses, 45008030)).toEqual({ position: 0, total: 4, previous: 45008028, next: 45008037 });
  expect(placeAmong(uses, 45008037)).toMatchObject({ position: 4, next: undefined });
});
