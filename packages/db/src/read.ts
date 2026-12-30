import { type Bcv, chapterRange, type TextRange } from "@scriptorium/core";
import type { Db } from "./open.ts";
import { notesKey } from "./write.ts";

export interface ChapterVerse {
  resourceId: number;
  /** Endereço canônico: alinha as traduções entre si. */
  bcv: Bcv;
  /** Endereço impresso na própria obra. */
  sourceBcv: Bcv;
  text: string;
  /** As notas que a obra chama neste versículo, na ordem do texto. */
  notes?: VerseNote[];
  /** As palavras com número Strong, na ordem do texto. */
  words?: NumberedWord[];
}

export interface NumberedWord {
  start: number;
  end: number;
  strongIds: string[];
}

export interface VerseNote {
  /** Posição no texto do versículo. */
  at: number;
  text: string;
  /** O material das notas e o parágrafo dela. */
  workId: number;
  block: number;
}

/** Um capítulo em uma ou mais traduções, já alinhado pela numeração canônica. */
export function getChapter(library: Db, resourceIds: readonly number[], book: number, chapter: number): ChapterVerse[] {
  const { start, end } = chapterRange(book, chapter);
  const verses = library
    .prepare(
      `WITH chosen AS (SELECT value AS id FROM json_each(@ids))
       SELECT v.resource_id AS resourceId, v.bcv AS bcv, v.bcv AS sourceBcv, v.text AS text
       FROM chosen CROSS JOIN verses v ON v.resource_id = chosen.id AND v.bcv BETWEEN @start AND @end
       WHERE NOT EXISTS (SELECT 1 FROM verse_map m WHERE m.resource_id = v.resource_id AND m.source_bcv = v.bcv)
       UNION ALL
       SELECT v.resource_id, m.canonical_bcv, v.bcv, v.text
       FROM chosen CROSS JOIN verse_map m ON m.resource_id = chosen.id AND m.canonical_bcv BETWEEN @start AND @end
       JOIN verses v ON v.resource_id = m.resource_id AND v.bcv = m.source_bcv
       ORDER BY 2, 1, 3`,
    )
    .all({ ids: JSON.stringify(resourceIds), start, end }) as ChapterVerse[];

  const from = Math.min(...verses.map(({ sourceBcv }) => sourceBcv), start);
  const to = Math.max(...verses.map(({ sourceBcv }) => sourceBcv), end);
  const words = new Map<string, NumberedWord[]>();
  const marks = library
    .prepare(
      `SELECT v.resource_id AS resourceId, v.bcv, s.start_offset AS start, s.end_offset AS end, s.strong_id AS strongId
       FROM json_each(@ids) chosen CROSS JOIN verses v ON v.resource_id = chosen.value AND v.bcv BETWEEN @from AND @to
       CROSS JOIN verse_strong s ON s.verse_id = v.id
       ORDER BY 1, 2, 3`,
    )
    .all({ ids: JSON.stringify(resourceIds), from, to }) as { resourceId: number; bcv: Bcv; start: number; end: number; strongId: string }[];
  for (const { resourceId, bcv, start, end, strongId } of marks) {
    const key = `${resourceId} ${bcv}`;
    const own = words.get(key) ?? [];
    const last = own.at(-1);
    if (last?.start === start) last.strongIds.push(strongId);
    else own.push({ start, end, strongIds: [strongId] });
    words.set(key, own);
  }

  const called = library
    .prepare(
      `SELECT c.resource_id AS resourceId, c.bcv, c.at, c.block, b.text, n.id AS workId
       FROM json_each(@ids) chosen
       JOIN resources r ON r.id = chosen.value
       JOIN resources n ON n.key = @prefix || r.key
       CROSS JOIN note_calls c ON c.resource_id = r.id AND c.bcv BETWEEN @from AND @to
       JOIN blocks b ON b.resource_id = n.id AND b.sort_order = c.block
       ORDER BY c.at, c.block`,
    )
    .all({ ids: JSON.stringify(resourceIds), prefix: notesKey(""), from, to }) as (VerseNote & { resourceId: number; bcv: Bcv })[];
  if (called.length === 0 && marks.length === 0) return verses;
  const notes = Map.groupBy(called, ({ resourceId, bcv }) => `${resourceId} ${bcv}`);
  return verses.map((verse) => {
    const own = notes.get(`${verse.resourceId} ${verse.sourceBcv}`);
    const numbered = words.get(`${verse.resourceId} ${verse.sourceBcv}`);
    return {
      ...verse,
      ...(own && { notes: own.map(({ at, text, workId, block }) => ({ at, text, workId, block })) }),
      ...(numbered && { words: numbered }),
    };
  });
}

