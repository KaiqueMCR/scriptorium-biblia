import { expect, it } from "vitest";
import { locateQuote } from "./quote.ts";

it("acha o trecho certo entre repetidos e mesmo se o texto em volta mudar", () => {
  const text = "de fé em fé, pela fé";
  expect(locateQuote(text, { quote: "fé", before: "de ", after: " em fé" })).toEqual({ start: 3, end: 5 });
  expect(locateQuote(text, { quote: "fé", before: "de fé em ", after: ", pela" })).toEqual({ start: 9, end: 11 });
  expect(locateQuote("Ora, de fé em fé; pela fé", { quote: "fé", before: "de fé em fé, pela ", after: "" })).toEqual({ start: 23, end: 25 });
  expect(locateQuote(text, { quote: "graça", before: "", after: "" })).toBeNull();
  expect(locateQuote(text, { quote: "", before: "", after: "" })).toBeNull();
});
