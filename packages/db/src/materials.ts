import { type Bcv, chapterRange, decodeBcv, getBook } from "@scriptorium/core";
import type { Db } from "./open.ts";

export interface Mention {
  start: number;
  end: number;
  refStart: Bcv;
}

/** Um parágrafo de um material, com o trecho da Bíblia de que ele fala, se houver. */
export interface WorkBlock {
  id: number;
  /** A posição no arquivo, a partir de 0 e sem falhas. */
  at: number;
  kind: "heading" | "paragraph" | "quote" | "list-item";
  text: string;
  refStart: Bcv | null;
  refEnd: Bcv | null;
  mentions: Mention[];
  /** Em que página do PDF ele começa, a partir de 1; null nos outros formatos. */
  page: number | null;
  /** Nível do título; null nos demais. */
  level: number | null;
}

/** Um pedaço do arquivo, na ordem do autor, a partir de uma posição. */
export function getWorkBlocks(library: Db, resourceId: number, from: number, count: number): WorkBlock[] {
  const rows = library
    .prepare(
      `SELECT b.id, b.sort_order AS at, b.page, b.kind, b.level, b.text, a.ref_start AS refStart, a.ref_end AS refEnd,
         (SELECT json_group_array(json_object('start', m.start_offset, 'end', m.end_offset, 'refStart', m.ref_start))
          FROM links m WHERE m.block_id = b.id AND +m.kind = 'mention') AS mentions
       FROM blocks b LEFT JOIN links a ON a.id = (SELECT id FROM links WHERE block_id = b.id AND +kind = 'anchor')
       WHERE b.resource_id = @resourceId AND b.sort_order >= @from AND b.sort_order < @from + @count ORDER BY b.sort_order`,
    )
    .all({ resourceId, from, count }) as (Omit<WorkBlock, "mentions"> & { mentions: string })[];
  return rows.map((row) => ({ ...row, mentions: (JSON.parse(row.mentions) as Mention[]).sort((a, b) => a.start - b.start) }));
}

/** Um lugar do arquivo que fala do texto. */
export interface WorkPlace {
  at: number;
  refStart: Bcv;
  refEnd: Bcv;
  /** O parágrafo só cita o texto, no meio de outro assunto. */
  cited: boolean;
}

export interface WorkPlaces {
  resourceId: number;
  /** Comenta o capítulo, só cita o texto ou só apresenta o livro. */
  speaks: "about" | "cites" | "introduces";
  /** O melhor primeiro; depois, os outros comentários e as citações, na ordem do autor. */
  places: WorkPlace[];
  /** Como começa o texto do primeiro lugar. */
  excerpt: string;
}

interface Section extends WorkPlace {
  resourceId: number;
}

/** O "+" em +kind faz o SQLite partir do bloco; pelo tipo, ele leria os vínculos da biblioteca inteira. */
const CITED = `SELECT b.resource_id AS resourceId, b.sort_order AS at, m.ref_start AS refStart, m.ref_end AS refEnd, min(m.ref_end - m.ref_start) AS width
  FROM links m JOIN blocks b ON b.id = m.block_id
  WHERE m.kind = 'mention' AND m.ref_start BETWEEN @start AND @bcv AND m.ref_end >= @bcv
    AND b.resource_id NOT IN (SELECT value FROM json_each(@hidden))
    AND NOT EXISTS (SELECT 1 FROM links a WHERE a.block_id = m.block_id AND +a.kind = 'anchor' AND a.ref_start <= @bcv AND a.ref_end >= @bcv
      AND (a.ref_start % 1000 > 0 OR m.ref_start % 1000 = 0))
  GROUP BY m.block_id ORDER BY b.resource_id, m.ref_start % 1000 = 0, b.sort_order`;

const covers = (bcv: Bcv) => ({ refStart, refEnd }: WorkPlace) => refStart % 1000 > 0 && refStart <= bcv && refEnd >= bcv;

