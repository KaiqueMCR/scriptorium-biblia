import { formatReference } from "@scriptorium/core";
import { describe, expect, it } from "vitest";
import { decodeText, linkBlocks, parseCommentary, parseMarkdown } from "./index.ts";

/** "trecho | início do texto", uma linha por bloco. */
const anchors = (source: string, file = "notas.md") =>
  parseCommentary(source, file).blocks.map(({ anchor, text }) => `${anchor ? formatReference(anchor) : "-"} | ${text.slice(0, 24)}`);

describe("âncoras", () => {
  it("vale do título até o próximo, e o subtítulo herda", () => {
    expect(anchors(`# Comentário de Romanos

Abertura.

## Capítulo 8

Visão geral.

### 8:28-30 — A promessa

Primeiro.

#### Contexto

Segundo.

### v. 31

Terceiro.

## Bibliografia

Livro tal.`)).toEqual([
      "Romanos (introdução) | Comentário de Romanos",
      "Romanos (introdução) | Abertura.",
      "Romanos 8 | Capítulo 8",
      "Romanos 8 | Visão geral.",
      "Romanos 8:28–30 | 8:28-30 — A promessa",
      "Romanos 8:28–30 | Primeiro.",
      "Romanos 8:28–30 | Contexto",
      "Romanos 8:28–30 | Segundo.",
      "Romanos 8:31 | v. 31",
      "Romanos 8:31 | Terceiro.",
      "- | Bibliografia",
      "- | Livro tal.",
    ]);
  });

  it("negrito no começo abre um versículo; de outro livro, não", () => {
    expect(anchors(`## Romanos 8

**8:28** Sabemos.

Continua.

**João 3:16** também diz.

**v. 29 — Conhecidos**

Outro.

**Importante:** nada.

## Romanos 9

Novo.`)).toEqual([
      "Romanos 8 | Romanos 8", "Romanos 8:28 | 8:28 Sabemos.", "Romanos 8:28 | Continua.", "Romanos 8:28 | João 3:16 também diz.",
      "Romanos 8:29 | v. 29 — Conhecidos", "Romanos 8:29 | Outro.", "Romanos 8:29 | Importante: nada.",
      "Romanos 9 | Romanos 9", "Romanos 9 | Novo.",
    ]);
  });

  it("aceita o trecho no cabeçalho ou no nome do arquivo", () => {
    expect(anchors("Texto.", "Romanos 8.md")).toEqual(["Romanos 8 | Texto."]);
    expect(anchors("Texto.", "romanos-8-28.md")).toEqual(["Romanos 8:28 | Texto."]);
    expect(anchors("---\nlivro: Romanos\n---\n## 8:1\nTexto.")).toEqual(["Romanos 8:1 | 8:1", "Romanos 8:1 | Texto."]);
    expect(anchors("## 8:1", "Notas de estudo sobre Romanos.md")).toEqual(["Romanos 8:1 | 8:1"]);
    expect(anchors("ROMANOS\n\n## 8:1", "a.md")).toEqual(["Romanos (introdução) | ROMANOS", "Romanos 8:1 | 8:1"]);
    expect(anchors("## 8:1", "Vida de João.md")).toEqual(["- | 8:1"]);
    expect(anchors("## 8:1\nTexto.\n\n## Capítulo 3")).toEqual(["- | 8:1", "- | Texto.", "- | Capítulo 3"]);
  });
});

it("em TXT, linhas soltas com o trecho são títulos", () => {
  const text = "Abertura.\n\nCAPÍTULO 8\n\nVisão (Is 40.1).\n\nVersículos 1–9 · Os Privilégios —\n\nTexto do v. 1.\n\nVersículo 10\n\nMais.\n\nCAPÍTULO 9\n\nFim.";
  expect(anchors(text, "Romanos.txt")).toEqual([
    "Romanos (introdução) | Abertura.", "Romanos 8 | CAPÍTULO 8", "Romanos 8 | Visão (Is 40.1).",
    "Romanos 8:1–9 | Versículos 1–9 · Os Priv", "Romanos 8:1–9 | Texto do v. 1.",
    "Romanos 8:10 | Versículo 10", "Romanos 8:10 | Mais.", "Romanos 9 | CAPÍTULO 9", "Romanos 9 | Fim.",
  ]);
  expect(anchors("CAPÍTULO 8", "Romanos.md")).toEqual(["Romanos (introdução) | CAPÍTULO 8"]);
});

