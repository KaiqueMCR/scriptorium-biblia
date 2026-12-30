import { decodeBcv } from "@scriptorium/core";
import type { Rendering, WordUse } from "@scriptorium/db";

/** "Ama" no começo da frase é a mesma forma que "ama". */
const sameForm = (text: string) => text.toLowerCase();

/** As formas em que a palavra aparece, da mais usada à menos. */
export function formsOf(uses: readonly WordUse[]): Rendering[] {
  const forms = new Map<string, Map<string, number>>();
  for (const { text } of uses) {
    const spellings = forms.get(sameForm(text)) ?? new Map<string, number>();
    forms.set(sameForm(text), spellings.set(text, (spellings.get(text) ?? 0) + 1));
  }
  return [...forms.values()]
    .map((spellings) => ({
      // A grafia mais usada diz como escrever.
      text: [...spellings].reduce((best, item) => (item[1] > best[1] ? item : best))[0],
      total: [...spellings.values()].reduce((sum, count) => sum + count, 0),
    }))
    .sort((a, b) => b.total - a.total);
}

export const withForm = (uses: readonly WordUse[], form: string | null) => uses.filter(({ text }) => form === null || sameForm(text) === sameForm(form));

/** Quantas vezes em cada livro, do que mais usa a palavra ao que menos usa. */
export function booksOf(uses: readonly WordUse[]): { book: number; total: number }[] {
  const totals = new Map<number, number>();
  for (const { bcv } of uses) {
    const { book } = decodeBcv(bcv);
    totals.set(book, (totals.get(book) ?? 0) + 1);
  }
  return [...totals].map(([book, total]) => ({ book, total })).sort((a, b) => b.total - a.total || a.book - b.book);
}

/** O lugar de um versículo entre os que têm a palavra; position é 0 quando ele não está entre eles. */
export function placeAmong(uses: readonly WordUse[], bcv: number) {
  const verses = [...new Set(uses.map((use) => use.bcv))].sort((a, b) => a - b);
  return {
    position: verses.indexOf(bcv) + 1,
    total: verses.length,
    previous: verses.findLast((verse) => verse < bcv),
    next: verses.find((verse) => verse > bcv),
  };
}