/** Onde o autor comenta o versículo. Se não o comenta, o trecho logo antes dele no capítulo. */
function commentsOn(sections: readonly Section[], bcv: Bcv): Section[] {
  const here = covers(bcv);
  // Trechos seguidos, como 8:26-30 e logo 8:28, são um lugar só: o que mais se aproxima do versículo.
  const places = sections.flatMap((section, index) => {
    if (!here(section) || (index > 0 && here(sections[index - 1]!))) return [];
    let end = index + 1;
    while (sections[end] && here(sections[end]!)) end++;
    return [sections.slice(index, end).reduce((best, item) => (item.refEnd - item.refStart < best.refEnd - best.refStart ? item : best))];
  });
  if (places.length === 0) return [sections.findLast(({ refStart }) => refStart % 1000 > 0 && refStart <= bcv) ?? sections[0]!];
  const best = places.reduce((best, item) => (item.refEnd - item.refStart < best.refEnd - best.refStart ? item : best));
  return [best, ...places.filter((item) => item !== best)];
}

/** O nome do livro numa página sozinha não é uma introdução. */
const PROSE = "sum(b.kind <> 'heading') > 0";

/** Onde cada material ligado fala de um versículo ou, com o versículo 0, de um capítulo. */
export function listWorkPlaces(library: Db, bcv: Bcv, hidden: readonly number[] = []): WorkPlaces[] {
  const { book, chapter } = decodeBcv(bcv);
  const { start, end } = chapterRange(book, chapter);
  const introduction = chapterRange(book, 0);
  const off = JSON.stringify(hidden);
  const blocks = library
    .prepare(
      `SELECT b.resource_id AS resourceId, b.sort_order AS at, a.ref_start AS refStart, a.ref_end AS refEnd
       FROM links a JOIN blocks b ON b.id = a.block_id
       WHERE a.kind = 'anchor' AND a.ref_start BETWEEN @from AND @end AND a.ref_end >= @start AND b.resource_id NOT IN (SELECT value FROM json_each(@off))
       ORDER BY b.resource_id, b.sort_order`,
    )
    .all({ from: chapterRange(book, 1).start, start, end, off }) as Omit<Section, "cited">[];
  const sections = blocks
    .filter((item, index) => {
      const before = blocks[index - 1];
      return before?.resourceId !== item.resourceId || before.refStart !== item.refStart || before.refEnd !== item.refEnd;
    })
    .map((item): Section => ({ ...item, cited: false }));
  const cited = library.prepare(CITED).all({ bcv, start: introduction.start, hidden: off }) as (Omit<Section, "cited"> & { width: number })[];
  const introductions = library
    .prepare(
      `SELECT b.resource_id AS resourceId, min(b.sort_order) AS at, a.ref_start AS refStart, a.ref_end AS refEnd
       FROM links a JOIN blocks b ON b.id = a.block_id
       WHERE a.kind = 'anchor' AND a.ref_start BETWEEN @start AND @end AND b.resource_id NOT IN (SELECT value FROM json_each(@off))
       GROUP BY b.resource_id HAVING ${PROSE}`,
    )
    .all({ ...introduction, off }) as Omit<Section, "cited">[];
  const excerpt = library
    .prepare("SELECT substr(text, 1, 200) FROM blocks WHERE resource_id = ? AND sort_order >= ? AND kind <> 'heading' ORDER BY sort_order LIMIT 1")
    .pluck();

  const about = Map.groupBy(sections, ({ resourceId }) => resourceId);
  const citing = Map.groupBy(cited, ({ resourceId }) => resourceId);
  const place = ({ at, refStart, refEnd }: Omit<WorkPlace, "cited">, cited = false): WorkPlace => ({ at, refStart, refEnd, cited });
  return [...new Set([...about.keys(), ...citing.keys(), ...introductions.map(({ resourceId }) => resourceId)])].map((resourceId) => {
    const own = about.get(resourceId), quotes = (citing.get(resourceId) ?? []).map((item) => place(item, true));
    const comments = !own ? [] : bcv === start ? [place(own[0]!)] : commentsOn(own, bcv).map((item) => place(item));
    const places = [...comments, ...quotes];
    const speaks = own ? "about" : quotes.length > 0 ? "cites" : "introduces";
    if (speaks === "introduces") places.push(place(introductions.find((item) => item.resourceId === resourceId)!));
    return { resourceId, speaks, places, excerpt: (excerpt.get(resourceId, places[0]!.at) as string | undefined) ?? "" };
  });
}

