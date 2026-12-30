import { decodeBcv } from "@scriptorium/core";
import { isPoint, mergeReading, readingLog, type ReadingLog } from "./reading.ts";
import { type Correction, isCorrection, listCorrections } from "./corrections.ts";
import type { Db } from "./open.ts";
import { isOwnCover, listOwnCovers, type OwnCover, restoreOwnCovers } from "./own-covers.ts";
import { isStudy, listStudies, mergeStudies, type SavedStudy, saveStudies } from "./studies.ts";
import { isVerseCorrection, listVerseCorrections, type VerseCorrection } from "./verse-corrections.ts";

/** Uma anotação como está no banco. */
interface Row {
  id: string;
  kind: "note" | "highlight" | "bookmark";
  ref_start: number;
  ref_end: number;
  resource_hash: string | null;
  quote: string | null;
  quote_before: string | null;
  quote_after: string | null;
  body: string;
  color: string;
  created_at: number;
  updated_at: number;
}

/** Um sermão como está no banco. */
interface SermonRow {
  id: string;
  title: string;
  ref_start: number | null;
  ref_end: number | null;
  body: string;
  created_at: number;
  updated_at: number;
}

export interface Backup {
  app: "scriptorium";
  /** 2: há sermões; 3: há estudos guardados; 4: há marcas e pontos de leitura nos materiais; 5: há correções da leitura; 6: há correções de Bíblias ou capas escolhidas. Uma versão que não os conhece recusa a cópia, em vez de perdê-los calada. */
  format: 1 | 2 | 3 | 4 | 5 | 6;
  reading?: ReadingLog;
  createdAt: number;
  annotations: Row[];
  sermons?: SermonRow[];
  studies?: SavedStudy[];
  corrections?: Correction[];
  verses?: VerseCorrection[];
  covers?: OwnCover[];
}

export interface AnnotationCount {
  notes: number;
  highlights: number;
  bookmarks: number;
  sermons: number;
  studies: number;
  paragraphs?: number;
  corrections?: number;
  covers?: number;
}

/** A mensagem vai direto para a tela. */
export class BackupError extends Error {}

const FORMAT = 6;
const COLUMNS = ["id", "kind", "ref_start", "ref_end", "resource_hash", "quote", "quote_before", "quote_after", "body", "color", "created_at", "updated_at"] as const;
const SERMON_COLUMNS = ["id", "title", "ref_start", "ref_end", "body", "created_at", "updated_at"] as const;

/** Tudo o que a pessoa escreveu, grifou e marcou. As obras e as outras preferências ficam de fora. */
export function readBackup(user: Db, createdAt: number): Backup {
  const annotations = user.prepare(`SELECT ${COLUMNS.join(", ")} FROM annotations ORDER BY created_at, rowid`).all() as Row[];
  const sermons = user.prepare(`SELECT ${SERMON_COLUMNS.join(", ")} FROM sermons ORDER BY created_at, rowid`).all() as SermonRow[];
  const studies = listStudies(user);
  const { marks, recent } = readingLog(user);
  const reading = marks.length > 0 || recent.length > 0;
  const corrections = listCorrections(user).map(({ missed: _, ...item }) => item);
  const verses = listVerseCorrections(user).map(({ missed: _, ...item }) => item), covers = listOwnCovers(user);
  return { app: "scriptorium", ...(reading && { reading: { marks, recent } }), ...(corrections.length > 0 && { corrections }), ...(verses.length > 0 && { verses }), ...(covers.length > 0 && { covers }), format: verses.length + covers.length > 0 ? 6 : corrections.length > 0 ? 5 : reading ? 4 : studies.length > 0 ? 3 : sermons.length > 0 ? 2 : 1, createdAt, annotations, ...(sermons.length > 0 && { sermons }), ...(studies.length > 0 && { studies }) };
}

