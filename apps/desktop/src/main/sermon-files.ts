import { formatReference } from "@scriptorium/core";
import type { Sermon } from "@scriptorium/db";
import { type Citation, type OriginalWord, sourceOf, wordText } from "../shared/citation.ts";

/** O sermão como o editor o guarda. */
interface Item {
  type: string;
  text?: string;
  attrs?: { citation?: Citation; word?: OriginalWord };
  marks?: { type: string }[];
  content?: Item[];
}

const contentOf = (item: Item): Item[] => item.content ?? [];
const has = (item: Item, mark: string) => item.marks?.some(({ type }) => type === mark) ?? false;
const textOf = (item: Item) => (item.attrs?.word ? wordText(item.attrs.word) : (item.text ?? ""));

function read({ title, refStart, refEnd, body }: Sermon) {
  return { title, base: refStart === null || refEnd === null ? "" : formatReference({ refStart, refEnd }), blocks: contentOf(JSON.parse(body) as Item) };
}

const escape = (text: string) => text.replace(/[&<>"]/g, (sign) => `&#${sign.charCodeAt(0)};`);

/** Para imprimir em A4. fonts: as regras @font-face, com as fontes dentro. */
export function toPrintHtml(sermon: Sermon, fonts: string, family: string): string {
  const { title, base, blocks } = read(sermon);
  const inline = (item: Item) => contentOf(item).map((part) => {
    let html = escape(textOf(part));
    if (has(part, "em")) html = `<em>${html}</em>`;
    if (has(part, "strong")) html = `<strong>${html}</strong>`;
    return html;
  }).join("");
  const block = (item: Item): string => {
    switch (item.type) {
      case "heading": return `<h2>${inline(item)}</h2>`;
      case "bullet_list": return `<ul>${contentOf(item).map(block).join("")}</ul>`;
      case "ordered_list": return `<ol>${contentOf(item).map(block).join("")}</ol>`;
      case "list_item": return `<li>${contentOf(item).map(block).join("")}</li>`;
      case "citation": return `<blockquote><p>${escape(item.attrs!.citation!.text)}</p><cite>${escape(sourceOf(item.attrs!.citation!))}</cite></blockquote>`;
      default: return `<p>${inline(item) || "<br>"}</p>`;
    }
  };
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${escape(title || "Sermão")}</title><style>${fonts}
body { margin: 0; font: 12pt/1.5 ${family}; color: #111; white-space: pre-wrap; overflow-wrap: break-word; }
h1 { margin: 0; font-size: 22pt; line-height: 1.2; }
.base { margin: 4pt 0 0; font-weight: 600; color: #444; }
main { margin-top: 18pt; }
h2 { margin: 18pt 0 0; font-size: 15pt; line-height: 1.3; break-after: avoid; }
p, ul, ol { margin: 8pt 0 0; orphans: 2; widows: 2; }
ul, ol { padding-left: 18pt; }
li > p { margin-top: 3pt; }
blockquote { margin: 10pt 0 0; padding: 0 0 0 12pt; border-left: 2pt solid #999; }
blockquote p { margin: 0; }
cite { display: block; margin-top: 3pt; font-style: normal; font-size: 10pt; color: #444; break-before: avoid; }
</style></head><body>${title ? `<h1>${escape(title)}</h1>` : ""}${base ? `<p class="base">${escape(base)}</p>` : ""}<main>${blocks.map(block).join("")}</main></body></html>`;
}

/** Um documento do Word com estilos de verdade, para a pessoa mudar a letra ou os títulos de uma vez. */
export async function toDocx(sermon: Sermon): Promise<Buffer> {
  // Só quem exporta espera a biblioteca abrir.
  const { AlignmentType, BorderStyle, Document, Footer, HeadingLevel, LevelFormat, Packer, PageNumber, Paragraph, TextRun } = await import("docx");
  const { title, base, blocks } = read(sermon);
  const lines = (text: string, style: { bold?: boolean; italics?: boolean } = {}) => text.split("\n").map((line, i) => new TextRun({ text: line, ...style, ...(i > 0 && { break: 1 }) }));
  const inline = (item: Item) => contentOf(item).flatMap((part) => lines(textOf(part), { bold: has(part, "strong"), italics: has(part, "em") }));
  /** Cada lista numerada recomeça do 1. */
  let numbered = 0;
  const list = (item: Item, level: number): InstanceType<typeof Paragraph>[] => {
    const numbering = item.type === "ordered_list" ? { reference: "numeros", instance: ++numbered, level: Math.min(level, 8) } : undefined;
    return contentOf(item).flatMap((entry) =>
      contentOf(entry).flatMap((child, i) => {
        if (child.type.endsWith("_list")) return list(child, level + 1);
        // Um segundo parágrafo no mesmo item fica recuado, sem outro marcador.
        if (i > 0) return [new Paragraph({ children: inline(child), indent: { left: 720 * (level + 1) } })];
        return [new Paragraph({ children: inline(child), ...(numbering ? { numbering } : { bullet: { level: Math.min(level, 8) } }) })];
      }),
    );
  };
  const block = (item: Item): InstanceType<typeof Paragraph>[] => {
    if (item.type.endsWith("_list")) return list(item, 0);
    if (item.type === "heading") return [new Paragraph({ children: inline(item), heading: HeadingLevel.HEADING_1 })];
    if (item.type !== "citation") return [new Paragraph({ children: inline(item) })];
    const { citation } = item.attrs!;
    return [
      new Paragraph({ children: lines(citation!.text), style: "Citacao", keepNext: true }),
      new Paragraph({ children: lines(sourceOf(citation!)), style: "Fonte" }),
    ];
  };
  const border = { left: { style: BorderStyle.SINGLE, size: 12, space: 10, color: "999999" } };
  const document = new Document({
    title: title || "Sermão",
    creator: "",
    styles: {
      default: {
        document: { run: { font: "Georgia", size: 24, language: { value: "pt-BR" } }, paragraph: { spacing: { after: 160, line: 324 } } },
        title: { run: { font: "Georgia", size: 44, bold: true }, paragraph: { spacing: { after: 60 } } },
        heading1: { run: { font: "Georgia", size: 30, bold: true, color: "111111" }, paragraph: { spacing: { before: 320, after: 120 }, keepNext: true } },
      },
      paragraphStyles: [
        { id: "Passagem", name: "Passagem", basedOn: "Normal", run: { bold: true, color: "444444" }, paragraph: { spacing: { after: 320 } } },
        { id: "Citacao", name: "Citação do sermão", basedOn: "Normal", paragraph: { indent: { left: 360 }, border, spacing: { after: 0 } } },
        { id: "Fonte", name: "Fonte", basedOn: "Normal", run: { size: 20, color: "444444" }, paragraph: { indent: { left: 360 }, border } },
      ],
    },
    numbering: {
      config: [{ reference: "numeros", levels: Array.from({ length: 9 }, (_, level) => ({ level, format: LevelFormat.DECIMAL, text: `%${level + 1}.`, alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } } })) }],
    },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1247, bottom: 1247, left: 1247, right: 1247 } } },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT], size: 18 })] })] }) },
      children: [
        ...(title ? [new Paragraph({ children: lines(title), heading: HeadingLevel.TITLE })] : []),
        ...(base ? [new Paragraph({ children: lines(base), style: "Passagem" })] : []),
        ...blocks.flatMap(block),
      ],
    }],
  });
  return Packer.toBuffer(document);
}

/** Um nome que o Windows e o Mac aceitam. */
export function fileNameFor(title: string): string {
  const name = title.replace(/[\\/:*?"<>|\p{Cc}]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80).replace(/[. ]+$/, "").replace(/^\.+/, "");
  return !name || /^(?:con|prn|aux|nul|com\d|lpt\d)$/i.test(name) ? "Sermão" : name;
}
