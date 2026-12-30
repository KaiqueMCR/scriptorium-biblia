import { expect, it } from "vitest";
import { buttonsPosition } from "./layout.ts";

it("centraliza os botões da janela no header, em qualquer zoom", () => {
  expect(buttonsPosition(1)).toEqual({ x: 16, y: 21 });
  expect(buttonsPosition(2)).toEqual({ x: 16, y: 49 });
});