export interface Occurrence {
  bcv: Bcv;
  /** Vazio quando a Bíblia pedida não traz o versículo. */
  text: string;
  /** Onde a palavra está no texto, quando a Bíblia pedida é a dos números. */
  marks?: TextRange[];
}

/** O endereço comum a todas as Bíblias de um versículo v. */
const CANONICAL = "COALESCE((SELECT min(m.canonical_bcv) FROM verse_map m WHERE m.resource_id = v.resource_id AND m.source_bcv = v.bcv), v.bcv)";

/** Versículos de um livro com um código Strong: no texto original ou, com numberedId, numa Bíblia que traz os números. */
export function listOccurrences(library: Db, strongId: string, book: number, bibleId: number, numberedId?: number): Occurrence[] {
  const { start } = chapterRange(book, 0);
  const { end } = chapterRange(book, 999);
  const found =
    numberedId === undefined
      ? "SELECT DISTINCT bcv FROM tokens WHERE strong_id = @strongId AND bcv BETWEEN @start AND @end"
      : `SELECT DISTINCT bcv FROM (
           SELECT ${CANONICAL} AS bcv
           FROM verse_strong s JOIN verses v ON v.id = s.verse_id WHERE s.strong_id = @strongId AND v.resource_id = @numberedId
         ) WHERE bcv BETWEEN @start AND @end`;
  const verses = library
    .prepare(
      `SELECT found.bcv AS bcv, COALESCE(
         (SELECT group_concat(v.text, ' ') FROM verse_map m
          JOIN verses v ON v.resource_id = m.resource_id AND v.bcv = m.source_bcv
          WHERE m.resource_id = @bibleId AND m.canonical_bcv = found.bcv),
         (SELECT v.text FROM verses v WHERE v.resource_id = @bibleId AND v.bcv = found.bcv
          AND NOT EXISTS (SELECT 1 FROM verse_map m WHERE m.resource_id = v.resource_id AND m.source_bcv = v.bcv)),
         '') AS text
       FROM (${found}) found
       ORDER BY found.bcv`,
    )
    .all({ strongId, bibleId, start, end, ...(numberedId !== undefined && { numberedId }) }) as Occurrence[];
  if (numberedId !== bibleId) return verses;
  const marks = library
    .prepare(
      `SELECT * FROM (SELECT ${CANONICAL} AS bcv, v.text AS text, s.start_offset AS start, s.end_offset AS end
       FROM verse_strong s JOIN verses v ON v.id = s.verse_id WHERE s.strong_id = ? AND v.resource_id = ?)
       WHERE bcv BETWEEN ? AND ? ORDER BY bcv, start`,
    )
    .all(strongId, bibleId, start, end) as (TextRange & { bcv: Bcv; text: string })[];
  return verses.map((verse) => ({
    ...verse,
    // Num versículo que junta dois desta Bíblia, as posições de um não valem para o texto todo.
    marks: marks.filter(({ bcv, text }) => bcv === verse.bcv && text === verse.text).map(({ start, end }) => ({ start, end })),
  }));
}

/** Uma vez em que a palavra aparece, e como está escrita ali. */
export interface WordUse {
  bcv: Bcv;
  text: string;
}

/** Tudo que uma palavra do original tem na Bíblia inteira, na ordem: no texto original ou numa Bíblia que traz os números. */
export function listWordUses(library: Db, strongId: string, numberedId?: number): WordUse[] {
  if (numberedId === undefined) return library.prepare("SELECT bcv, word AS text FROM tokens WHERE strong_id = ? ORDER BY bcv, position, part").all(strongId) as WordUse[];
  return library
    .prepare(
      `SELECT ${CANONICAL} AS bcv, substr(v.text, s.start_offset + 1, s.end_offset - s.start_offset) AS text
       FROM verse_strong s JOIN verses v ON v.id = s.verse_id WHERE s.strong_id = ? AND v.resource_id = ?
       ORDER BY 1, v.bcv, s.start_offset`,
    )
    .all(strongId, numberedId) as WordUse[];
}

/** Se alguma Bíblia instalada traz números Strong. */
export const hasNumberedBible = (library: Db): boolean => library.prepare("SELECT EXISTS (SELECT 1 FROM verse_strong)").pluck().get() === 1;

/** Como uma Bíblia traduziu uma palavra do original, da forma mais usada à menos. */
export interface Rendering {
  text: string;
  total: number;
}

