import { type Bcv, decodeBcv } from "@scriptorium/core";
import type { ChapterVerse, NumberedWord, VerseNote } from "@scriptorium/db";

export interface Cell {
  text: string;
  /** Preenchido quando a obra imprime o texto em outro endereço, como "14:24". */
  printedAt: string;
  /** As notas da edição chamadas neste texto. */
  notes?: VerseNote[];
  /** As palavras com número Strong. */
  words?: NumberedWord[];
}

export interface Row {
  bcv: Bcv;
  verse: number;
  /** Uma célula por coluna; null quando a obra não traz o versículo. */
  cells: (Cell | null)[];
  /** Colunas cuja obra une este versículo a um anterior: onde o texto está, como "2". */
  joined?: Record<number, string>;
}

/** Uma linha por versículo canônico, com as traduções lado a lado. */
export function toRows(verses: readonly ChapterVerse[], columnIds: readonly number[]): Row[] {
  const rows = new Map<Bcv, Row>();
  /** Onde cada texto apareceu: o que une versículos vem uma vez para cada um, e é mostrado só no primeiro. */
  const shown = new Map<string, { row: Row; cell: Cell }>();
  for (const { resourceId, bcv, sourceBcv, text, notes, words } of verses) {
    const column = columnIds.indexOf(resourceId);
    if (column < 0) continue;
    let row = rows.get(bcv);
    if (!row) rows.set(bcv, (row = { bcv, verse: decodeBcv(bcv).verse, cells: columnIds.map(() => null) }));
    const source = decodeBcv(sourceBcv);
    const printed = sourceBcv === bcv ? "" : `${source.chapter}:${source.verse}`;
    const before = shown.get(`${column} ${sourceBcv}`);
    if (before) {
      if (before.row === row) continue;
      (row.joined ??= {})[column] = String(before.row.verse);
      if (before.row.bcv === sourceBcv) before.cell.printedAt = `${source.chapter}:${source.verse}–${row.verse}`;
      continue;
    }
    const cell = row.cells[column];
    const own = notes && cell ? notes.map((note) => ({ ...note, at: note.at + cell.text.length + 1 })) : notes;
    const called = [...(cell?.notes ?? []), ...(own ?? [])];
    const moved = words && cell ? words.map((word) => ({ ...word, start: word.start + cell.text.length + 1, end: word.end + cell.text.length + 1 })) : words;
    const numbered = [...(cell?.words ?? []), ...(moved ?? [])];
    row.cells[column] = {
      text: cell ? `${cell.text} ${text}` : text,
      printedAt: cell ? [cell.printedAt, printed].filter(Boolean).join(", ") : printed,
      ...(called.length > 0 && { notes: called }),
      ...(numbered.length > 0 && { words: numbered }),
    };
    shown.set(`${column} ${sourceBcv}`, { row, cell: row.cells[column] });
  }
  return [...rows.values()].sort((a, b) => a.bcv - b.bcv);
}
