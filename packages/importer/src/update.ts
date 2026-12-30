import { type Bcv, CONTEXT, locateQuote } from "@scriptorium/core";
import type { Db, Highlight, VerseCorrector } from "@scriptorium/db";
import { type CatalogItem, isOutdated } from "./catalog.ts";
import { installItem } from "./install.ts";

/** Onde o trecho ficou no texto corrigido: o que não mudou, no começo e no fim do versículo, serve de régua. */
function follow(old: string, now: string, start: number, end: number): [number, number] {
  let head = 0;
  while (head < Math.min(old.length, now.length) && old[head] === now[head]) head++;
  let tail = 0;
  while (tail < Math.min(old.length, now.length) - head && old.at(-1 - tail) === now.at(-1 - tail)) tail++;
  const place = (at: number, inside: number) => (at <= head ? at : at >= old.length - tail ? at + now.length - old.length : inside);
  return [place(start, head), place(end, now.length - tail)];
}

/** O mesmo grifo, com as palavras do texto novo; null se nada mudou nele ou se já não era achado. */
export function moveHighlight(item: Highlight, old: readonly string[], now: readonly string[]): Highlight | null {
  const lines = item.quote.split("\n");
  if (lines.length !== old.length || old.length !== now.length) return null;
  let { before, after } = item;
  const moved: string[] = [];
  for (const [i, quote] of lines.entries()) {
    const range = locateQuote(old[i]!, { quote, before: i === 0 ? item.before : "", after: i === lines.length - 1 ? item.after : "" });
    if (!range) return null;
    const [start, end] = follow(old[i]!, now[i]!, range.start, range.end);
    if (start >= end) return null;
    moved.push(now[i]!.slice(start, end));
    if (i === 0) before = now[i]!.slice(Math.max(0, start - CONTEXT), start);
    if (i === lines.length - 1) after = now[i]!.slice(end, end + CONTEXT);
  }
  const quote = moved.join("\n");
  return quote === item.quote ? null : { ...item, quote, before, after };
}

/**
 * Troca a obra que vem com o app pela versão corrigida. Os grifos da pessoa seguem o texto novo:
 * save os grava antes de a troca valer, para uma queda no meio não deixar um sem o outro.
 */
export function updateItem(library: Db, item: CatalogItem, files: readonly Uint8Array[], highlights: readonly Highlight[], save: (moved: Highlight[]) => void, corrector?: VerseCorrector): boolean {
  return library.transaction(() => {
    // Removida enquanto esperava a vez.
    if (!isOutdated(library, item)) return false;
    const read = library.prepare(
      "SELECT text FROM verses JOIN resources ON resources.id = resource_id WHERE key = ? AND bcv BETWEEN ? AND ? ORDER BY bcv",
    ).pluck();
    const texts = (from: Bcv, to: Bcv) => read.all(item.key, from, to) as string[];
    const before = highlights.filter(({ work }) => work === item.key).map((highlight) => ({ highlight, old: texts(highlight.refStart, highlight.refEnd) }));
    installItem(library, item, files, corrector);
    const moved = before.flatMap(({ highlight, old }) => moveHighlight(highlight, old, texts(highlight.refStart, highlight.refEnd)) ?? []);
    if (moved.length > 0) save(moved);
    return true;
  }).immediate();
}
