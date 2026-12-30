import { CONTEXT, locateQuote, type Quote, type TextRange } from "@scriptorium/core";
import type { Highlight } from "@scriptorium/db";

/** Texto de um versículo em uma das traduções. */
export interface VerseText {
  bcv: number;
  text: string;
}

/** Parte selecionada de um versículo. */
export interface Slice extends TextRange {
  bcv: number;
}

export interface Passage extends Quote {
  refStart: number;
  refEnd: number;
}

const LETTER = /[\p{L}\p{N}\p{M}]/u;

/** O trecho selecionado, sem os espaços das pontas e com as palavras inteiras; null se não sobra nada. */
export function toPassage(verses: readonly VerseText[], slices: readonly Slice[]): Passage | null {
  const texts = new Map(verses.map(({ bcv, text }) => [bcv, text]));
  const parts = slices.flatMap(({ bcv, start, end }) => {
    const text = texts.get(bcv) ?? "";
    const part = text.slice(start, end);
    const trimmed = part.trim();
    if (!trimmed) return [];
    let from = start + part.indexOf(trimmed);
    let to = from + trimmed.length;
    // Um arraste impreciso não corta a palavra no meio.
    while (from > 0 && LETTER.test(text[from]!) && LETTER.test(text[from - 1]!)) from--;
    while (to < text.length && LETTER.test(text[to - 1]!) && LETTER.test(text[to]!)) to++;
    return [{ bcv, text, quote: text.slice(from, to), from, to }];
  });
  const first = parts[0];
  const last = parts.at(-1);
  if (!first || !last) return null;
  return {
    refStart: first.bcv,
    refEnd: last.bcv,
    quote: parts.map(({ quote }) => quote).join("\n"),
    before: first.text.slice(Math.max(0, first.from - CONTEXT), first.from),
    after: last.text.slice(last.to, last.to + CONTEXT),
  };
}

/** Onde o trecho cai neste versículo. */
export function rangeIn({ bcv, text }: VerseText, { refStart, refEnd, quote, before, after }: Passage): TextRange | null {
  if (bcv < refStart || bcv > refEnd) return null;
  if (bcv > refStart && bcv < refEnd) return { start: 0, end: text.length };
  const parts = quote.split("\n");
  return bcv === refStart
    ? locateQuote(text, { quote: parts[0]!, before, after: bcv === refEnd ? after : "" })
    : locateQuote(text, { quote: parts.at(-1)!, before: "", after });
}

export interface Piece {
  text: string;
  highlight?: Highlight;
}

/** Divide o texto entre o que está grifado e o que não está. Onde dois grifos se cruzam, o menor fica por cima. */
export function paint(verse: VerseText, highlights: readonly Highlight[]): Piece[] {
  const found = highlights.flatMap((highlight) => {
    const range = rangeIn(verse, highlight);
    return range ? [{ highlight, ...range }] : [];
  });
  if (found.length === 0) return [{ text: verse.text }];
  found.sort((a, b) => b.highlight.quote.length - a.highlight.quote.length);
  const edges = [...new Set([0, verse.text.length, ...found.flatMap(({ start, end }) => [start, end])])].sort((a, b) => a - b);
  const pieces: Piece[] = [];
  for (const [i, end] of edges.entries()) {
    if (i === 0) continue;
    const start = edges[i - 1]!;
    const highlight = found.findLast((item) => item.start <= start && item.end >= end)?.highlight;
    const last = pieces.at(-1);
    if (last && last.highlight === highlight) last.text += verse.text.slice(start, end);
    else pieces.push({ text: verse.text.slice(start, end), ...(highlight && { highlight }) });
  }
  return pieces;
}

function covers(verses: readonly VerseText[], outer: Passage, inner: Passage): boolean {
  let any = false;
  for (const verse of verses) {
    const range = rangeIn(verse, inner);
    if (!range) continue;
    const around = rangeIn(verse, outer);
    if (!around || around.start > range.start || around.end < range.end) return false;
    any = true;
  }
  return any;
}

/** O que um grifo novo encontra: o mesmo trecho, que só troca de cor, e os que ficam inteiros embaixo dele. Os que têm nota nunca somem. */
export function meet(verses: readonly VerseText[], highlights: readonly Highlight[], passage: Passage): { same: Highlight | undefined; covered: string[] } {
  const under = highlights.filter((item) => covers(verses, passage, item));
  const same = under.findLast((item) => covers(verses, item, passage));
  return { same, covered: under.filter((item) => item !== same && !item.note).map(({ id }) => id) };
}

/** O grifo de que é este clique. Numa palavra com número Strong, só o segundo: o primeiro a abre no estudo. */
export function clickedHighlight(target: Element): HTMLElement | null {
  const word = target.closest<HTMLElement>(".strong");
  return word && !word.dataset["chosen"] ? null : target.closest<HTMLElement>("mark[data-highlight]");
}
