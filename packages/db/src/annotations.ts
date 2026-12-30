import { randomUUID } from "node:crypto";
import type { Bcv } from "@scriptorium/core";
import type { Db } from "./open.ts";

/** O que a pessoa pôs em um versículo. */
export interface Annotation {
  bcv: Bcv;
  marked: boolean;
  /** Vazio quando não há nota. */
  note: string;
}

export function listAnnotations(user: Db): Annotation[] {
  return (
    user
      .prepare(
        `SELECT ref_start AS bcv, max(kind = 'bookmark') AS marked, COALESCE(max(CASE kind WHEN 'note' THEN body END), '') AS note
         FROM annotations WHERE kind IN ('note', 'bookmark') AND ref_start = ref_end GROUP BY ref_start ORDER BY ref_start`,
      )
      .all() as { bcv: Bcv; marked: number; note: string }[]
  ).map((row) => ({ ...row, marked: row.marked === 1 }));
}

function put(user: Db, kind: "note" | "bookmark", bcv: Bcv, body: string | null): void {
  user.transaction(() => {
    const id = user.prepare("SELECT id FROM annotations WHERE kind = ? AND ref_start = ? AND ref_end = ?").pluck().get(kind, bcv, bcv);
    if (body === null) user.prepare("DELETE FROM annotations WHERE id = ?").run(id ?? "");
    else if (id !== undefined) user.prepare("UPDATE annotations SET body = ?, updated_at = ? WHERE id = ?").run(body, Date.now(), id);
    else {
      user
        .prepare("INSERT INTO annotations (id, kind, ref_start, ref_end, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .run(randomUUID(), kind, bcv, bcv, body, Date.now(), Date.now());
    }
  }).immediate();
}

/** Uma nota por versículo; texto vazio apaga. */
export function saveNote(user: Db, bcv: Bcv, body: string): void {
  put(user, "note", bcv, body.trim() ? body : null);
}

export function setMarked(user: Db, bcv: Bcv, marked: boolean): void {
  put(user, "bookmark", bcv, marked ? "" : null);
}