it("menções completam o trecho atual e nunca o mudam", () => {
  const { blocks } = parseCommentary("## Romanos 8:28\n\nVeja o v. 31 e *Jo* 3:16.\n\nSegue.\n\n## Romanos 1:18–3:20\n\nNo v. 5.", "x.md");
  expect(blocks[1]!.mentions.map((found) => [blocks[1]!.text.slice(found.start, found.end), formatReference(found)])).toEqual([
    ["v. 31", "Romanos 8:31"], ["Jo 3:16", "João 3:16"],
  ]);
  expect(formatReference(blocks[2]!.anchor!)).toBe("Romanos 8:28");
  expect(blocks[0]!.mentions).toEqual([]);
  // Em um trecho de três capítulos, "v. 5" não diz de qual é.
  expect(blocks[4]!.mentions).toEqual([]);
});

it("lê título, autor e idioma", () => {
  const { title, author, language } = parseCommentary('---\ntitle: "Notes on John"\nauthor: Ana\nlang: en\n---\n# Jn 3:5\nText', "x.md");
  expect([title, author, language]).toEqual(["Notes on John", "Ana", "en"]);
  expect(parseCommentary("# Notas de Romanos\n\nA", "x.md").title).toBe("Notas de Romanos");
  expect(parseCommentary("# Romanos 1\n\nA\n\n# Romanos 2\n\nB", "Minhas_notas.md").title).toBe("Minhas notas");
});

