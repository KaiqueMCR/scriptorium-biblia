import { normalizeText } from "@scriptorium/core";
import type { Nodes, Paragraph, Root, RootContent } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";

export interface TextBlock {
  kind: "heading" | "paragraph" | "quote" | "list-item";
  /** Nível do título; null nos demais. */
  level: number | null;
  text: string;
  /** Negrito que abre o parágrafo, como em "**v. 28** — Todas as coisas…". */
  lead: string;
  /** Em que página do arquivo ele começa, a partir de 0. */
  page?: number;
}

export interface MarkdownDocument {
  /** Campos do cabeçalho "---", com nomes em minúsculas. */
  fields: Record<string, string>;
  blocks: TextBlock[];
}

/** UTF-8 ou UTF-16 com marca; o resto é tratado como o antigo padrão do Windows. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

const withoutTags = (html: string) => html.replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]+>/g, " ");

function plain(node: Nodes): string {
  switch (node.type) {
    case "text":
    case "inlineCode":
    case "code":
      return node.value;
    case "html":
      return withoutTags(node.value);
    case "break":
      return " ";
    case "footnoteReference":
      return `[${node.label ?? node.identifier}]`;
    default:
      return "children" in node ? node.children.map(plain).join("") : "";
  }
}

const tidy = (text: string) =>
  text
    // Obsidian: [[nota|texto]] mostra "texto"; ![[anexo]] não é texto.
    .replace(/!\[\[[^\]]*\]\]/g, "")
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

const DEFINITION = /^ {0,3}\[([^\]\n]+)\]:/gm;

/**
 * Corta o texto só onde um bloco novo começa com certeza: depois de uma linha vazia, num título ou numa letra
 * na margem, fora de código e comentários HTML. Ler as partes dá o mesmo resultado que ler o todo.
 */
function split(text: string, size: number): string[] {
  const parts: string[] = [];
  let start = 0;
  let position = 0;
  let blank = false;
  let fence = "";
  let html = "";
  for (const line of text.split("\n")) {
    if (fence) {
      if (new RegExp(`^ {0,3}${fence[0]}{${fence.length},}\\s*$`).test(line)) fence = "";
    } else if (html) {
      if (line.includes(html)) html = "";
    } else {
      if (blank && position - start >= size && /^(?:#{1,6}\s|\p{L})/u.test(line)) {
        parts.push(text.slice(start, position));
        start = position;
      }
      fence = /^\s*(?:[-*+>]\s+|\d+[.)]\s+)*(`{3,}|~{3,})/.exec(line)?.[1] ?? "";
      const open = /<(!--|pre\b|script\b|style\b)/i.exec(line);
      const close = open && (open[1] === "!--" ? "-->" : `</${open[1]!.toLowerCase()}>`);
      if (close && !line.slice(open.index).includes(close)) html = close;
    }
    blank = line.trim() === "";
    position += line.length + 1;
  }
  parts.push(text.slice(start));
  return parts;
}

/** O número que o autor escreveu em cada item: o Markdown só guarda o primeiro e contaria "28, 30" como "28, 29". */
function readNumbers(node: Nodes, source: string, numbers: Map<Nodes, number>): void {
  if (node.type === "listItem") {
    const number = /^\d{1,9}(?=[.)])/.exec(source.slice(node.position?.start.offset ?? source.length))?.[0];
    if (number) numbers.set(node, Number(number));
  }
  if ("children" in node) for (const child of node.children) readNumbers(child, source, numbers);
}

/** Texto corrido em blocos, na ordem do arquivo. A formatação dentro da linha é descartada. */
export function parseMarkdown(source: string, onProgress?: (fraction: number) => void, partSize = 32_768): MarkdownDocument {
  let text = normalizeText(source.replace(/^\uFEFF/, "")).replace(/\r\n?/g, "\n");
  const fields: Record<string, string> = {};
  const front = /^---\n([\s\S]*?)\n(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(text);
  if (front) {
    text = text.slice(front[0].length);
    for (const line of front[1]!.split("\n")) {
      const field = /^([\p{L}_-]+)\s*:\s*(.+)$/u.exec(line);
      if (field) fields[field[1]!.toLowerCase()] = field[2]!.trim().replace(/^(["'])(.*)\1$/, "$2");
    }
  }

  // Notas e endereços valem para o arquivo todo: cada parte recebe os nomes definidos nas outras.
  const labels = [...new Set([...text.matchAll(DEFINITION)].map((match) => match[1]!))];
  const footnotes = new Map<string, string>();
  const nodes: RootContent[] = [];
  const numbers = new Map<Nodes, number>();
  let read = 0;
  for (const part of split(text, partSize)) {
    const own = new Set([...part.matchAll(DEFINITION)].map((match) => match[1]!));
    const borrowed = labels.filter((label) => !own.has(label) && part.includes(`[${label}]`));
    const complete = `${part}\n\n${borrowed.map((label) => `[${label}]: #`).join("\n\n")}`;
    const tree: Root = fromMarkdown(complete, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
    readNumbers(tree, complete, numbers);
    for (const node of tree.children) {
      if (node.type !== "footnoteDefinition") nodes.push(node);
      else if (own.has(`^${node.label ?? node.identifier}`) && !footnotes.has(node.identifier)) {
        footnotes.set(node.identifier, tidy(node.children.map(plain).join(" ")));
      }
    }
    read += part.length;
    onProgress?.(read / text.length);
  }

  const blocks: TextBlock[] = [];
  const add = (kind: TextBlock["kind"], node: Nodes, extra: { level?: number; prefix?: string } = {}) => {
    const content = tidy(plain(node));
    if (!content) return;
    const first = node.type === "paragraph" ? (node as Paragraph).children[0] : undefined;
    blocks.push({
      kind,
      level: extra.level ?? null,
      text: (extra.prefix ?? "") + content,
      lead: first?.type === "strong" ? tidy(plain(first)) : "",
    });
    // A nota vem logo depois de quem a chama; no fim do arquivo ela ficaria com o último versículo.
    for (const [, label] of plain(node).matchAll(/\[([^\]]+)\]/g)) {
      const note = footnotes.get(label!.toLowerCase());
      if (note) blocks.push({ kind: "paragraph", level: null, text: `[${label}] ${note}`, lead: "" });
    }
  };
  const visit = (nodes: readonly RootContent[], kind: TextBlock["kind"]) => {
    for (const node of nodes) {
      switch (node.type) {
        case "heading":
          add("heading", node, { level: node.depth });
          break;
        case "paragraph":
        case "code":
        case "html":
          add(kind, node);
          break;
        case "blockquote":
          visit(node.children, "quote");
          break;
        case "list":
          node.children.forEach((item, index) => {
            const [first, ...rest] = item.children;
            if (!first) return;
            // "28. Texto" vira lista numerada no Markdown; o número faz parte do que o autor escreveu.
            const prefix = node.ordered ? `${numbers.get(item) ?? (node.start ?? 1) + index}. ` : "";
            if (first.type === "paragraph") add("list-item", first, { prefix });
            else visit([first], "list-item");
            visit(rest, "list-item");
          });
          break;
        case "table":
          for (const row of node.children) {
            const cells = row.children.map((cell) => tidy(plain(cell))).filter(Boolean);
            if (cells.length > 0) blocks.push({ kind: "paragraph", level: null, text: cells.join(" | "), lead: "" });
          }
          break;
      }
    }
  };
  visit(nodes, "paragraph");
  return { fields, blocks };
}
