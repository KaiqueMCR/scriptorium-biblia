import { expect, it } from "vitest";
import { chooseColumn } from "./columns.ts";

it("troca a obra de uma coluna", () => {
  expect(chooseColumn(["a", "b"], 1, "c")).toEqual(["a", "c"]);
  expect(chooseColumn(["a"], 0, "b")).toEqual(["b"]);
});

it("inverte as colunas em vez de repetir a obra", () => {
  expect(chooseColumn(["a", "b"], 0, "b")).toEqual(["b", "a"]);
  expect(chooseColumn(["a", "b", "c"], 2, "a")).toEqual(["c", "b", "a"]);
  expect(chooseColumn(["a", "b"], 0, "a")).toEqual(["a", "b"]);
});
