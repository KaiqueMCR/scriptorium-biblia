import { expect, it } from "vitest";
import { clampPanel } from "./panel.ts";

it("o painel nunca fica pequeno demais nem espreme o texto", () => {
  expect(clampPanel("side", 1356, 100)).toBe(320);
  expect(clampPanel("side", 1356, 500.4)).toBe(500);
  expect(clampPanel("side", 1356, 5000)).toBe(916);
  expect(clampPanel("below", 350, 900)).toBe(200);
});
