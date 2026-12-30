import { expect, it } from "vitest";
import { type Highlight, listAnnotations, listHighlights, openUser, removeHighlight, saveHighlight, saveNote } from "./index.ts";

it("guarda, muda e remove grifos sem tocar nas notas do versículo", () => {
  const user = openUser(":memory:");
  const item = (id: string, change: Partial<Highlight> = {}): Highlight => ({
    id, work: "biblia", refStart: 45008028, refEnd: 45008028, quote: "todas as coisas", before: "que ", after: " juntamente", color: "yellow", note: "", ...change,
  });
  saveNote(user, 45008028, "do versículo");
  saveHighlight(user, item("a"));
  saveHighlight(user, item("b", { refEnd: 45008029, quote: "um\ndois" }));
  saveHighlight(user, item("a", { color: "blue", note: "do trecho" }));
  expect(listHighlights(user)).toEqual([item("a", { color: "blue", note: "do trecho" }), item("b", { refEnd: 45008029, quote: "um\ndois" })]);
  saveHighlight(user, item("c"), ["b"]);
  removeHighlight(user, "a");
  expect(listHighlights(user).map(({ id }) => id)).toEqual(["c"]);
  expect(listAnnotations(user)).toEqual([{ bcv: 45008028, marked: false, note: "do versículo" }]);
});
