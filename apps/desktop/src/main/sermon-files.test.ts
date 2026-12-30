import type { Sermon } from "@scriptorium/db";
import { strFromU8, unzipSync } from "fflate";
import { expect, it } from "vitest";
import { fileNameFor, toDocx, toPrintHtml } from "./sermon-files.ts";

const text = (value: string, ...marks: string[]) => ({ type: "text", text: value, marks: marks.map((type) => ({ type })) });
const p = (...content: unknown[]) => ({ type: "paragraph", content });
const word = { kind: "original", text: "πρόθεσιν", translit: "prothesin", language: "grc", strongId: "G4286", bcv: 45008028 };
const sermon: Sermon = {
  id: "a",
  title: "Deus & <nós>",
  refStart: 45008028,
  refEnd: 45008030,
  updatedAt: 0,
  body: JSON.stringify({
    type: "doc",
    content: [
      { type: "heading", content: [text("Começo")] },
      p(text("Diz "), text("tudo", "strong"), text(" com "), { type: "original", attrs: { word } }),
      { type: "ordered_list", content: [{ type: "list_item", content: [p(text("um")), { type: "bullet_list", content: [{ type: "list_item", content: [p(text("dentro"))] }] }] }] },
      { type: "citation", attrs: { citation: { kind: "bible", text: "E sabemos\nque", work: "um", title: "Bíblia Livre", author: "", refStart: 45008028, refEnd: 45008028 } } },
      { type: "paragraph" },
    ],
  }),
};

it("escreve a página de imprimir sem deixar o texto virar código", () => {
  const html = toPrintHtml(sermon, "", "serif");
  expect(html).toContain("<h1>Deus &#38; &#60;nós&#62;</h1>");
  expect(html).toContain('<p class="base">Romanos 8:28–30</p>');
  expect(html).toContain("<p>Diz <strong>tudo</strong> com πρόθεσιν (prothesin)</p>");
  expect(html).toContain("<ol><li><p>um</p><ul><li><p>dentro</p></li></ul></li></ol>");
  expect(html).toContain("<cite>Romanos 8:28 · Bíblia Livre</cite>");
});

it("escreve um documento do Word com estilos, listas e a fonte de cada citação", async () => {
  const files = unzipSync(await toDocx(sermon));
  const xml = strFromU8(files["word/document.xml"]!);
  for (const part of ["Deus &amp; &lt;nós&gt;", 'w:val="Title"', 'w:val="Heading1"', 'w:val="Citacao"', "πρόθεσιν (prothesin)", "Romanos 8:28 · Bíblia Livre", "<w:numPr>", "<w:br/>"]) expect(xml).toContain(part);
});

it("dá ao arquivo um nome que os sistemas aceitam", () => {
  expect(["Rm 8:28 / parte 1?", "  ", "CON", "Fim...", "A graça"].map(fileNameFor)).toEqual(["Rm 8 28 parte 1", "Sermão", "Sermão", "Fim", "A graça"]);
});