export function listRenderings(library: Db, strongId: string, resourceId: number): Rendering[] {
  const rows = library
    .prepare(
      `SELECT substr(v.text, s.start_offset + 1, s.end_offset - s.start_offset) AS text, count(*) AS total
       FROM verse_strong s JOIN verses v ON v.id = s.verse_id
       WHERE s.strong_id = ? AND v.resource_id = ? GROUP BY 1 ORDER BY 2 DESC, 1`,
    )
    .all(strongId, resourceId) as Rendering[];
  // "Amai" no começo da frase é a mesma forma que "amai"; a mais usada diz como escrever.
  const forms = new Map<string, Rendering>();
  for (const { text, total } of rows) {
    const same = forms.get(text.toLowerCase());
    if (same) same.total += total;
    else forms.set(text.toLowerCase(), { text, total });
  }
  return [...forms.values()].sort((a, b) => b.total - a.total);
}

export interface Word {
  resourceId: number;
  position: number;
  part: number;
  word: string;
  lemma: string;
  strongId: string | null;
  morph: string;
  translit: string;
  gloss: string;
}

/** Palavras do texto original de um versículo, na ordem. */
export function getWords(library: Db, bcv: Bcv): Word[] {
  return library
    .prepare(
      `SELECT t.resource_id AS resourceId, position, part, word, lemma, strong_id AS strongId, morph, translit, gloss
       FROM resources r JOIN tokens t ON t.resource_id = r.id
       WHERE r.kind = 'original' AND t.bcv = ?
       ORDER BY t.resource_id, position, part`,
    )
    .all(bcv) as Word[];
}

export interface LexiconRow {
  resourceId: number;
  strongId: string;
  lemma: string;
  translit: string;
  shortDef: string;
  fullDef: string;
}

/** Verbetes de um código Strong, um por léxico instalado. */
export function getLexicon(library: Db, strongId: string): LexiconRow[] {
  return library
    .prepare(
      `SELECT resource_id AS resourceId, strong_id AS strongId, lemma, translit, short_def AS shortDef, full_def AS fullDef
       FROM lexicon WHERE strong_id = ? ORDER BY resource_id`,
    )
    .all(strongId) as LexiconRow[];
}

/** Quantos livros uma Bíblia traz. */
export function countBooks(library: Db, resourceId: number): number {
  return library.prepare("SELECT count(DISTINCT bcv / 1000000) FROM verses WHERE resource_id = ?").pluck().get(resourceId) as number;
}

/** O primeiro versículo que uma Bíblia traz. */
export function findFirstVerse(library: Db, resourceId: number): number | null {
  return library.prepare("SELECT min(bcv) FROM verses WHERE resource_id = ? AND bcv % 1000 > 0").pluck().get(resourceId) as number | null;
}

export interface Resource {
  id: number;
  key: string | null;
  kind: string;
  title: string;
  language: string;
  license: string;
  attribution: string;
  sourceUrl: string;
}

export function listResources(library: Db): Resource[] {
  return library
    .prepare(
      `SELECT id, key, kind, title, language, license, attribution, source_url AS sourceUrl
       FROM resources ORDER BY id`,
    )
    .all() as Resource[];
}

/** Se a obra vai do primeiro ao último livro dados; uma cópia parcial, só com alguns livros, não vai. */
export function spansBooks(library: Db, resourceId: number, books: readonly [first: number, last: number]): boolean {
  const has = library
    .prepare(
      `SELECT EXISTS (SELECT 1 FROM verses WHERE resource_id = @id AND bcv BETWEEN @start AND @end)
           OR EXISTS (SELECT 1 FROM tokens WHERE resource_id = @id AND bcv BETWEEN @start AND @end)`,
    )
    .pluck();
  return books.every((book) => has.get({ id: resourceId, start: chapterRange(book, 0).start, end: chapterRange(book, 999).end }) === 1);
}

/** Capítulos que existem em ao menos uma Bíblia instalada, na ordem do cânon. */
export function listChapters(library: Db): { book: number; chapter: number }[] {
  return library
    .prepare(
      `SELECT DISTINCT v.bcv / 1000000 AS book, v.bcv / 1000 % 1000 AS chapter
       FROM resources r JOIN verses v ON v.resource_id = r.id
       WHERE r.kind = 'bible' AND v.bcv / 1000 % 1000 > 0
       ORDER BY 1, 2`,
    )
    .all() as { book: number; chapter: number }[];
}

/** Uma passagem comprida, como dois capítulos, vira só o começo dela. */
const PASSAGE_VERSES = 12;

