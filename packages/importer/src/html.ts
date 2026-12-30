import { normalizeText } from "@scriptorium/core";
import { parseDocument } from "htmlparser2";
import type { MarkdownDocument, TextBlock } from "./markdown.ts";
import type { StrongEntry } from "./strong.ts";

/** Um pedaço de um bloco, na ordem do texto. */
export type Piece =
  | { kind: "text"; text: string }
  /** <br>: espaço num material, linha nova numa Bíblia em texto corrido. */
  | { kind: "break" }
  | { kind: "cell" }
  | Mark;

/** Um número que é tudo o que um elemento traz: versículo, capítulo ou chamada de nota. */
export interface Mark {
  kind: "mark";
  text: string;
  /** O elemento e a classe que o cercam: cada edição marca os versículos sempre do mesmo jeito. */
  sign: string;
  raised: boolean;
  /** Endereço completo, quando é um link. */
  href: string;
  /** Chamada de nota declarada como tal no arquivo. */
  noteref: boolean;
  /** Preenchido quando o link leva a uma nota do próprio arquivo. */
  note?: HtmlBlock[];
}

export interface HtmlBlock {
  kind: TextBlock["kind"];
  level: number | null;
  /** Elemento e classe do bloco. */
  style: string;
  pieces: Piece[];
  /** Negrito que abre o bloco. */
  lead: string;
  /** Número de um item de lista, como "3. ". */
  prefix: string;
  /** Arquivo de origem dentro do EPUB. */
  page: number;
  note: boolean;
}

/** O ponto comum de EPUB, DOCX e HTML. */
export interface HtmlDocument {
  title: string;
  author: string;
  language: string;
  blocks: HtmlBlock[];
  /** A imagem da capa, em PNG ou JPEG. */
  cover?: Uint8Array;
  /** Só em um dicionário Strong. */
  strong?: StrongEntry[];
}

export interface HtmlPage {
  /** Caminho dentro do arquivo, para os links entre páginas. */
  path: string;
  html: string;
}

type Node = ReturnType<typeof parseDocument>["children"][number];
type Element = Extract<Node, { attribs: unknown }>;

const isElement = (node: Node): node is Element => "attribs" in node;

const SKIPPED = new Set(["script", "style", "head", "nav", "svg", "math", "template", "noscript", "iframe", "object", "audio", "video", "rt", "rp", "select", "button"]);
const BLOCKS = new Set(
  "address article aside blockquote body caption center dd details dialog div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr html li main ol p pre section summary table tbody tfoot thead tr ul".split(" "),
);
/** Muitas edições não usam h1–h6: o título é um parágrafo com uma classe própria. */
const TITLE_STYLE = /(?:^|[-_. \d])(?:sub)?(?:t[ií]tulo|titulo|title|head(?:ing|er)?|chap(?:ter)?[-_]?(?:title|head|num)|cap[ií]tulo)/i;
const NOTE_STYLE = /note|nota|rodap[eé]|\bfn/i;
/** "16", "2-3", "16.", "[4]", "*" ou "[ ak ]". */
const LABEL = /^(?:[[(]?(?:\d{1,3}(?:\s?[-–—]\s?\d{1,3})?[.:]?|[a-z]|[*†‡]{1,3})[\])]?|\[\s*(?:[a-z]{1,8}|\d{1,3})\s*\])$/i;

export const tidy = (text: string) => normalizeText(text).replace(/\u00AD/g, "").replace(/\s+/g, " ").trim();

function contentOf(node: Node): string {
  if ("data" in node) return node.type === "text" ? node.data : "";
  if (isElement(node)) {
    if (SKIPPED.has(node.name)) return "";
    if (node.name === "br") return " ";
  }
  return "children" in node ? (node.children as Node[]).map(contentOf).join("") : "";
}

export const plainText = ({ pieces }: HtmlBlock) => tidy(pieces.map((piece) => ("text" in piece ? piece.text : " ")).join(""));

