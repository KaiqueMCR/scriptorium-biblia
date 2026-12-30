import { type Bcv, chapterRange, decodeBcv, getBook } from "@scriptorium/core";
import type { Db } from "./open.ts";
import { getSetting, setSetting } from "./settings.ts";

/** Um parágrafo de um material. A posição muda quando o arquivo é lido de novo; a obra, o trecho e os vizinhos o reencontram. */
export interface ReadingPoint {
  work: string;
  title: string;
  /** De que livro e capítulo o parágrafo fala; 0 e 0 quando não fala de nenhum. */
  book: number;
  chapter: number;
  index: number;
  quote: string;
  before: string;
  after: string;
  /** Fração do parágrafo acima da primeira linha visível. */
  offset: number;
  time: number;
  /** O texto que estava aberto na Bíblia: só nele a leitura é retomada sozinha. */
  address?: Bcv;
}

export interface ReadingLog {
  marks: ReadingPoint[];
  recent: ReadingPoint[];
}

/** Um ponto já achado no arquivo de agora. */
export interface FoundPoint extends ReadingPoint {
  at: number;
  refStart: Bcv | null;
  refEnd: Bcv | null;
  /** O texto mudou, e o lugar é só o mais próximo. */
  lost: boolean;
}

export interface WorkReading {
  marks: FoundPoint[];
  recent: FoundPoint[];
  /** O último ponto lido no app, se foi neste material. */
  last: FoundPoint | null;
}

export type ReadingChange =
  | { action: "mark"; id: number; at: number }
  | { action: "remove"; point: ReadingPoint }
  /** after: a hora do ponto anterior da mesma leitura, que este substitui. */
  | { action: "save"; id: number; at: number; offset: number; address: Bcv; after?: number };

const isPlace = (book: number, chapter: number) =>
  Number.isInteger(book) && Number.isInteger(chapter) && (book === 0 ? chapter === 0 : book >= 1 && book <= 66 && chapter >= 0 && chapter <= getBook(book).chapters);

export function isPoint(item: unknown): item is ReadingPoint {
  if (!item || typeof item !== "object") return false;
  const p = item as ReadingPoint;
  return [p.work, p.title, p.quote, p.before, p.after].every((s) => typeof s === "string" && s.length <= 4096)
    && !!p.work && !!p.quote && isPlace(p.book, p.chapter)
    && Number.isSafeInteger(p.index) && p.index >= 0 && Number.isFinite(p.offset) && p.offset >= 0 && p.offset <= 1
    && Number.isSafeInteger(p.time) && p.time >= 0 && (p.address === undefined || Number.isSafeInteger(p.address));
}

const points = (value: unknown) => (Array.isArray(value) ? value.filter(isPoint) : []);
const samePage = (a: ReadingPoint, b: ReadingPoint) => a.work === b.work && a.book === b.book && a.chapter === b.chapter;
const sameMark = (a: ReadingPoint, b: ReadingPoint) => samePage(a, b) && a.index === b.index && a.quote === b.quote;
const MARKS = "commentMarks";
const RECENT = "commentRecent";
const KEPT = 100;

export const readingLog = (user: Db): ReadingLog => ({ marks: points(getSetting(user, MARKS)), recent: points(getSetting(user, RECENT)) });

const excerpt = (text = "") => text.replace(/\s+/g, " ").trim().slice(0, 220);

const textAt = (library: Db, id: number, at: number) =>
  library.prepare("SELECT text FROM blocks WHERE resource_id = ? AND sort_order = ?").pluck().get(id, at) as string | undefined;
const around = (library: Db, id: number, at: number) => ({
  before: excerpt(textAt(library, id, at - 1)).slice(-60),
  after: excerpt(textAt(library, id, at + 1)).slice(0, 60),
});
const rangeAt = (library: Db, id: number, at: number) =>
  library
    .prepare("SELECT a.ref_start AS refStart, a.ref_end AS refEnd FROM blocks b JOIN links a ON a.block_id = b.id WHERE b.resource_id = ? AND b.sort_order = ? AND +a.kind = 'anchor'")
    .get(id, at) as { refStart: Bcv; refEnd: Bcv } | undefined;

