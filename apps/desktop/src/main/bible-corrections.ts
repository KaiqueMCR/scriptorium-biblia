import { type Bcv, chapterRange, decodeBcv } from "@scriptorium/core";
import { correctedVerses, correctVerses, type Db, listResources, listVerseCorrections, TakenError, undoVerses, type VerseText } from "@scriptorium/db";
import type { BibleChapter } from "../shared/api.ts";

/** Um capítulo como a Bíblia o numera, com o que a pessoa mudou nela. common: o endereço pedido é o da leitura, igual em todas as traduções. */
export function readBibleChapter(library: Db, user: Db, id: number, bcv: Bcv, common: boolean): BibleChapter {
  const key = listResources(library).find((item) => item.id === id && item.kind === "bible")?.key;
  if (!key) throw new Error("A Bíblia não está mais na biblioteca.");
  const own = common ? (library.prepare("SELECT source_bcv FROM verse_map WHERE resource_id = ? AND canonical_bcv = ? ORDER BY 1").pluck().get(id, bcv) as Bcv | undefined) : undefined;
  const at = own ?? bcv;
  const { book, chapter } = decodeBcv(at);
  const { start, end } = chapterRange(book, chapter);
  const saved = listVerseCorrections(user, key);
  return {
    at,
    verses: library
      .prepare(
        `SELECT v.bcv, v.text, (SELECT count(*) FROM verse_map m WHERE m.resource_id = v.resource_id AND m.source_bcv = v.bcv) AS answers
         FROM verses v WHERE v.resource_id = ? AND v.bcv BETWEEN ? AND ? ORDER BY v.bcv`,
      )
      .all(id, start, end) as BibleChapter["verses"],
    corrected: correctedVerses(saved),
    count: saved.length,
    missed: saved.filter(({ missed }) => missed).length,
  };
}

export function changeVerses(library: Db, user: Db, id: number, from: readonly Bcv[], to: readonly VerseText[]): { taken: Bcv } | null {
  try {
    correctVerses(library, user, id, from, to);
    return null;
  } catch (error) {
    if (error instanceof TakenError) return { taken: error.bcv };
    throw error;
  }
}

export function undoBible(library: Db, user: Db, id: number, bcv?: Bcv): Bcv | null {
  const key = listResources(library).find((item) => item.id === id)?.key ?? "";
  const last = listVerseCorrections(user, key).at(-1)?.was[0]?.bcv ?? null;
  undoVerses(library, user, id, bcv);
  return bcv ?? last;
}
