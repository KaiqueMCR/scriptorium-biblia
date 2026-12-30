import { describe, expect, it } from "vitest";
import { nextTextSize, nextZoom, parseSession, parseTextSize, parseTheme, parseZoom } from "./session.ts";

describe("parseSession", () => {
  it("mantém uma sessão válida", () => {
    const session = { book: 45, chapter: 8, verse: 45008028, top: 45008026, columns: ["a", "b"], study: false, view: "comments", material: "a", panel: { side: 420, below: null, word: 260 } };
    expect(parseSession(session)).toEqual(session);
  });
  it("descarta o que não reconhece", () => {
    expect(parseSession(undefined)).toBeNull();
    expect(parseSession({ book: "45", chapter: 8 })).toBeNull();
    expect(parseSession({ book: 45, chapter: 8, verse: "x", columns: [1, "a"] })).toEqual({
      book: 45, chapter: 8, verse: null, top: null, columns: ["a"], study: true, view: "comments", material: null, panel: { side: null, below: null, word: null },
    });
  });
});

it("limita o zoom aos passos e volta ao normal", () => {
  expect(nextZoom(1, 1)).toBe(1.1);
  expect(nextZoom(3, 1)).toBe(3);
  expect(nextZoom(0.8, -1)).toBe(0.8);
  expect(nextZoom(2.5, 0)).toBe(1);
  expect(parseZoom(7)).toBe(1);
  expect(nextTextSize(2, 1)).toBe(2);
  expect(nextTextSize(1, -1)).toBe(0.85);
  expect(parseTextSize("grande")).toBe(1);
  expect(parseTheme("roxo")).toBe("system");
});
