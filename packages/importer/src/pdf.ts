import { parseReference } from "@scriptorium/core";
import { firstPageImage } from "./cover.ts";
import { ImportError } from "./error.ts";
import type { HtmlBlock, HtmlDocument, Piece } from "./html.ts";
import { tidy } from "./html.ts";
import { readStrong } from "./strong.ts";

/** Um trecho de texto na página, como o PDF o guarda. */
export interface PdfItem {
  text: string;
  x: number;
  /** Cresce para cima. */
  y: number;
  width: number;
  size: number;
  bold: boolean;
}

export interface PdfPage {
  width: number;
  height: number;
  items: PdfItem[];
}

interface Line {
  page: number;
  x: number;
  y: number;
  end: number;
  size: number;
  bold: boolean;
  /** Negrito que abre a linha. */
  lead: string;
  text: string;
  pieces: Piece[];
}

const ENDED = /[.!?…:][”"’'»)\]]*$/;
/** "A graça (Mateus 1:1-17) ........ 12": o sumário repete os endereços sem dizer nada sobre eles. */
const isContents = ({ lines }: Paragraph) => {
  const leaders = lines.filter(({ text }) => /(?:\.\s?){6,}/.test(text)).length;
  return leaders >= 3 || (leaders > 0 && /(?:\.\s?){6,}\s*\d{1,4}\s*$/.test(lines.at(-1)!.text));
};
/** O tamanho do texto e as margens mudam de um volume para outro: valem as páginas em volta. */
const AROUND = 10;

const raise = (text: string, size: number): Piece => ({ kind: "mark", text, sign: `sup.${size}`, raised: true, href: "", noteref: false });

function toLines({ items }: PdfPage, page: number): Line[] {
  const lines: Line[] = [];
  let line: Line | undefined;
  let leading = true;
  for (const { text: raw, x, y, width, size, bold } of items) {
    // Um sinal que a fonte não explica chega como o caractere zero.
    const text = raw.replaceAll("\0", "");
    const blank = !text.trim();
    // Um número pequeno e erguido fica na linha, mesmo com outra base.
    const same = line && Math.abs(line.y - y) < Math.max(line.size, size) * 0.5 && x > line.x - size;
    if (!same) {
      if (blank) continue;
      lines.push((line = { page, x, y, end: x, size, bold: true, lead: "", text: "", pieces: [] }));
      leading = true;
    }
    const current = line!;
    const raised = !blank && size < current.size * 0.9 && y > current.y + current.size * 0.1 && /^\d{1,3}$/.test(text.trim());
    const space = !raised && current.text && x > current.end + size * 0.15 && !/\s$/.test(current.text) && !/^\s/.test(text) ? " " : "";
    if (!blank) {
      // A linha abre por uma letra de outro tamanho ou pelo número de um versículo, menor e erguido.
      const [, number, rest = ""] = (current.y > y + size * 0.1 && /^\s*(\d{1,3})(\W{0,3})$/.exec(current.text)) || [];
      if (size > current.size * (number ? 1.1 : 1.25) && current.text.trim().length <= (number ? 6 : 3)) {
        if (number) current.pieces = [raise(number, current.size), { kind: "text", text: rest }];
        current.y = y;
        current.size = size;
      }
      current.bold &&= bold;
      leading &&= bold;
      if (leading) current.lead += space + text;
    }
    if (space) current.pieces.push({ kind: "text", text: space });
    current.pieces.push(raised ? raise(text.trim(), size) : { kind: "text", text });
    current.text += space + text;
    current.end = Math.max(current.end, x + width);
  }
  return lines.filter((item) => item.text.trim());
}

const mode = (counts: ReadonlyMap<number, number>) => [...counts].reduce((best, item) => (item[1] > best[1] ? item : best), [0, 0])[0];
const count = (counts: Map<number, number>, key: number, value = 1) => counts.set(key, (counts.get(key) ?? 0) + value);

/** "MATEUS 8:14-22" ou "SALMO 23": o endereço de uma seção, sozinho na linha. */
const isAddress = (text: string) => /^\W*(?:[1-3]\s?)?\p{L}[^\d]{1,25}\d{1,3}(?:\s?[:.]\s?\d|(?:\s?[—–-]\s?\d{1,3})?\W*$)/u.test(text) && parseReference(text) !== null;

/**
 * Cabeçalhos, rodapés e números de página: o mesmo texto, no mesmo lugar, em páginas próximas.
 * Uma seção que sempre abre a página também repete o lugar, mas o seu endereço muda e não está em quase toda página.
 */
function dropMargins(pages: readonly Line[][]): Line[][] {
  const keyOf = (line: Line) => `${Math.round(line.y / 3)} ${line.text.replace(/\d+/g, "#").trim()}`;
  const edges = pages.map((lines) => [...new Set([...lines.slice(0, 2), ...lines.slice(-2)])]);
  const keys = edges.map((lines) => new Set(lines.map(keyOf)));
  const texts = edges.map((lines) => new Set(lines.map(({ text }) => text.trim())));
  return pages.map((lines, i) => {
    const near = keys.slice(Math.max(0, i - 6), i + 7);
    const section = (line: Line, times: number) => times < 6 && isAddress(line.text) && !texts.slice(Math.max(0, i - 2), i + 3).some((set, k) => k !== Math.min(i, 2) && set.has(line.text.trim()));
    const repeated = new Set(edges[i]!.filter((line) => {
      const times = near.filter((set) => set.has(keyOf(line))).length;
      return times >= 3 && !section(line, times);
    }));
    return lines.filter((line) => !repeated.has(line));
  });
}

interface Around {
  body: number;
  /** Onde começam as linhas de cada coluna, e onde terminam. */
  columns: { left: number; right: number }[];
  leading: Map<number, number>;
}

function measure(lines: readonly Line[], width: number): Around {
  const sizes = new Map<number, number>();
  const starts = new Map<number, number>();
  const gaps = new Map<number, Map<number, number>>();
  for (const [i, line] of lines.entries()) {
    count(sizes, line.size, line.text.length);
    count(starts, Math.round(line.x));
    const next = lines[i + 1];
    if (next?.page === line.page && next.size === line.size && next.y < line.y) {
      const own = gaps.get(line.size) ?? new Map<number, number>();
      gaps.set(line.size, count(own, Math.round((line.y - next.y) * 2) / 2));
    }
  }
  const columns: Around["columns"] = [];
  for (const [left, times] of [...starts].sort((a, b) => b[1] - a[1])) {
    if (times < lines.length * 0.12) break;
    // Um recuo não é outra coluna.
    if (columns.every((column) => Math.abs(column.left - left) > width * 0.3)) columns.push({ left, right: 0 });
  }
  if (columns.length === 0) columns.push({ left: mode(starts), right: 0 });
  columns.sort((a, b) => a.left - b.left);
  for (const [i, column] of columns.entries()) {
    const limit = columns[i + 1]?.left ?? Infinity;
    const ends = lines.filter(({ x, end }) => x >= column.left - 3 && x < limit && end < limit).map(({ end }) => end).sort((a, b) => a - b);
    column.right = ends[Math.floor(ends.length * 0.9)] ?? width;
  }
  return { body: mode(sizes), columns, leading: new Map([...gaps].map(([size, own]) => [size, mode(own)])) };
}

interface Paragraph {
  lines: Line[];
  around: Around;
  indented: boolean;
}

const columnOf = ({ columns }: Around, line: Line) => columns.findLast(({ left }) => line.x >= left - 3) ?? columns[0]!;
const isIndented = (around: Around, line: Line) => line.x > columnOf(around, line).left + 8;

/** Se a linha continua o parágrafo aberto. */
function continues({ lines, indented }: Paragraph, line: Line, around: Around): boolean {
  const last = lines.at(-1)!;
  const big = line.size >= around.body * 1.12;
  const near = last.y - line.y <= Math.max((around.leading.get(line.size) ?? 0) * 1.25, line.size * 1.55);
  const turned = last.page !== line.page || line.y > last.y;
  // Uma frase aberta segue numa linha que começa por minúscula, mesmo com outro recuo, outra letra ou outra página.
  if (!big && last.size < around.body * 1.12 && /^\W*\p{Ll}/u.test(line.text) && !ENDED.test(last.text.trim())) return turned || near;
  if (Math.abs(last.size - line.size) > 0.6) return false;
  const column = columnOf(around, last);
  const short = last.end < column.right - (column.right - column.left) * 0.12;
  // Um título pode passar para a página seguinte no meio do endereço: "(Filipenses 1:1-".
  if (big) return turned ? /\([^)]*$/.test(lines.map(({ text }) => text).join(" ")) : last.y - line.y < line.size * 1.6;
  const inside = isIndented(around, line);
  // Só a primeira linha recuada é um parágrafo comum; todas, uma citação.
  if (inside !== indented && !(indented && !inside && lines.length === 1 && !short && last.x - column.left < line.size * 4)) return false;
  if (short && ENDED.test(last.text.trim())) return false;
  if (turned) return !short && !ENDED.test(last.text.trim());
  return near;
}

/** Blocos de texto a partir da posição e do tamanho das letras. A ordem é a que o PDF traz. */
export function layoutPdf(pages: readonly PdfPage[]): HtmlBlock[] {
  const all = dropMargins(pages.map(toLines));
  const paragraphs: Paragraph[] = [];
  /** Quantas vezes cada palavra aparece inteira, para juntar as que a linha partiu. */
  const words = new Set<string>();
  for (const lines of all) for (const { text } of lines) for (const word of text.toLowerCase().match(/[\p{L}-]+/gu) ?? []) words.add(word);

  let open: Paragraph | undefined;
  let around: Around | undefined;
  for (const [page, lines] of all.entries()) {
    if (page % AROUND === 0 || !around) around = measure(all.slice(Math.max(0, page - AROUND), page + 2 * AROUND).flat(), pages[page]!.width);
    for (const line of lines) {
      if (open && continues(open, line, around)) {
        if (open.lines.length === 1) open.indented = isIndented(around, line);
        open.lines.push(line);
      } else paragraphs.push((open = { lines: [line], around, indented: isIndented(around, line) }));
    }
  }

  // Um tamanho comum no livro é de texto, mesmo onde o texto em volta é um pouco menor.
  const used = new Map<number, number>();
  for (const lines of all) for (const { size, text } of lines) count(used, size, text.length);
  const total = [...used.values()].reduce((sum, value) => sum + value, 0);
  const isHeading = ({ lines, around }: Paragraph) => {
    const { size } = lines[0]!;
    const ratio = size / around.body;
    const text = lines.map((line) => line.text).join(" ").trim();
    if (ratio < 1.12 || text.length > 250) return false;
    return ratio >= 1.3 || (used.get(size)! < total * 0.04 && lines.length <= 3 && !/[.;,:]$/.test(text));
  };
  const levels = headingLevels(paragraphs.filter(isHeading).map(({ lines }) => lines[0]!.size));
  return paragraphs.filter((paragraph) => !isContents(paragraph)).map((paragraph) => toBlock(paragraph, isHeading(paragraph) ? levels.get(paragraph.lines[0]!.size)! : null, words));
}

/** Do maior ao menor. Tamanhos raros no alto, como os das capas, contam juntos como o primeiro nível. */
function headingLevels(sizes: readonly number[]): Map<number, number> {
  const counts = new Map<number, number>();
  for (const size of sizes) count(counts, size);
  const levels = new Map<number, number>();
  let level = 1;
  let passed = 0;
  let previous: number | undefined;
  for (const [size, times] of [...counts].sort((a, b) => b[0] - a[0])) {
    if (previous !== undefined && previous - size > 0.6 && passed > sizes.length * 0.015) level = Math.min(level + 1, 5);
    levels.set(size, level);
    passed += times;
    previous = size;
  }
  return levels;
}

function toBlock({ lines, indented }: Paragraph, level: number | null, words: ReadonlySet<string>): HtmlBlock {
  const pieces: Piece[] = [];
  for (const [i, line] of lines.entries()) {
    const before = lines[i - 1]?.text.trimEnd();
    if (before !== undefined) {
      const last = pieces.at(-1);
      const cut = /([\p{L}-]*\p{L})[-‐\u00AD]$/u.exec(before);
      const next = /^\s*(\p{Ll}[\p{L}-]*)/u.exec(line.text)?.[1];
      if (/[\d]\s?[-–]$/.test(before) && /^\s*\d/.test(line.text)) {
        // "8:28-" e "30" são uma referência só.
      } else if (cut && next && last?.kind === "text") {
        const whole = (cut[1]! + next).toLowerCase();
        if (words.has(whole)) last.text = last.text.trimEnd().slice(0, -1);
      } else pieces.push({ kind: "text", text: " " });
    }
    pieces.push(...line.pieces);
  }
  const text = tidy(lines.map((line) => line.text).join(" "));
  const bold = lines.every((line) => line.bold);
  const title = level === null && bold && lines.length <= 2 && text.length <= 120 && !/[.;,:]$/.test(text) && /\p{L}/u.test(text);
  return {
    kind: level !== null || title ? "heading" : indented && !(/\p{Lu}{3}/u.test(text) && !/\p{Ll}{2}/u.test(text)) && (lines.length > 1 || /\)\W*$/.test(text)) ? "quote" : "paragraph",
    level: level ?? (title ? 6 : null),
    style: `p.${lines[0]!.size}`,
    pieces,
    lead: bold ? text : tidy(lines[0]!.lead),
    prefix: "",
    page: lines[0]!.page,
    note: false,
  };
}