describe("parseMarkdown", () => {
  it("separa os blocos e limpa a formatação", () => {
    expect(parseMarkdown(`Um *texto*
quebrado<br>com [link](http://x) e [[Romanos 8|capítulo]].<!-- oculto -->

> Citação

28. Vinte e oito
29. Vinte e nove
    - Dentro

| a | b |
|---|---|
| c | d |

![[imagem.png]]

Fim[^1].

[^1]: A nota.`).blocks.map(({ kind, text }) => `${kind}: ${text}`)).toEqual([
      "paragraph: Um texto quebrado com link e capítulo.", "quote: Citação", "list-item: 28. Vinte e oito", "list-item: 29. Vinte e nove",
      "list-item: Dentro", "paragraph: a | b", "paragraph: c | d", "paragraph: Fim[1].", "paragraph: [1] A nota.",
    ]);
  });

  it("lido em partes, dá o mesmo que inteiro", () => {
    const text = `Abertura[^n] e [link][x].

- um

  Dentro do item

- dois
    1. fundo

Letra depois da lista[^2].

> citação

~~~
código

Letra dentro do código

# Não é título
~~~

<!-- comentário

Letra escondida

-->

Texto <!-- a --> final.

# Título

7. sete

8. oito

Fim[^n].

[x]: http://exemplo

[^n]: Nota um.

    Segundo parágrafo da nota.

[^2]: Nota dois.

Depois das notas.`;
    const whole = parseMarkdown(text, undefined, Infinity);
    expect(whole.blocks.map((block) => block.text)).toContain("Abertura[n] e link.");
    expect(whole.blocks.filter((block) => block.text.startsWith("[n] Nota um."))).toHaveLength(2);
    for (const size of [1, 40, 150]) expect(parseMarkdown(text, undefined, size)).toEqual(whole);
  });

  it("aceita codificações comuns", () => {
    expect(decodeText(new Uint8Array([0x4a, 0xf3]))).toBe("Jó");
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0x4a, 0, 0xf3, 0]))).toBe("Jó");
    expect(decodeText(new TextEncoder().encode("Jó"))).toBe("Jó");
    expect(parseMarkdown("\uFEFF# Jo\u0301\r\n\r\nA").blocks[0]!.text).toBe("Jó");
  });

  describe("página de EPUB que abre com o endereço", () => {
    const block = (page: number, kind: "heading" | "paragraph", text: string, level: number | null = null) => ({ page, kind, level: kind === "heading" ? (level ?? 1) : null, text, lead: "" });
    const link = (blocks: ReturnType<typeof block>[], file = "sermoes.epub") =>
      linkBlocks({ fields: { title: "Sermões", language: "pt" }, blocks }, file).blocks.map(({ text, anchor }) => [text, anchor && [anchor.refStart, anchor.refEnd]]);
    const text = "Um parágrafo comum do comentário, que não diz de que versículo fala.";
    const matthew = [40001001, 40001017];

    it("une o endereço e o título, em qualquer ordem e nível", () => {
      for (const level of [1, 2]) {
        const address = block(0, "paragraph", "Mateus 1:1–17"), title = block(0, "heading", "O Rei prometido", level);
        for (const pair of [[address, title], [title, address]]) {
          expect(link([...pair, block(0, "paragraph", text)])).toEqual([["Mateus 1:1–17 — O Rei prometido", matthew], [text, matthew]]);
        }
      }
    });

    it("mantém a página no trecho, mesmo quando um subtítulo cita outro", () => {
      const found = link([
        block(0, "paragraph", "Mateus 1:1–17"), block(0, "heading", "O Rei prometido"),
        block(0, "heading", "Mateus", 2), block(0, "paragraph", text),
        block(0, "heading", "Cego (Rm 1:21)", 3), block(0, "paragraph", text),
        block(0, "heading", "Versículo 5", 2), block(0, "paragraph", text),
        block(1, "heading", "Uma digressão"), block(1, "paragraph", text),
      ]);
      expect(found.map(([, anchor]) => anchor)).toEqual([matthew, matthew, matthew, matthew, matthew, [40001005, 40001005], [40001005, 40001005], null, null]);
    });

    it("lê um endereço em partes do primeiro ao último versículo", () => {
      expect(link([block(0, "paragraph", "Lucas 1:5–14, 18–25"), block(0, "heading", "O anúncio")])[0]![1]).toEqual([42001005, 42001025]);
      expect(link([block(0, "paragraph", "Lucas 6:14b, c"), block(0, "heading", "Os irmãos")])[0]![1]).toEqual([42006014, 42006014]);
    });

    it("não toma o esboço da introdução pelo comentário dos capítulos", () => {
      const found = link([
        block(0, "heading", "Introdução a Lucas"), block(0, "paragraph", text), block(0, "heading", "Esboço", 2),
        block(0, "paragraph", "O nascimento (1:1–2:52)"), block(0, "paragraph", "O ministério (3:1–9:50)"), block(0, "paragraph", "A viagem (9:51–19:27)"),
      ]);
      expect(new Set(found.map(([, anchor]) => String(anchor)))).toEqual(new Set(["42000000,42000999"]));
    });

    it("não fecha uma página com várias seções", () => {
      const sections = link([
        block(0, "paragraph", "Romanos 8:1–4"), block(0, "heading", "Sem condenação"), block(0, "paragraph", text),
        block(0, "paragraph", "Romanos 8:5–8"), block(0, "paragraph", text),
      ]);
      expect(sections.slice(-2).map(([, anchor]) => anchor)).toEqual([[45008005, 45008008], [45008005, 45008008]]);
      const book = link([block(0, "heading", "Introdução a Romanos"), block(0, "paragraph", text), block(0, "heading", "Capítulo 1", 2), block(0, "paragraph", text)]);
      expect(book.at(-1)![1]).toEqual([45001000, 45001999]);
    });

    it("deixa como está um endereço no meio da página ou com texto junto", () => {
      const middle = link([block(0, "paragraph", text), block(0, "paragraph", "Romanos 8:28"), block(0, "heading", "Outro assunto")]);
      expect(middle.map(([line]) => line)).toEqual([text, "Romanos 8:28", "Outro assunto"]);
      expect(link([block(0, "paragraph", "Romanos 8:28 é conhecido"), block(0, "heading", "Outro assunto")])).toHaveLength(2);
    });
  });
});