export function countBackup({ annotations, sermons, studies, reading, corrections = [], verses = [], covers }: Backup): AnnotationCount {
  const count = (kind: Row["kind"]) => annotations.filter((item) => item.kind === kind).length;
  return { ...(reading && { paragraphs: reading.marks.length }), ...(corrections.length + verses.length > 0 && { corrections: corrections.length + verses.length }), ...(covers && { covers: covers.length }), notes: count("note"), highlights: count("highlight"), bookmarks: count("bookmark"), sermons: sermons?.length ?? 0, studies: studies?.length ?? 0 };
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isTime = (value: unknown) => Number.isSafeInteger(value) && Math.abs(value as number) <= 8.64e15;
const isPlace = (value: unknown) => {
  try {
    decodeBcv(value as number);
    return true;
  } catch {
    return false;
  }
};

function isRow(value: unknown): value is Row {
  if (!isObject(value)) return false;
  const { kind } = value;
  const text = (...keys: string[]) => keys.every((key) => typeof value[key] === "string");
  const optional = (...keys: string[]) => keys.every((key) => value[key] === null || typeof value[key] === "string");
  return (
    text("id", "body", "color") && optional("resource_hash", "quote", "quote_before", "quote_after") &&
    isPlace(value["ref_start"]) && isPlace(value["ref_end"]) && (value["ref_start"] as number) <= (value["ref_end"] as number) &&
    isTime(value["created_at"]) && isTime(value["updated_at"]) &&
    (kind === "highlight" ? text("resource_hash", "quote") : (kind === "note" || kind === "bookmark") && value["ref_start"] === value["ref_end"])
  );
}

function isSermon(value: unknown): value is SermonRow {
  if (!isObject(value)) return false;
  const { ref_start: start, ref_end: end, body } = value;
  if (!["id", "title", "body"].every((key) => typeof value[key] === "string") || !isTime(value["created_at"]) || !isTime(value["updated_at"])) return false;
  if (!(start === null && end === null) && !(isPlace(start) && isPlace(end) && (start as number) <= (end as number))) return false;
  try {
    return isObject(JSON.parse(body as string));
  } catch {
    return false;
  }
}

/** Uma cópia estragada é recusada inteira: restaurar só uma parte, calado, pareceria ter dado certo. */
export function parseBackup(text: string): Backup {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new BackupError("Este arquivo não é uma cópia do Scriptorium, ou está incompleto.");
  }
  if (!isObject(value) || value["app"] !== "scriptorium" || typeof value["format"] !== "number") throw new BackupError("Este arquivo não é uma cópia do Scriptorium.");
  if (value["format"] > FORMAT) throw new BackupError("Esta cópia foi feita em uma versão mais nova do app. Atualize o Scriptorium e tente de novo.");
  const { annotations, createdAt, sermons = [], studies = [], corrections = [], verses = [], covers = [] } = value;
  if (!isTime(createdAt) || !Array.isArray(annotations) || !annotations.every(isRow) || !Array.isArray(sermons) || !sermons.every(isSermon) || !Array.isArray(studies) || !studies.every(isStudy) || !Array.isArray(corrections) || !corrections.every(isCorrection)) throw new BackupError("Esta cópia está danificada. Nada foi mudado. Se tiver outra cópia, use-a.");
  if (!Array.isArray(verses) || !verses.every(isVerseCorrection) || !Array.isArray(covers) || !covers.every(isOwnCover)) throw new BackupError("Esta cópia está danificada. Nada foi mudado. Se tiver outra cópia, use-a.");
  const savedReading = value["reading"];
  let reading: Backup["reading"];
  if (value["format"] === 4 || savedReading !== undefined) {
    if (!isObject(savedReading) || !Array.isArray(savedReading["marks"]) || !savedReading["marks"].every(isPoint)
      || !Array.isArray(savedReading["recent"]) || !savedReading["recent"].every(isPoint)) throw new BackupError("Esta cópia contém posições de leitura inválidas.");
    reading = { marks: savedReading["marks"], recent: savedReading["recent"] };
  }
  return { app: "scriptorium", ...(reading && { reading }), ...(corrections.length > 0 && { corrections }), ...(verses.length > 0 && { verses }), ...(covers.length > 0 && { covers }), format: value["format"] as Backup["format"], createdAt: createdAt as number, annotations, ...(sermons.length > 0 && { sermons }), ...(studies.length > 0 && { studies }) };
}