function resolve(path: string, href: string): string {
  if (/^[a-z][a-z\d+.-]*:/i.test(href)) return "";
  const url = new URL(href, `file:///${path.split("/").map(encodeURIComponent).join("/")}`);
  try {
    return decodeURIComponent(url.pathname.slice(1) + url.hash);
  } catch {
    return "";
  }
}

/** "Sumário · Capítulos · Romanos 9", tudo links para outras páginas do arquivo: serve para navegar, não é texto. */
function isNavigation(node: Element): boolean {
  const links = (node.children as Node[]).filter((child) => contentOf(child).trim());
  return links.length > 0 && links.every((child) => isElement(child) && child.name === "a" && /^(?![a-z][a-z\d+.-]*:)[^#]+\.x?html?$/i.test(child.attribs["href"] ?? "") && !/\d\s?[:.]\s?\d/.test(contentOf(child)));
}
/** Uma lista em que cada item é só um link para outra página, com ou sem listas dentro: é um índice, mesmo sem dizer. */
function isIndex(node: Element): boolean {
  const items = (node.children as Node[]).filter((child) => contentOf(child).trim());
  return /^[ou]l$/.test(node.name) && items.length > 2 && items.every((item) => {
    if (!isElement(item) || item.name !== "li") return false;
    const inner = (item.children as Node[]).filter((child) => !(isElement(child) && /^[ou]l$/.test(child.name)));
    return isNavigation({ ...item, children: inner } as unknown as Element);
  });
}
const hasIndex = (nodes: readonly Node[]): boolean => nodes.some((node) => isElement(node) && (isIndex(node) || hasIndex(node.children as Node[])));

/** O título de um índice de capítulos, que sem os links não apresenta nada. */
const INDEX_TITLE = /^(?:cap[ií]tulos|sum[áa]rio|[íi]ndice|chapters|contents)$/i;

const COVER_TITLE = /^(?:capa|cover|folha de rosto|title page|sum[áa]rio|contents)$/i;

interface Inline {
  href: string;
  raised: boolean;
  noteref: boolean;
}

/** Lê as páginas na ordem dada. Não decide ainda o que é versículo. */
export function readHtml(pages: readonly HtmlPage[]): HtmlBlock[] {
  const blocks: HtmlBlock[] = [];
  /** Os blocos que cada id cobre, para achar o texto das notas. */
  const places = new Map<string, { from: number; to: number }>();

  for (const [page, { path, html }] of pages.entries()) {
    const nodes = parseDocument(html, { recognizeSelfClosing: true }).children as Node[];
    const indexed = hasIndex(nodes);
    let pieces: Piece[] = [];
    let lead = "";
    let prefix = "";
    let context = { kind: "paragraph" as TextBlock["kind"], level: null as number | null, style: "" };

    const flush = () => {
      const block: HtmlBlock = { ...context, pieces, lead, prefix, page, note: false };
      pieces = [];
      lead = "";
      const text = plainText(block);
      if (!text) return;
      // "1 2 3 4 5", cada um com seu link: é o índice dos capítulos.
      if (/^\d+(?: \d+){2,}$/.test(text) && block.pieces.every((piece) => (piece.kind === "mark" ? piece.href : piece.kind !== "text" || !piece.text.trim()))) return;
      prefix = "";
      if (block.kind === "paragraph" && text.length <= 150 && !/[.;,]$/.test(text) && TITLE_STYLE.test(block.style.replace(/^\w+/, ""))) {
        block.kind = "heading";
        block.level = /sub/i.test(block.style) ? 5 : 4;
      }
      blocks.push(block);
    };

    const inline = (node: Element, from: Inline) => {
      const { name, attribs } = node;
      const role = `${attribs["epub:type"] ?? ""} ${attribs["role"] ?? ""}`;
      const next: Inline = {
        href: name === "a" && attribs["href"] ? resolve(path, attribs["href"]) : from.href,
        raised: from.raised || name === "sup" || (name === "a" && NOTE_STYLE.test(attribs["class"] ?? "")),
        noteref: from.noteref || /noteref/.test(role),
      };
      const content = contentOf(node);
      const text = content.trim();
      if (LABEL.test(text)) {
        let sign = "";
        let inner: Element | undefined = node;
        for (let depth = 0; inner && depth < 4; depth++) {
          sign += ` ${inner.name}.${inner.attribs["class"] ?? ""}`;
          if (inner.name === "sup" || (inner.name === "a" && NOTE_STYLE.test(inner.attribs["class"] ?? ""))) next.raised = true;
          if (inner.name === "a" && inner.attribs["href"]) next.href = resolve(path, inner.attribs["href"]);
          if (/noteref/.test(inner.attribs["epub:type"] ?? "")) next.noteref = true;
          inner = (inner.children as Node[]).find((child): child is Element => isElement(child) && contentOf(child).trim() === text);
        }
        if (/\d/.test(text) || next.href) {
          if (/^\s/.test(content)) pieces.push({ kind: "text", text: " " });
          const before = pieces.at(-1);
          // Um "18" às vezes vem partido em dois elementos, "1" e "8".
          if (before?.kind === "mark" && before.sign === sign.trim() && next.raised && !next.href && !before.href && /^\d+$/.test(before.text) && /^\d$/.test(text)) before.text += text;
          else pieces.push({ kind: "mark", text, sign: sign.trim(), ...next });
          if (/\s$/.test(content)) pieces.push({ kind: "text", text: " " });
          // O id de dentro também pode ser procurado por um link.
          return;
        }
      }
      // Setas e bolinhas de navegação não são texto.
      if (next.href && !/[\p{L}\p{N}]/u.test(text)) return;
      if (/^(?:b|strong)$/.test(name) && !lead && pieces.every((piece) => piece.kind === "text" && !piece.text.trim())) lead = tidy(content);
      visit(node.children as Node[], next);
    };

    const visit = (nodes: readonly Node[], from: Inline) => {
      for (const node of nodes) {
        if (!isElement(node)) {
          if (node.type !== "text" || !("data" in node)) continue;
          const lines = context.style.startsWith("pre") ? node.data.split("\n") : [node.data];
          lines.forEach((text, i) => {
            if (i > 0) pieces.push({ kind: "break" });
            pieces.push({ kind: "text", text });
          });
          continue;
        }
        const { name, attribs } = node;
        if (SKIPPED.has(name) || "hidden" in attribs) continue;
        if (name === "br") {
          // Duas quebras seguidas são um parágrafo novo.
          if (pieces.at(-1)?.kind === "break") flush();
          else pieces.push({ kind: "break" });
          continue;
        }
        const block = BLOCKS.has(name);
        if (block) flush();
        const start = blocks.length;
        if (block && (isIndex(node) || isNavigation(node))) {
          const above = blocks.at(-1);
          const titled = above?.kind === "heading" && above.page === page && INDEX_TITLE.test(plainText(above));
          // Um link sozinho num parágrafo pode ser parte do texto; ao lado de um índice, não.
          if (titled || indexed || (node.children as Node[]).filter(isElement).length > 1) {
            if (titled) blocks.pop();
            continue;
          }
        }
        if (block) {
          const outer = context;
          const heading = /^h([1-6])$/.exec(name);
          context = {
            style: `${name}.${attribs["class"] ?? ""}`,
            level: heading ? Number(heading[1]) : outer.level,
            kind: heading ? "heading" : name === "blockquote" ? "quote" : name === "li" ? "list-item" : outer.kind,
          };
          if (name === "li" && node.parent && isElement(node.parent as Node) && (node.parent as Element).name === "ol") {
            const list = node.parent as Element;
            const own = (item: Element, name: string) => (/^\d+$/.test(item.attribs[name] ?? "") ? Number(item.attribs[name]) : undefined);
            let number = (own(list, "start") ?? 1) - 1;
            for (const item of list.children as Node[]) {
              if (!isElement(item) || item.name !== "li") continue;
              number = own(item, "value") ?? number + 1;
              if (item === node) break;
            }
            // Há arquivos que também escrevem o número no texto: "1. A lei".
            if (!contentOf(node).replace(/\s+/g, " ").trimStart().startsWith(`${number}. `)) prefix = `${number}. `;
          }
          // Um título sem texto, às vezes com o nome só no atributo, serve de marca para o índice do arquivo.
          const named = heading && !contentOf(node).trim() ? tidy(attribs["title"] ?? "") : "";
          if (/\p{L}/u.test(named) && !COVER_TITLE.test(named)) pieces.push({ kind: "text", text: named });
          visit(node.children as Node[], from);
          flush();
          context = outer;
        } else {
          if ((name === "td" || name === "th") && pieces.length > 0) pieces.push({ kind: "cell" });
          inline(node, from);
        }
        const keep = (id: string | undefined) => {
          if (id) places.set(`${path}#${id}`, { from: start, to: Math.max(blocks.length, start + 1) });
        };
        keep(attribs["id"] ?? (name === "a" ? attribs["name"] : undefined));
        if (!block && LABEL.test(contentOf(node).trim())) {
          for (let inner = (node.children as Node[]).find(isElement); inner; inner = (inner.children as Node[]).find(isElement)) keep(inner.attribs["id"]);
        }
      }
    };

    visit(nodes, { href: "", raised: false, noteref: false });
    flush();
  }

  findNotes(blocks, places);
  return blocks;
}

const digits = (text: string) => text.replace(/[^\p{L}\p{N}*†‡]/gu, "");

/** "1 • 2 • 3": uma linha só de números com link é um índice, e não uma nota nem quem chama uma. */
export function isLinkList({ pieces }: HtmlBlock): boolean {
  const links = pieces.filter((piece) => piece.kind === "mark" && piece.href);
  return links.length > 1 && links.every((piece) => "text" in piece && /^\d{1,3}$/.test(piece.text)) && !pieces.some((piece) => piece.kind === "text" && /\p{L}/u.test(piece.text));
}

function findNotes(blocks: readonly HtmlBlock[], places: ReadonlyMap<string, { from: number; to: number }>): void {
  const opening = ({ pieces }: HtmlBlock) => pieces.find((piece) => !("text" in piece) || piece.text.trim());
  /** A nota começa com um link que volta a este bloco: não há dúvida do que ela é. */
  const returns = (note: HtmlBlock | undefined, i: number) => {
    const back = note && opening(note);
    const place = back?.kind === "mark" ? places.get(back.href) : undefined;
    return place !== undefined && i >= place.from && i < place.to;
  };
  for (const [i, { pieces }] of blocks.entries()) {
    if (isLinkList(blocks[i]!)) continue;
    const first = opening(blocks[i]!);
    for (const piece of pieces) {
      if (piece.kind !== "mark" || !piece.href) continue;
      const mutual = returns(blocks[places.get(piece.href)?.from ?? -1], i);
      if (!piece.raised && !piece.noteref && !mutual) continue;
      // O número que abre a própria nota leva de volta ao texto.
      if (piece === first && !piece.noteref) continue;
      const place = places.get(piece.href);
      if (!place || (i >= place.from && i < place.to) || place.to - place.from > 10) continue;
      const target = blocks.slice(place.from, place.to);
      const [start] = target;
      if (!start || start.kind === "heading" || isLinkList(start)) continue;
      const label = digits(piece.text);
      // Uma editora pode trocar as letras; os links que vão e voltam bastam.
      if (!mutual && !piece.noteref && !start.prefix && !digits(plainText(start).slice(0, 12)).toLowerCase().startsWith(label.toLowerCase())) continue;
      piece.note = target;
      for (const block of target) block.note = true;
    }
  }
}

const RAISED: Record<string, string> = { "-": "⁻", "–": "⁻", "—": "⁻" };
const raise = (text: string) => text.replace(/[-–—]/g, (sign) => RAISED[sign]!).replace(/\d/g, (digit) => "⁰¹²³⁴⁵⁶⁷⁸⁹"[Number(digit)]!);

const RANGE = "\\d{1,3}(?:\\s?[-–—,]\\s?\\d{1,3})*";
/** "Versículos 26–28Os Privilégios" ou "Romanos 8:1-9A Vida": a faixa e o título vinham em elementos vizinhos. */
const GLUED = [
  new RegExp(`^((?:[Vv]ers[íi]culos?|VERS[ÍI]CULOS?|[Vv]erses?|VERSES?|[Vv]{1,2}\\.|[Cc]ap[íi]tulo|CAP[ÍI]TULO|[Cc]hapter|CHAPTER)\\s*${RANGE})(?=\\p{Lu})`, "u"),
  /^((?:[1-3]?\s?\p{L}+\.?\s+)?\d{1,3}[:.]\d{1,3}(?:\s?[-–—]\s?\d{1,3}(?::\d{1,3})?)?)(?=\p{Lu}\p{Ll}*\s)/u,
];
/** "Versículos 169–17022. Tau": o título também começa com um número. */
const GLUED_NUMBER = /^(\p{L}+ (\d{1,3})[-–—])(\d{2,5})(\.\s?\p{Lu}.*)$/u;
function unglue(title: string): string {
  const match = GLUED_NUMBER.exec(title);
  if (match) {
    const [, start, from, run, rest] = match as unknown as [string, string, string, string, string];
    // O menor fim que não vem antes do começo: "9–162" é 9–16 e 2.
    for (let i = 1; i < run.length; i++) if (Number(run.slice(0, i)) > Number(from)) return `${start}${run.slice(0, i)} — ${run.slice(i)}${rest}`;
  }
  return GLUED.reduce((text, pattern) => text.replace(pattern, "$1 — "), title);
}

const SPECIAL = /[.*+?^${}()|[\]\\]/g;
/** O texto da nota que uma chamada abre, sem repetir o rótulo dela. */
export function noteText({ text, note }: Mark): string {
  const label = digits(text).replace(SPECIAL, "\\$&");
  const own = new RegExp(`^[\\[(]?\\s*${label}(?![\\p{L}\\p{N}])\\s*[\\])]?[.:]?\\s*`, "iu");
  return tidy((note ?? []).map(plainText).join(" ")).replace(/\s*↑$/, "").replace(own, "");
}

/** Um material, na mesma forma do Markdown: o caminho daí em diante é um só. */
export function toMaterial({ title, author, language, blocks }: HtmlDocument): MarkdownDocument {
  const result: TextBlock[] = [];
  for (const block of blocks) {
    if (block.note) continue;
    const notes: TextBlock[] = [];
    let text = "";
    for (const [i, piece] of block.pieces.entries()) {
      if (piece.kind === "break") text += " ";
      else if (piece.kind === "cell") text += " | ";
      else if (piece.kind === "text") text += piece.text;
      else if (piece.note) {
        const label = digits(piece.text);
        text += `[${label}]`;
        notes.push({ kind: "paragraph", level: null, text: `[${label}] ${noteText(piece)}`, lead: "" });
      } else if (!piece.raised) text += piece.text;
      else {
        // "bem.²⁹Porque" é um versículo citado; "graça³," é uma chamada sem nota: colada, viraria "8:283".
        const next = block.pieces[i + 1];
        const verse = /^$|\s$/.test(text) || (next?.kind === "text" && /^\s?\p{L}/u.test(next.text) && !/[\p{L}\p{N}]$/u.test(text));
        text += verse ? ` ${piece.text} ` : raise(piece.text);
      }
    }
    const whole = tidy(text);
    const content = block.kind === "heading" || whole.length <= 150 ? unglue(whole) : whole;
    if (content) result.push({ kind: block.kind, level: block.level, text: block.prefix + content, lead: block.lead, ...(block.page !== undefined && { page: block.page }) }, ...notes);
  }
  const fields = Object.fromEntries(Object.entries({ title, author, language }).filter(([, value]) => value));
  return { fields, blocks: result };
}
