import { expect, it } from "vitest";
import { excerpt, findMatches, parseQuery, toMatchExpression } from "./index.ts";

const match = (input: string) => { const query = parseQuery(input); return query && toMatchExpression(query); };
const hits = (text: string, input: string) => findMatches(text, parseQuery(input)!)?.map(({ start, end }) => text.slice(start, end));

it("monta a expressão sem deixar passar operadores", () => {
  expect(match("Graça e fé")).toBe('"graca" "e" "fe"*');
  // O espaço de quem ainda vai escrever outra palavra não muda o resultado.
  expect(match("graça ")).toBe('"graca"*');
  expect(toMatchExpression(parseQuery("fé graça", true)!)).toBe('"fe" "graca"');
  expect(match('"amor de Deus" fé')).toBe('"amor de deus" "fe"*');
  expect(match("“amor de")).toBe('"amor de"');
  expect(match('NOT a* OR col:x -"')).toBe('"not" "a" "or" "col" "x"');
  expect([match(""), match("a"), match("?!"), match('""')]).toEqual([null, null, null, null]);
  expect(match("πνεῦμα")).toBe('"πνευμα"*');
});

it("acha no texto com acentos, em ordem e sem sobrepor", () => {
  expect(hits("A Graça, graças e gracejo", "graca")).toEqual(["Graça", "graças"]);
  expect(hits("o amor de Deus; Deus de amor", '"amor de deus" deus')).toEqual(["amor de Deus", "Deus"]);
  expect(hits("só graça", "graça paz")).toBeUndefined();
});

it("recorta textos longos em volta do resultado", () => {
  const text = `${"palavra ".repeat(100)}Espírito ${"outra ".repeat(100)}`;
  const cut = excerpt(text, findMatches(text, parseQuery("espirito")!)!);
  expect(cut.text.length).toBeLessThan(245);
  expect(cut.text.startsWith("…palavra")).toBe(true);
  expect(cut.ranges.map(({ start, end }) => cut.text.slice(start, end))).toEqual(["Espírito"]);
  expect(excerpt("curto", []).text).toBe("curto");
  expect(excerpt("x".repeat(500), []).text).toHaveLength(241);
});