/** Se um texto já traz o outro em linhas inteiras. */
const holds = (text: string, part: string) => `\n${text.trim()}\n`.includes(`\n${part.trim()}\n`);

/** Os dois textos, um abaixo do outro, sem repetir o que é igual. */
function join(here: string, copy: string): string {
  if (!copy.trim() || holds(here, copy)) return here;
  if (!here.trim() || holds(copy, here)) return copy;
  return `${here.trimEnd()}\n\n${copy.trimStart()}`;
}

/** Junta a cópia ao que já está aqui, sem apagar nada. As correções mexem nos materiais e têm a sua própria função. Restaurar de novo a mesma cópia não muda mais nada. */
export function restoreBackup(user: Db, { annotations, sermons = [], studies = [], reading, covers = [] }: Backup): void {
  const byId = user.prepare("SELECT id, body FROM annotations WHERE id = ? AND kind = 'highlight'");
  const byQuote = user.prepare(
    `SELECT id, body FROM annotations WHERE kind = 'highlight' AND resource_hash = @resource_hash AND ref_start = @ref_start AND ref_end = @ref_end
     AND quote = @quote AND COALESCE(quote_before, '') = COALESCE(@quote_before, '') AND COALESCE(quote_after, '') = COALESCE(@quote_after, '')`,
  );
  const byPlace = user.prepare("SELECT id, body FROM annotations WHERE kind = @kind AND ref_start = @ref_start AND ref_end = @ref_end");
  const taken = user.prepare("SELECT 1 FROM annotations WHERE id = ?").pluck();
  const update = user.prepare("UPDATE annotations SET body = ?, updated_at = ? WHERE id = ?");
  const insert = user.prepare(`INSERT INTO annotations (${COLUMNS.join(", ")}) VALUES (${COLUMNS.map((name) => `@${name}`).join(", ")})`);
  const sameSermon = user.prepare("SELECT 1 FROM sermons WHERE title = @title AND ref_start IS @ref_start AND ref_end IS @ref_end AND body = @body").pluck();
  const takenSermon = user.prepare("SELECT 1 FROM sermons WHERE id = ?").pluck();
  const insertSermon = user.prepare(`INSERT INTO sermons (${SERMON_COLUMNS.join(", ")}) VALUES (${SERMON_COLUMNS.map((name) => `@${name}`).join(", ")})`);
  user.transaction(() => {
    for (const row of annotations) {
      const here = (row.kind === "highlight" ? (byId.get(row.id) ?? byQuote.get(row)) : byPlace.get(row)) as { id: string; body: string } | undefined;
      if (!here) {
        // Um código já usado por outra coisa não pode impedir a restauração.
        insert.run(taken.get(row.id) ? { ...row, id: crypto.randomUUID() } : row);
        continue;
      }
      const body = join(here.body, row.body);
      if (body !== here.body) update.run(body, Date.now(), here.id);
    }
    // Um sermão mudado depois da cópia não se junta parágrafo a parágrafo: ficam os dois.
    for (const row of sermons) {
      if (sameSermon.get(row)) continue;
      insertSermon.run(takenSermon.get(row.id) ? { ...row, id: crypto.randomUUID() } : row);
    }
    if (reading) mergeReading(user, reading);
    restoreOwnCovers(user, covers);
    if (studies.length > 0) saveStudies(user, mergeStudies(listStudies(user), studies));
  }).immediate();
}