/** O texto corrido de uma passagem em uma Bíblia; vazio se ela não a tem. */
export function getPassageText(library: Db, bibleId: number, refStart: Bcv, refEnd: Bcv): string {
  const verses = library
    .prepare(
      `SELECT text FROM (
         SELECT v.bcv AS place, v.text FROM verses v
         WHERE v.resource_id = @bibleId AND v.bcv BETWEEN @refStart AND @refEnd AND v.bcv % 1000 > 0
           AND NOT EXISTS (SELECT 1 FROM verse_map m WHERE m.resource_id = v.resource_id AND m.source_bcv = v.bcv)
         UNION ALL
         SELECT m.canonical_bcv, v.text FROM verse_map m JOIN verses v ON v.resource_id = m.resource_id AND v.bcv = m.source_bcv
         WHERE m.resource_id = @bibleId AND m.canonical_bcv BETWEEN @refStart AND @refEnd
       ) ORDER BY place LIMIT ${PASSAGE_VERSES + 1}`,
    )
    .pluck()
    .all({ bibleId, refStart, refEnd }) as string[];
  return verses.slice(0, PASSAGE_VERSES).join(" ") + (verses.length > PASSAGE_VERSES ? "…" : "");
}

export interface CommentaryInfo {
  id: number;
  key: string;
  title: string;
  author: string;
}

export function listCommentaries(library: Db): CommentaryInfo[] {
  return library
    .prepare("SELECT id, key, title, author FROM resources WHERE kind = 'commentary' ORDER BY title, id")
    .all() as CommentaryInfo[];
}

/** Livros e capítulos de que um comentário trata, na ordem da Bíblia. O capítulo 0 é a introdução do livro. */
export function listCommentaryChapters(library: Db, resourceId: number): { book: number; chapters: number[] }[] {
  const rows = library
    .prepare(
      `SELECT DISTINCT a.ref_start / 1000 AS first, a.ref_end / 1000 AS last
       FROM blocks b JOIN links a ON a.block_id = b.id WHERE b.resource_id = ? AND +a.kind = 'anchor'`,
    )
    .all(resourceId) as { first: number; last: number }[];
  const books = new Map<number, Set<number>>();
  for (const { first, last } of rows) {
    const book = Math.floor(first / 1000);
    const chapters = books.get(book) ?? new Set();
    // O que fala do livro inteiro fica na introdução, e não repetido em cada capítulo.
    for (let place = first; place <= (first % 1000 === 0 ? first : last); place++) chapters.add(place % 1000);
    books.set(book, chapters);
  }
  return [...books].sort(([a], [b]) => a - b).map(([book, chapters]) => ({ book, chapters: [...chapters].sort((a, b) => a - b) }));
}

export interface WorkSample {
  text: string;
  refStart: Bcv;
  refEnd: Bcv;
  /** O trecho só cita o versículo; o material não tem comentário próprio. */
  cites: boolean;
}

const SAMPLE_LENGTH = 320;

/**
 * Um pedaço do material, para conferir se foi bem lido: um parágrafo do meio, longe da folha de rosto e do índice,
 * de preferência sobre um versículo só e nem curto nem longo demais.
 */
export function getWorkSample(library: Db, resourceId: number): WorkSample | undefined {
  const row = library
    .prepare(
      `SELECT b.text, l.ref_start AS refStart, l.ref_end AS refEnd, l.kind = 'mention' AS cites
       FROM blocks b JOIN links l ON l.block_id = b.id
       WHERE b.resource_id = @resourceId AND b.kind <> 'heading'
       ORDER BY l.kind = 'mention', length(b.text) NOT BETWEEN 80 AND 900, l.ref_start % 1000 = 0,
         abs(b.sort_order - (SELECT max(sort_order) / 2 FROM blocks WHERE resource_id = @resourceId)), l.ref_end - l.ref_start, l.id
       LIMIT 1`,
    )
    .get({ resourceId }) as (Omit<WorkSample, "cites"> & { cites: number }) | undefined;
  if (!row) return undefined;
  const { text } = row;
  const short = text.length <= SAMPLE_LENGTH ? text : `${text.slice(0, SAMPLE_LENGTH).replace(/[\s,;:]+\S*$/, "")}…`;
  return { ...row, text: short, cites: row.cites === 1 };
}

/** Quantos resultados há em cada livro, na ordem da Bíblia. */
export interface BookCount {
  book: number;
  total: number;
}

/** Os livros de first a last, e só os primeiros resultados. */
export interface SearchPage {
  first: number;
  last: number;
  limit: number;
}

export interface FoundVerse {
  /** Endereço canônico, o que a tela abre. */
  bcv: Bcv;
  resourceId: number;
  text: string;
}