/** Fora de um navegador, a pdf.js pede uma classe que só usa para desenhar. */
class Matrix {}

export async function openPdf(name: string, bytes: Uint8Array, onProgress?: (fraction: number) => void): Promise<HtmlDocument> {
  const global = globalThis as { DOMMatrix?: unknown; Path2D?: unknown; pdfjsWorker?: unknown };
  global.DOMMatrix ??= Matrix;
  global.Path2D ??= Matrix;
  // Já estamos em um processo à parte: a pdf.js não precisa abrir outro.
  // @ts-expect-error: a pdf.js não publica os tipos deste arquivo, que só passa adiante.
  global.pdfjsWorker ??= await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
  const { getDocument, OPS, VerbosityLevel } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  // Uma cópia: a pdf.js toma posse dos bytes, que ainda identificam o arquivo. O slice de um Buffer seria outro Buffer, que ela recusa fora do Electron.
  const task = getDocument({ data: new Uint8Array(bytes), verbosity: VerbosityLevel.ERRORS, useWorkerFetch: false, useSystemFonts: false, disableFontFace: true });
  try {
    const document = await task.promise;
    const bold = new Map<string, boolean>();
    const pages: PdfPage[] = [];
    let empty = 0;
    for (let number = 1; number <= document.numPages; number++) {
      const page = await document.getPage(number);
      const { items } = await page.getTextContent();
      const [, , width, height] = page.view as [number, number, number, number];
      const found: PdfItem[] = [];
      for (const item of items) {
        if (!("str" in item) || !item.str) continue;
        const [a, b, c, d, x, y] = item.transform as [number, number, number, number, number, number];
        // Texto de lado é marca d'água ou enfeite.
        if (Math.abs(b) > Math.abs(a)) continue;
        if (!bold.has(item.fontName)) {
          // O nome da fonte só chega junto com o desenho da página; cada fonte é pedida uma vez.
          await page.getOperatorList();
          for (const other of items) if ("str" in other && !bold.has(other.fontName)) bold.set(other.fontName, isBold(page.commonObjs.has(other.fontName) ? page.commonObjs.get(other.fontName) : undefined));
        }
        found.push({ text: item.str, x, y, width: item.width, size: Math.round(Math.hypot(c, d) * 10) / 10, bold: bold.get(item.fontName)! });
      }
      if (found.reduce((sum, { text }) => sum + text.trim().length, 0) < 20) empty++;
      pages.push({ width, height, items: found });
      page.cleanup();
      onProgress?.(number / document.numPages);
    }
    if (empty > pages.length * 0.8) throw new ImportError(`“${name}” parece escaneado: as páginas são imagens, sem texto para ler.`);
    const text = pages.slice(0, 200).flatMap(({ items }) => items.map(({ text }) => text)).join("").replace(/\s/g, "");
    if ((text.match(/[\p{L}\p{N}\p{P}]/gu)?.length ?? 0) < text.length * 0.7) throw new ImportError(`O texto de “${name}” está embaralhado: o PDF não diz que letra é cada desenho.`);
    const strong = readStrong(pages);
    const cover = await firstPageImage(await document.getPage(1), OPS.paintImageXObject).catch(() => undefined);
    const { info } = await document.getMetadata();
    const field = (value: unknown) => (typeof value === "string" ? tidy(value) : "");
    const { Title, Author, Language } = info as Record<string, unknown>;
    // Muitos programas gravam o nome do arquivo de origem como título.
    const title = /\.\w{3,4}$|^(?:microsoft word|untitled|sem título|documento)/i.test(field(Title)) ? "" : field(Title);
    // O Word grava o nome da conta do computador quando ninguém preencheu o autor.
    const author = /^(?:usu[áa]rio|user|admin\w*|owner|windows.*|microsoft.*|pc|cliente?)$/i.test(field(Author)) ? "" : field(Author);
    return { title, author, language: field(Language), blocks: layoutPdf(pages), ...(strong.length > 0 && { strong }), ...(cover && { cover }) };
  } catch (error) {
    if (error instanceof ImportError) throw error;
    const reason = (error as Error).name;
    if (reason === "PasswordException") throw new ImportError(`“${name}” pede uma senha para abrir. Salve uma cópia sem senha e tente de novo.`);
    if (reason === "InvalidPDFException" || reason === "FormatError") throw new ImportError(`Não consegui abrir “${name}”. O arquivo pode estar incompleto.`);
    throw error;
  } finally {
    await task.destroy();
  }
}

const isBold = (font: { bold?: boolean; black?: boolean; name?: string } | undefined) => Boolean(font?.bold || font?.black || /bold|black|heavy|negrit/i.test(font?.name ?? ""));