function pointAt(library: Db, id: number, at: number, offset: number, address?: Bcv): ReadingPoint {
  const work = library.prepare("SELECT key, title FROM resources WHERE id = ?").get(id) as { key: string; title: string } | undefined;
  const quote = excerpt(textAt(library, id, at));
  const range = rangeAt(library, id, at);
  const { book, chapter } = range ? decodeBcv(range.refStart) : { book: 0, chapter: 0 };
  const point = { work: work?.key ?? "", title: work?.title ?? "", book, chapter, index: at, quote, ...around(library, id, at), offset, time: Date.now(), ...(address !== undefined && { address }) };
  if (!isPoint(point)) throw new Error("Posição inválida");
  return point;
}

/** Onde o parágrafo está agora. Se o texto mudou, o lugar mais próximo no mesmo capítulo. */
function find(library: Db, id: number, point: ReadingPoint): FoundPoint | undefined {
  const { index, quote, before, after } = point;
  const score = (at: number) => {
    const near = around(library, id, at);
    return Number(near.before === before) + Number(near.after === after);
  };
  const result = (at: number, lost = false): FoundPoint => ({ ...point, at, lost, ...(rangeAt(library, id, at) ?? { refStart: null, refEnd: null }) });
  if (excerpt(textAt(library, id, index)) === quote && score(index) === 2) return result(index);
  // Uma leitura nova pode juntar o parágrafo ao de cima: procura-se o começo dele em qualquer parte.
  const same = library
    .prepare("SELECT sort_order FROM blocks WHERE resource_id = ? AND instr(text, ?) > 0 ORDER BY abs(sort_order - ?) LIMIT 50")
    .pluck()
    .all(id, quote.slice(0, 60), index) as number[];
  const rank = (at: number) => Number(excerpt(textAt(library, id, at)) === quote) * 3 + score(at);
  const [best] = same.map((at) => ({ at, rank: rank(at) })).sort((a, b) => b.rank - a.rank);
  if (best) return result(best.at);
  const { start, end } = point.book === 0 ? { start: 0, end: 0 } : chapterRange(point.book, point.chapter);
  const near = library
    .prepare(
      `SELECT b.sort_order FROM blocks b LEFT JOIN links a ON a.block_id = b.id AND +a.kind = 'anchor'
       WHERE b.resource_id = @id ORDER BY coalesce(a.ref_start BETWEEN @start AND @end, 0) DESC, abs(b.sort_order - @index) LIMIT 1`,
    )
    .pluck()
    .get({ id, start, end, index }) as number | undefined;
  return near === undefined ? undefined : result(near, true);
}

/** As marcas e os últimos pontos de um material, nos lugares de agora. */
export function readWork(library: Db, user: Db, id: number): WorkReading {
  const key = library.prepare("SELECT key FROM resources WHERE id = ?").pluck().get(id);
  const { marks, recent } = readingLog(user);
  const located = (list: ReadingPoint[]) => list.filter(({ work }) => work === key).flatMap((point) => find(library, id, point) ?? []);
  const here = located(recent.slice(0, KEPT));
  return { marks: located(marks).sort((a, b) => a.at - b.at), recent: here, last: recent[0]?.work === key ? (here[0] ?? null) : null };
}

/** Devolve a hora do ponto guardado, para o próximo da mesma leitura o substituir. */
export function changeReading(library: Db, user: Db, change: ReadingChange): number | undefined {
  const { marks, recent } = readingLog(user);
  if (change.action === "remove") {
    setSetting(user, MARKS, marks.filter((item) => !sameMark(change.point, item)));
    return undefined;
  }
  if (change.action === "mark") {
    const point = pointAt(library, change.id, change.at, 0);
    setSetting(user, MARKS, [point, ...marks.filter((item) => !sameMark(point, item))]);
    return point.time;
  }
  const point = pointAt(library, change.id, change.at, change.offset, change.address);
  setSetting(user, RECENT, [point, ...recent.filter((item) => !samePage(point, item) && !(item.work === point.work && item.time === change.after))].slice(0, KEPT));
  return point.time;
}

export function mergeReading(user: Db, saved: ReadingLog) {
  const { marks, recent } = readingLog(user);
  for (const point of saved.marks) if (!marks.some((item) => sameMark(item, point))) marks.push(point);
  const ordered = [...recent, ...saved.recent].sort((a, b) => b.time - a.time);
  setSetting(user, MARKS, marks.sort((a, b) => b.time - a.time));
  setSetting(user, RECENT, ordered.filter((p, i) => ordered.findIndex((other) => samePage(p, other)) === i).slice(0, KEPT));
}
