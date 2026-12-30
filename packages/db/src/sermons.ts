import type { Bcv } from "@scriptorium/core";
import type { Db } from "./open.ts";

export interface SermonInfo {
  id: string;
  /** Pode estar vazio enquanto a pessoa escreve. */
  title: string;
  /** Null enquanto a passagem não foi escolhida. */
  refStart: Bcv | null;
  refEnd: Bcv | null;
  updatedAt: number;
}

export interface Sermon extends SermonInfo {
  /** O documento do editor, em JSON. */
  body: string;
}

const INFO = "id, title, ref_start AS refStart, ref_end AS refEnd, updated_at AS updatedAt";

/** Do mudado há menos tempo ao mais antigo. */
export function listSermons(user: Db): SermonInfo[] {
  return user.prepare(`SELECT ${INFO} FROM sermons ORDER BY updated_at DESC, rowid DESC`).all() as SermonInfo[];
}

export function getSermon(user: Db, id: string): Sermon | null {
  return (user.prepare(`SELECT ${INFO}, body FROM sermons WHERE id = ?`).get(id) as Sermon | undefined) ?? null;
}

/** Cria ou muda. */
export function saveSermon(user: Db, sermon: Sermon): void {
  user
    .prepare(
      `INSERT INTO sermons (id, title, ref_start, ref_end, body, created_at, updated_at) VALUES (@id, @title, @refStart, @refEnd, @body, @updatedAt, @updatedAt)
       ON CONFLICT (id) DO UPDATE SET title = excluded.title, ref_start = excluded.ref_start, ref_end = excluded.ref_end, body = excluded.body, updated_at = excluded.updated_at`,
    )
    .run(sermon);
}

export function removeSermon(user: Db, id: string): void {
  user.prepare("DELETE FROM sermons WHERE id = ?").run(id);
}
