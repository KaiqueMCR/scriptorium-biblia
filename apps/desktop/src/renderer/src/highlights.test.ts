import type { Highlight } from "@scriptorium/db";
import { expect, it } from "vitest";
import { meet, paint, type Passage, toPassage } from "./highlights.ts";

const verses = [{ bcv: 1, text: "de fé em fé, pela fé" }, { bcv: 2, text: "como está escrito" }, { bcv: 3, text: "o justo viverá" }];
const mark = (id: string, passage: Passage, note = ""): Highlight => ({ ...passage, id, work: "b", color: "yellow", note });
const shown = (index: number, highlights: Highlight[]) => paint(verses[index]!, highlights).map(({ text, highlight }) => (highlight ? `[${highlight.id}:${text}]` : text)).join("");

it("grifa a ocorrência selecionada, sem os espaços das pontas", () => {
  const passage = toPassage(verses, [{ bcv: 1, start: 8, end: 11 }])!;
  expect(passage).toMatchObject({ refStart: 1, refEnd: 1, quote: "fé" });
  expect(shown(0, [mark("a", passage)])).toBe("de fé em [a:fé], pela fé");
  expect(toPassage(verses, [{ bcv: 1, start: 2, end: 3 }])).toBeNull();
  // Um arraste impreciso leva as palavras inteiras.
  expect(toPassage(verses, [{ bcv: 2, start: 7, end: 14 }])!.quote).toBe("está escrito");
});

it("grifa um trecho de vários versículos", () => {
  const passage = toPassage(verses, [{ bcv: 1, start: 13, end: 20 }, { bcv: 2, start: 0, end: 17 }, { bcv: 3, start: 0, end: 7 }])!;
  expect(passage.quote).toBe("pela fé\ncomo está escrito\no justo");
  expect([0, 1, 2].map((i) => shown(i, [mark("a", passage)]))).toEqual(["de fé em fé, [a:pela fé]", "[a:como está escrito]", "[a:o justo] viverá"]);
  // Uma seleção que só encosta no versículo seguinte não o inclui.
  expect(toPassage(verses, [{ bcv: 1, start: 13, end: 20 }, { bcv: 2, start: 0, end: 0 }])).toMatchObject({ refEnd: 1 });
});

it("cruza grifos e troca a cor do mesmo trecho", () => {
  const whole = toPassage(verses, [{ bcv: 2, start: 0, end: 17 }])!;
  const part = toPassage(verses, [{ bcv: 2, start: 5, end: 9 }])!;
  expect(shown(1, [mark("p", part), mark("w", whole)])).toBe("[w:como ][p:está][w: escrito]");
  expect(meet(verses, [mark("p", part), mark("w", whole)], whole)).toMatchObject({ same: { id: "w" }, covered: ["p"] });
  expect(meet(verses, [mark("p", part, "nota")], whole)).toEqual({ same: undefined, covered: [] });
  expect(meet(verses, [mark("w", whole)], part)).toEqual({ same: undefined, covered: [] });
});

it("não pinta nada se a obra mudou e as palavras sumiram", () => {
  expect(shown(0, [mark("a", { refStart: 1, refEnd: 1, quote: "graça", before: "", after: "" })])).toBe("de fé em fé, pela fé");
});