const VERSE_HITS = `SELECT v.id, v.resource_id, COALESCE(
    (SELECT min(m.canonical_bcv) FROM verse_map m WHERE m.resource_id = v.resource_id AND m.source_bcv = v.bcv), v.bcv) AS bcv
  FROM verses_fts f JOIN verses v ON v.id = f.rowid JOIN resources r ON r.id = v.resource_id WHERE r.kind = 'bible' AND verses_fts MATCH @match`;

/** match: expressão de toMatchExpression. Conta versículos, e não traduções. */
export function countVerses(library: Db, match: string): BookCount[] {
  return library.prepare(`SELECT bcv / 1000000 AS book, count(DISTINCT bcv) AS total FROM (${VERSE_HITS}) GROUP BY 1 ORDER BY 1`).all({ match }) as BookCount[];
}

/** Na ordem da Bíblia. limit conta versículos: cada um traz todas as traduções em que a busca aparece. */
export function searchVerses(library: Db, match: string, page: SearchPage): FoundVerse[] {
  return library
    .prepare(
      `WITH hits AS MATERIALIZED (${VERSE_HITS}),
         page AS MATERIALIZED (SELECT DISTINCT bcv FROM hits WHERE bcv / 1000000 BETWEEN @first AND @last ORDER BY bcv LIMIT @limit)
       SELECT h.bcv, h.resource_id AS resourceId, v.text
       FROM hits h JOIN verses v ON v.id = h.id WHERE h.bcv IN (SELECT bcv FROM page) ORDER BY h.bcv, h.resource_id, v.bcv`,
    )
    .all({ match, ...page }) as FoundVerse[];
}

export interface FoundComment {
  resourceId: number;
  /** A posição no arquivo. */
  at: number;
  /** De que trecho o parágrafo fala, se fala de algum. */
  refStart: Bcv | null;
  refEnd: Bcv | null;
  /** Primeiro versículo do trecho que a biblioteca tem. */
  target: Bcv | null;
  text: string;
}

/** Primeiro versículo do trecho que dá para abrir. */
const COMMENT_TARGET = `(SELECT min(v.bcv) FROM resources r JOIN verses v ON v.resource_id = r.id
  WHERE r.kind = 'bible' AND v.bcv BETWEEN max(a.ref_start, a.ref_start / 1000000 * 1000000 + 1000) AND max(a.ref_end, a.ref_start / 1000000 * 1000000 + 1999))`;
/** Só o que está ligado no estudo. Sem trecho próprio, vale o primeiro que o bloco cita; sem nenhum, o livro é 0. */
const COMMENT_HITS = `FROM blocks_fts f JOIN blocks b ON b.id = f.rowid LEFT JOIN links a ON a.id = COALESCE(
    (SELECT id FROM links WHERE block_id = b.id AND +kind = 'anchor'),
    (SELECT id FROM links WHERE block_id = b.id ORDER BY start_offset LIMIT 1))
  WHERE blocks_fts MATCH @match AND b.resource_id NOT IN (SELECT value FROM json_each(@hidden))`;
const COMMENT_BOOK = "COALESCE(a.ref_start / 1000000, 0)";

export function countComments(library: Db, match: string, hidden: readonly number[]): BookCount[] {
  return library
    .prepare(`SELECT ${COMMENT_BOOK} AS book, count(*) AS total ${COMMENT_HITS} GROUP BY 1 ORDER BY 1`)
    .all({ match, hidden: JSON.stringify(hidden) }) as BookCount[];
}

/** Os mais próximos da busca primeiro. passage: se ela é um endereço, antes vem o que comenta esse trecho, e não o que só o menciona, como um sumário. */
export function searchComments(library: Db, match: string, hidden: readonly number[], page: SearchPage, passage?: { refStart: Bcv; refEnd: Bcv }): FoundComment[] {
  return library
    .prepare(
      `SELECT b.resource_id AS resourceId, b.sort_order AS at, a.ref_start AS refStart, a.ref_end AS refEnd, ${COMMENT_TARGET} AS target, b.text
       ${COMMENT_HITS} AND ${COMMENT_BOOK} BETWEEN @first AND @last
       ORDER BY COALESCE(a.kind = 'anchor' AND a.ref_start BETWEEN @refStart / 1000 * 1000 AND @refEnd AND a.ref_end >= @refStart, 0) DESC, f.rank LIMIT @limit`,
    )
    .all({ match, hidden: JSON.stringify(hidden), refStart: passage?.refStart ?? null, refEnd: passage?.refEnd ?? null, ...page }) as FoundComment[];
}
