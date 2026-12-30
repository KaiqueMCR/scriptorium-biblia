import type { Bcv, Quote } from "@scriptorium/core";
import type { Db } from "./open.ts";

/** Um trecho grifado em uma tradução. As palavras, e não a posição, dizem onde ele está. */
export interface Highlight extends Quote {
  id: string;
  /** Chave da obra: sobrevive a uma reimportação. */
  work: string;
  refStart: Bcv;
  /** Igual a refStart quando o trecho cabe em um versículo; senão, quote traz um versículo por linha. */
  refEnd: Bcv;
  color: string;
  /** Vazio quando não há nota. */
  note: string;
}

export function listHighlights(user: Db): Highlight[] {
  return user
    .prepare(
      `SELECT id, resource_hash AS work, ref_start AS refStart, ref_end AS refEnd, quote,
              COALESCE(quote_before, '') AS before, COALESCE(quote_after, '') AS after, color, body AS note
       FROM annotations WHERE kind = 'highlight' ORDER BY ref_start, created_at, rowid`,
    )
    .all() as Highlight[];
}

/** Cria ou muda um grifo e, na mesma gravação, tira os que ele cobriu. */
export function saveHighlight(user: Db, { note, ...item }: Highlight, covered: readonly string[] = []): void {
  user.transaction(() => {
    for (const id of covered) removeHighlight(user, id);
    user
      .prepare(
        `INSERT INTO annotations (id, kind, resource_hash, ref_start, ref_end, quote, quote_before, quote_after, color, body, created_at, updated_at)
         VALUES (@id, 'highlight', @work, @refStart, @refEnd, @quote, @before, @after, @color, @note, @now, @now)
         ON CONFLICT (id) DO UPDATE SET color = excluded.color, body = excluded.body, updated_at = excluded.updated_at`,
      )
      .run({ ...item, note: note.trim() ? note : "", now: Date.now() });
  }).immediate();
}

/** O texto da obra mudou: os grifos passam a lembrar as palavras novas. */
export function moveHighlights(user: Db, items: readonly Highlight[]): void {
  const move = user.prepare("UPDATE annotations SET ref_start = @refStart, ref_end = @refEnd, quote = @quote, quote_before = @before, quote_after = @after WHERE kind = 'highlight' AND id = @id");
  user.transaction(() => items.forEach(({ id, refStart, refEnd, quote, before, after }) => move.run({ id, refStart, refEnd, quote, before, after }))).immediate();
}

export function removeHighlight(user: Db, id: string): void {
  user.prepare("DELETE FROM annotations WHERE kind = 'highlight' AND id = ?").run(id);
}
