import { type Command, Selection } from "prosemirror-state";
import { expect, it } from "vitest";
import { blank, type Citation, cite, citeWord, elapsed, isBlank, type OriginalWord, outline, parseBody, schema, sourceOf, start, toggleHeading, toggleList } from "./draft.ts";
import { slashAt } from "./slash.ts";

const verse: Citation = { kind: "bible", text: "E sabemos", work: "um", title: "Bíblia Livre", author: "", refStart: 45008028, refEnd: 45008028 };
const kinds = (state: ReturnType<typeof start>) => state.doc.content.content.map(({ type, textContent }) => `${type.name}:${textContent}`);
const run = (state: ReturnType<typeof start>, command: Command) => {
  let next = state;
  command(state, (tr) => (next = state.apply(tr)));
  return next;
};
const typed = (text: string) => {
  const state = start(blank());
  return state.apply(state.tr.insertText(text));
};

it("diz a fonte de cada citação", () => {
  expect(sourceOf(verse)).toBe("Romanos 8:28 · Bíblia Livre");
  expect(sourceOf({ ...verse, kind: "material", title: "Estudo", author: "Fulano", refEnd: 45008030 })).toBe("Fulano, Estudo · Romanos 8:28–30");
  expect(sourceOf({ ...verse, kind: "material", title: "Estudo" })).toBe("Estudo · Romanos 8:28");
});

it("cita depois do parágrafo, sem partir a frase, e deixa uma linha pronta", () => {
  let state = typed("Uma frase inteira");
  state = state.apply(state.tr.setSelection(Selection.near(state.doc.resolve(4))));
  state = state.apply(cite(state, verse));
  expect(kinds(state).map((item) => item.split(":")[0])).toEqual(["paragraph", "citation", "paragraph"]);
  expect(state.doc.firstChild!.textContent).toBe("Uma frase inteira");
  state = state.apply(state.tr.insertText("depois"));
  expect(kinds(state).at(-1)).toBe("paragraph:depois");
});

it("usa a linha vazia em vez de deixar outra para trás", () => {
  let state = start(blank());
  state = state.apply(cite(state, verse));
  state = state.apply(cite(state, verse));
  expect(state.doc.childCount).toBe(3);
  expect(state.doc.lastChild!.type.name).toBe("paragraph");
});

it("cita de dentro de uma lista sem quebrá-la", () => {
  let state = run(typed("item"), toggleList);
  state = state.apply(cite(state, verse));
  expect(state.doc.content.content.map(({ type }) => type.name)).toEqual(["bullet_list", "citation", "paragraph"]);
  expect(() => state.doc.check()).not.toThrow();
});

it("guarda e lê de volta; recusa o que não entende", () => {
  let state = run(start(blank()), outline);
  state = state.apply(cite(state, verse));
  const body = JSON.stringify(state.doc.toJSON());
  expect(parseBody(body)!.eq(state.doc)).toBe(true);
  expect(isBlank(state.doc)).toBe(false);
  expect(isBlank(start(blank()).doc)).toBe(true);
  for (const bad of ["{", "{}", '{"type":"doc"}', '{"type":"doc","content":[{"type":"video"}]}', '{"type":"doc","content":[{"type":"citation","attrs":{"citation":{"kind":"bible"}}}]}']) {
    expect(parseBody(bad)).toBeNull();
  }
});

it("liga e desliga título e lista", () => {
  const state = typed("texto");
  const title = run(state, toggleHeading);
  expect(title.doc.firstChild!.type).toBe(schema.nodes.heading);
  expect(run(title, toggleHeading).doc.firstChild!.type).toBe(schema.nodes.paragraph);
  const list = run(state, toggleList);
  expect(list.doc.firstChild!.type).toBe(schema.nodes.bullet_list);
  expect(run(list, toggleList).doc.eq(state.doc)).toBe(true);
});

it("conta o tempo da pregação, com as horas só quando há", () => {
  expect([-5, 0, 760_999, 3_599_999, 3_760_000].map(elapsed)).toEqual(["00:00", "00:00", "12:40", "59:59", "1:02:40"]);
});

const greek: OriginalWord = { kind: "original", text: "πρόθεσιν", translit: "prothesin", language: "grc", strongId: "G4286", bcv: 45008028 };

it("põe a palavra do original no meio da frase, no lugar do que foi digitado", () => {
  let state = typed("O /28 grego");
  state = state.apply(citeWord(state, greek, slashAt(state)!));
  state = state.apply(state.tr.insertText(" de Deus"));
  expect(state.doc.textContent).toBe("O πρόθεσιν (prothesin) de Deus");
  expect(state.doc.childCount).toBe(1);
  expect(parseBody(JSON.stringify(state.doc.toJSON()))!.eq(state.doc)).toBe(true);
  // Colada numa palavra, ganha o espaço que falta.
  const glued = typed("propósito");
  expect(glued.apply(citeWord(glued, greek)).doc.textContent).toBe("propósito πρόθεσιν (prothesin)");
  const bad = { type: "doc", content: [{ type: "paragraph", content: [{ type: "original", attrs: { word: { ...greek, bcv: "x" } } }] }] };
  expect(parseBody(JSON.stringify(bad))).toBeNull();
});

it("cita no lugar da barra, sem deixar o espaço dela", () => {
  let state = typed("Como diz /28");
  state = state.apply(cite(state, verse, slashAt(state)!));
  expect(kinds(state)).toEqual(["paragraph:Como diz", `citation:“E sabemos” (${sourceOf(verse)})`, "paragraph:"]);
  state = typed("/28");
  state = state.apply(cite(state, verse, slashAt(state)!));
  expect(kinds(state).map((item) => item.split(":")[0])).toEqual(["citation", "paragraph"]);
});
