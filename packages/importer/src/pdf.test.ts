import { formatReference } from "@scriptorium/core";
import { strToU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { linkBlocks } from "./commentary.ts";
import { layoutPdf, openFile, parseCommentary, type PdfItem, type PdfPage, toMaterial } from "./index.ts";

type Row = [text: string, options?: { x?: number; size?: number; gap?: number; bold?: boolean; width?: number }];
/** Uma página com as linhas de cima para baixo; o texto comum enche a largura. */
function page(...rows: Row[]): PdfPage {
  let y = 780;
  const items: PdfItem[] = rows.map(([text, options = {}]) => {
    const { x = 80, size = 12, bold = false } = options;
    return { text, x, y: (y -= options.gap ?? size * 1.2), width: options.width ?? 520 - x, size, bold };
  });
  return { width: 600, height: 840, items };
}
const filler = Array.from({ length: 12 }, (_, i): Row => [`linha comum número ${i} do texto`, i === 0 ? { gap: 30 } : {}]);
const blocks = (...pages: PdfPage[]) => layoutPdf(pages).map(({ kind, pieces }) => `${kind} | ${pieces.map((piece) => ("text" in piece ? piece.text : " ")).join("")}`);

describe("layoutPdf", () => {
  it("junta linhas em parágrafos, títulos e citações recuadas", () => {
    expect(blocks(page(
      ["12. A entrada em", { size: 24 }], ["Jerusalém (Lucas 19:28-40)", { size: 24, width: 200 }],
      ["Uma frase que continua", { gap: 30 }], ["na linha de baixo.", { width: 90 }],
      ["Outro parágrafo", { gap: 26, width: 100 }],
      ["Indo ele adiante,", { x: 140, gap: 26 }], ["subia a Jerusalém. (19:28-", { x: 140 }], ["30)", { x: 140, width: 20 }],
      ...filler,
    )).slice(0, 4)).toEqual([
      "heading | 12. A entrada em Jerusalém (Lucas 19:28-40)", "paragraph | Uma frase que continua na linha de baixo.", "paragraph | Outro parágrafo", "quote | Indo ele adiante, subia a Jerusalém. (19:28-30)",
    ]);
  });

  it("segue o parágrafo na outra página, sem cabeçalho nem número", () => {
    const pages = [1, 2, 3, 4].map((n) => page(["VIDA CRISTÃ", { size: 9, width: 60 }], [`${"abcd"[n - 1]} começa`, { gap: 30 }], ...filler.slice(1, 11), [`e a frase ${"wxyz"[n - 1]} da página não`], [String(n), { x: 300, size: 9, width: 5, gap: 40 }]));
    const [text, ...rest] = blocks(...pages);
    expect(rest).toEqual([]);
    expect(text).toContain("e a frase w da página não b começa");
    expect(text).not.toMatch(/VIDA|não \d/);
  });

  it("guarda o endereço que abre a página e tira o que se repete em todas", () => {
    const pages = Array.from({ length: 12 }, (_, i) => page([i % 3 ? `Segue ${"abcdefghijkl"[i]}` : `JEREMIAS ${i + 1}:1-9`, { size: 12, width: 130 }], [`Título ${"abcdefghijkl"[i]}`, { gap: 30, width: 90 }], ...filler));
    const kept = blocks(...pages).filter((text) => text.includes("JEREMIAS"));
    expect(kept).toHaveLength(4);
    // O salmo só muda no número, e nem por isso é um cabeçalho.
    const psalms = Array.from({ length: 12 }, (_, i) => page([i % 3 ? `Segue ${"abcdefghijkl"[i]}` : `SALMO ${i + 1}`, { size: 12, width: 130 }], [`Título ${"abcdefghijkl"[i]}`, { gap: 30, width: 90 }], ...filler));
    expect(blocks(...psalms).filter((text) => text.includes("SALMO"))).toHaveLength(4);
    const same = Array.from({ length: 8 }, (_, i) => page(["JEREMIAS 1:1-9", { size: 9, width: 130 }], [`Título ${"abcdefgh"[i]}`, { gap: 30, width: 90 }], ...filler));
    expect(blocks(...same).filter((text) => text.includes("JEREMIAS"))).toEqual([]);
  });

  it("deixa o sumário de fora", () => {
    expect(blocks(page(["1. A graça (Mateus 1:1-17) ............ 9"], ["2. A luz (Mateus 5:1-16) ............ 31"], ["Um texto... com reticências.", { gap: 40, width: 200 }]))).toEqual(["paragraph | Um texto... com reticências."]);
  });

  it("lê uma coluna depois da outra e junta palavras partidas", () => {
    const column = (x: number, rows: string[]) => rows.map((text, i): PdfItem => ({ text, x, y: 700 - i * 14, width: 230, size: 12, bold: false }));
    const left = ["a esperança", ...Array.from({ length: 10 }, (_, i) => `esquerda ${i}`), "nossa espe-"];
    const right = ["rança e o bem-", "estar", ...Array.from({ length: 10 }, (_, i) => `direita ${i}`)];
    const [text] = blocks({ width: 600, height: 840, items: [...column(50, left), ...column(320, right)] });
    expect(text).toMatch(/esquerda 9 nossa esperança e o bem-estar direita 0/);
  });

  it("não cola o número da nota à referência", () => {
    const first = page(...filler.slice(0, 11), ["conforme Rm 8:28", { width: 100 }]);
    const y = first.items.at(-1)!.y;
    first.items.push({ text: "3", x: 182, y: y + 5, width: 4, size: 7, bold: false }, { text: " e segue", x: 187, y, width: 333, size: 12, bold: false });
    first.items.push({ text: "3 Ver a nota de Jo 3:16.", x: 80, y: 60, width: 150, size: 9, bold: false });
    const document = { title: "", author: "", language: "pt", blocks: layoutPdf([first, page(["na outra página."], ...filler)]) };
    const { blocks: [text, note] } = toMaterial(document);
    expect(text!.text).toMatch(/Rm 8:28³ e segue$/);
    expect(note!.text).toBe("3 Ver a nota de Jo 3:16.");
  });

  it("separa do texto o número do versículo que abre a linha, sem partir a frase", () => {
    const first = page(...filler.slice(0, 11), ["quem semeia pouco vai colher pouco. Aquele"]);
    const y = first.items.at(-1)!.y - 14.4;
    first.items.push({ text: "7", x: 80, y: y + 5, width: 6, size: 10.3, bold: false }, { text: "que semeia muito colherá.", x: 87, y, width: 200, size: 12, bold: false });
    const { blocks: [text, ...rest] } = toMaterial({ title: "", author: "", language: "pt", blocks: layoutPdf([first]) });
    expect(rest).toEqual([]);
    expect(text!.text).toMatch(/pouco\. Aquele 7 que semeia muito colherá\.$/);
  });

  it("segue a frase aberta com outro recuo, em negrito e na outra página depois de uma linha curta", () => {
    const first = page(...filler.slice(0, 11), ["ele disse aos que", { bold: true }], ["estavam ali perto", { x: 110 }], ["que fossem para", { width: 200 }]);
    const [text, ...rest] = blocks(first, page(["a outra margem.", { width: 100 }], ["Outro parágrafo.", { gap: 30, width: 100 }], ...filler));
    expect(text).toMatch(/ele disse aos que estavam ali perto que fossem para a outra margem\.$/);
    expect(rest[0]).toBe("paragraph | Outro parágrafo.");
  });
});

/** O menor PDF que a pdf.js abre; sem a tabela de posições, ela mesma a refaz. */
const pdf = (...lines: string[]) => {
  const content = `BT /F1 12 Tf 14 TL 60 700 Td ${lines.map((line) => `(${line}) Tj T*`).join(" ")} ET`;
  return strToU8(`%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 800]/Resources<</Font<</F1 5 0 R>>>>/Contents 4 0 R>>endobj
4 0 obj<</Length ${content.length}>>stream
${content}
endstream endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold>>endobj
trailer<</Root 1 0 R>>
%%EOF`);
};

describe("openPdf", () => {
  it("abre um PDF e avisa do andamento, sem estragar os bytes", async () => {
    const bytes = pdf("Romanos 8:28", "Todas as coisas cooperam para o bem.");
    const seen: number[] = [];
    const { document } = await openFile({ name: "a.pdf", bytes }, (fraction) => seen.push(fraction));
    // A fonte diz que é negrito.
    expect(document!.blocks.map(({ lead }) => lead).join(" ")).toBe("Romanos 8:28 Todas as coisas cooperam para o bem.");
    expect(seen).toEqual([1]);
    // Um arquivo lido do disco chega como Buffer.
    expect((await openFile({ name: "a.pdf", bytes: Buffer.from(bytes) })).document!.blocks).toEqual(document!.blocks);
    expect(bytes.length).toBeGreaterThan(400);
  });

  it("explica por que não leu", async () => {
    await expect(openFile({ name: "a.pdf", bytes: strToU8("x") })).rejects.toThrow("incompleto");
    await expect(openFile({ name: "a.pdf", bytes: pdf("1") })).rejects.toThrow("escaneado");
  });
});

describe("comentário por seções", () => {
  const anchors = (text: string) => parseCommentary(text, "x.md").blocks.map(({ anchor }) => (anchor ? formatReference(anchor) : "-"));

  it("o trecho transcrito diz o que o texto seguinte comenta, dentro do capítulo anunciado", () => {
    expect(anchors("# A\n\n## 3. A luz (Mateus 5:1-16)\n\n> Vós sois a luz. (5: 14)\n\nTexto.\n\n> Outro livro. (9: 3)\n\nTexto.\n\n### Título\n\nTexto.")).toEqual([
      "-", "Mateus 5:1–16", "Mateus 5:14", "Mateus 5:14", "Mateus 5:14", "Mateus 5:14", "Mateus 5:1–16", "Mateus 5:1–16",
    ]);
  });

  it("não toma um apóstolo por um livro nem herda o assunto de outro livro", () => {
    expect(anchors("# A\n\n## Os doze (Mateus 10:2-4)\n\n### João\n\nTexto.\n\n### Um eco de Lucas 6:14 na lista de nomes\n\nTexto.")).toEqual(["-", "Mateus 10:2–4", "Mateus 10:2–4", "Mateus 10:2–4", "-", "-"]);
  });

  const sections = (...texts: string[]) => linkBlocks({ fields: {}, blocks: texts.map((text) => ({ kind: "paragraph", level: null, text, lead: "" })) }, "x.pdf").blocks.map(({ anchor }) => (anchor ? formatReference(anchor) : "-"));

  it("em PDF, a linha só com o endereço abre a seção, até a última do livro", () => {
    expect(sections("JEREMIAS 1:1-10", "Um.", "JEREMIAS 1:11-19", "Dois.", "JEREMIAS 2:1-13", "Três.")).toEqual([
      "Jeremias 1:1–10", "Jeremias 1:1–10", "Jeremias 1:11–19", "Jeremias 1:11–19", "Jeremias 2:1–13", "Jeremias 2:1–13",
    ]);
  });

  it("o sumário não comenta nem cita: o texto de cada trecho vem depois", () => {
    const text = "Um parágrafo de comentário com tamanho bastante para não parecer um título.";
    expect(sections("SUMÁRIO", "MATEUS 1:1-17 • A genealogia", "MATEUS 1:18-25 • O nascimento", "MATEUS 2:1-12 • Os magos", "Glossário", "MATEUS 2:13-23 • A fuga", "MATEUS 1:1-17", text, "MATEUS 1:18-25", text)).toEqual([
      ...Array(6).fill("-"), "Mateus 1:1–17", "Mateus 1:1–17", "Mateus 1:18–25", "Mateus 1:18–25",
    ]);
    // Várias entradas num parágrafo só também são sumário; uma lista de citações, não.
    const dense = "GÊNESIS 1:1 • No princípio GÊNESIS 1:2-5 • Domingo GÊNESIS 1:6-19 • Segunda";
    const { blocks } = linkBlocks({ fields: {}, blocks: [dense, dense, dense, dense, "O autor.", ...Array<string>(4).fill("(cf. Is 6:5; João 12:39; Jr 23:5; Ap 1:8)")].map((text) => ({ kind: "paragraph", level: null, text, lead: "" })) }, "x.pdf");
    expect(blocks.map(({ mentions }) => mentions.length)).toEqual([0, 0, 0, 0, 0, 4, 4, 4, 4]);
  });

  it("abre a seção que atravessa capítulos, mesmo com o título colado ao texto", () => {
    expect(sections("JEREMIAS 38:28—40:6 A CENA SOMBRIA", "Um.", "CAPÍTULO 40", "Dois.", "JEREMIAS 40:7—41:18 AS COISAS PIORAM 7 Todos os oficiais ouviram isso.", "CAPÍTULO 41", "Três.")).toEqual([
      ...Array(4).fill("Jeremias 38:28–40:6"), ...Array(4).fill("Jeremias 40:7–41:18"),
    ]);
  });

  it("no livro de um capítulo só, o versículo 1 encerra a introdução", () => {
    const blocks = ["OBADIAS", "Quem foi ele.", "OBADIAS “QUEM ME LEVARÁ?”", "1 Visão de Obadias.", "O comentário."].map((text, i) => ({ kind: i ? "paragraph" as const : "heading" as const, level: i ? null : 1, text, lead: "" }));
    expect(linkBlocks({ fields: {}, blocks }, "x.pdf").blocks.map(({ anchor }) => anchor && anchor.refStart)).toEqual([31000000, 31000000, 31001000, 31001000, 31001000]);
  });

  it("deixa sem vínculo o que pode ser de outro lugar", () => {
    const { blocks } = linkBlocks({ fields: {}, blocks: [
      { kind: "heading", level: 2, text: "Gálatas 3:1-5", lead: "" },
      { kind: "paragraph", level: null, text: "Veja o v. 2, e Romanos 8:9 diz isso (v. 11). Ver o capítulo 4 deste volume.", lead: "" },
      { kind: "paragraph", level: null, text: "Ver o capítulo 4 deste volume e o capítulo 5.", lead: "" },
      { kind: "paragraph", level: null, text: "O v. 3 lembra o que Isaías escreveu (6: 1).", lead: "" },
    ] }, "x.pdf");
    expect(blocks.flatMap(({ mentions }) => mentions.map(formatReference))).toEqual(["Gálatas 3:2", "Romanos 8:9", "Gálatas 5", "Gálatas 3:3"]);
  });
});