/** Onde cada material que apresenta o livro faz isso. */
export function listIntroductions(library: Db, book: number): { resourceId: number; at: number }[] {
  const { start, end } = chapterRange(book, 0);
  return library
    .prepare(
      `SELECT b.resource_id AS resourceId, min(b.sort_order) AS at FROM links a JOIN blocks b ON b.id = a.block_id
       WHERE a.kind = 'anchor' AND a.ref_start BETWEEN ? AND ? GROUP BY b.resource_id HAVING ${PROSE}`,
    )
    .all(start, end) as { resourceId: number; at: number }[];
}

export interface WorkIndex {
  /** Os livros de que o material fala, na ordem da Bíblia. */
  books: number[];
  /** Fala de quase todos os capítulos desses livros. */
  complete: boolean;
  /** Onde ele começa a falar de cada capítulo; 0 é a introdução. Vazio quando a leitura não dá certeza. */
  chapters: { book: number; items: { chapter: number; at: number }[] }[];
}

/** Quanto do que se espera precisa estar lá, e na ordem, para o sumário merecer confiança. */
const SURE = 0.9;

/** O que o material cobre e, só quando os capítulos vêm na ordem e quase sem falhas, o sumário dele. */
export function getWorkIndex(library: Db, resourceId: number): WorkIndex {
  const sections = library
    .prepare(
      `SELECT a.ref_start AS refStart, a.ref_end AS refEnd, min(b.sort_order) AS at FROM links a JOIN blocks b ON b.id = a.block_id
       WHERE a.kind = 'anchor' AND b.resource_id = ? GROUP BY 1, 2 HAVING a.ref_start % 1000000 >= 1000 OR ${PROSE} ORDER BY at`,
    )
    .all(resourceId) as { refStart: Bcv; refEnd: Bcv; at: number }[];
  const books = new Map<number, { own: Map<number, number>; shared: Map<number, number> }>();
  for (const { refStart, refEnd, at } of sections) {
    const { book, chapter } = decodeBcv(refStart);
    const { own, shared } = books.get(book) ?? { own: new Map<number, number>(), shared: new Map<number, number>() };
    books.set(book, { own, shared });
    if (!own.has(chapter)) own.set(chapter, at);
    // Só um trecho de vários capítulos fala dos seguintes; a introdução fala do livro.
    for (let next = chapter + 1; chapter > 0 && next <= decodeBcv(refEnd).chapter; next++) if (!shared.has(next)) shared.set(next, at);
  }
  const chapters = [...books].sort(([a], [b]) => a - b).map(([book, { own, shared }]) => ({
    book,
    items: [...new Map([...shared, ...own])].map(([chapter, at]) => ({ chapter, at })).sort((a, b) => a.chapter - b.chapter),
  }));
  let found = 0, expected = 0, all = 0, steps = 0, ordered = 0;
  for (const { book, items } of chapters) {
    const own = items.filter(({ chapter }) => chapter > 0);
    found += own.length;
    all += getBook(book).chapters;
    if (own.length > 0) expected += own.at(-1)!.chapter - own[0]!.chapter + 1;
    for (const [i, { at }] of items.entries()) {
      if (i === 0) continue;
      steps++;
      if (at >= items[i - 1]!.at) ordered++;
    }
  }
  const sure = found > 1 && found >= expected * SURE && ordered >= steps * SURE;
  return { books: chapters.map(({ book }) => book), complete: found >= all * 0.95, chapters: sure ? chapters : [] };
}
