import { type Bcv, foldText } from "@scriptorium/core";
import type { Db } from "./open.ts";

export interface ResourceInput {
  /** Identidade estável da obra: reimportar a mesma chave substitui a anterior. */
  key: string;
  kind: "bible" | "commentary" | "book" | "lexicon" | "original";
  title: string;
  author?: string;
  language: string;
  license: string;
  attribution: string;
  sourceUrl: string;
  hash: string;
  /** Só para a obra continuar com o id que tinha. */
  id?: number;
}

/** Troca a obra inteira ou não muda nada. O mesmo arquivo com outra chave também conta como a mesma obra. */
export function replaceResource(library: Db, input: ResourceInput, fill: (resourceId: number) => void): number {
  return library.transaction(() => {
    // Escolhido antes de apagar: o SQLite daria de novo o id da última obra, e a tela não perceberia a troca.
    const next = library.prepare("SELECT coalesce(max(id), 0) + 1 FROM resources").pluck().get();
    library.prepare("DELETE FROM resources WHERE key = ? OR (hash = ? AND kind = ?)").run(input.key, input.hash, input.kind);
    const { lastInsertRowid } = library
      .prepare(
        `INSERT INTO resources (id, key, kind, title, author, language, license, attribution, source_url, hash, created_at)
         VALUES (@id, @key, @kind, @title, @author, @language, @license, @attribution, @sourceUrl, @hash, @createdAt)`,
      )
      .run({ id: next, author: "", ...input, createdAt: Date.now() });
    const id = Number(lastInsertRowid);
    fill(id);
    return id;
  }).immediate();
}

/** Uma palavra do versículo e o seu número. As posições só valem para o texto gravado junto. */
export interface StrongMark {
  start: number;
  end: number;
  strongId: string;
}

export function insertVerses(library: Db, resourceId: number, verses: Iterable<{ bcv: Bcv; text: string; strong?: readonly StrongMark[] }>): void {
  const insert = library.prepare("INSERT INTO verses (resource_id, bcv, text, text_fold) VALUES (?, ?, ?, ?)");
  const mark = library.prepare("INSERT INTO verse_strong (verse_id, start_offset, end_offset, strong_id) VALUES (?, ?, ?, ?)");
  for (const { bcv, text, strong = [] } of verses) {
    const id = insert.run(resourceId, bcv, text, foldText(text)).lastInsertRowid;
    for (const { start, end, strongId } of strong) mark.run(id, start, end, strongId);
  }
}

/** De onde o texto de uma Bíblia chama uma nota. */
export interface NoteCallInput {
  bcv: Bcv;
  at: number;
  /** A posição do parágrafo no material das notas. */
  block: number;
}

export function insertNoteCalls(library: Db, resourceId: number, calls: Iterable<NoteCallInput>): void {
  const insert = library.prepare("INSERT INTO note_calls (resource_id, bcv, at, block) VALUES (?, ?, ?, ?)");
  for (const { bcv, at, block } of calls) insert.run(resourceId, bcv, at, block);
}

/** Só as exceções: versículos cujo endereço na obra difere do canônico. */
export function insertVerseMap(library: Db, resourceId: number, pairs: Iterable<readonly [source: Bcv, canonical: Bcv]>): void {
  const insert = library.prepare("INSERT INTO verse_map (resource_id, source_bcv, canonical_bcv) VALUES (?, ?, ?)");
  for (const [source, canonical] of pairs) insert.run(resourceId, source, canonical);
}

export interface TokenInput {
  bcv: Bcv;
  position: number;
  part: number;
  word: string;
  lemma: string;
  strongId: string;
  morph: string;
  translit: string;
  gloss: string;
}

export function insertTokens(library: Db, resourceId: number, tokens: Iterable<TokenInput>): void {
  const insert = library.prepare(
    `INSERT INTO tokens (resource_id, bcv, position, part, word, lemma, strong_id, morph, translit, gloss)
     VALUES (@resourceId, @bcv, @position, @part, @word, @lemma, @strongId, @morph, @translit, @gloss)`,
  );
  for (const token of tokens) insert.run({ ...token, resourceId });
}

export interface LexiconInput {
  strongId: string;
  lemma: string;
  translit: string;
  shortDef: string;
  fullDef: string;
}

export function insertLexicon(library: Db, resourceId: number, entries: Iterable<LexiconInput>): void {
  const insert = library.prepare(
    `INSERT INTO lexicon (resource_id, strong_id, lemma, translit, short_def, full_def)
     VALUES (@resourceId, @strongId, @lemma, @translit, @shortDef, @fullDef)`,
  );
  for (const entry of entries) insert.run({ ...entry, resourceId });
}

export interface BlockInput {
  kind: "heading" | "paragraph" | "quote" | "list-item";
  level: number | null;
  text: string;
  anchor: { refStart: Bcv; refEnd: Bcv } | null;
  mentions: readonly { refStart: Bcv; refEnd: Bcv; start: number; end: number }[];
  /** Em que página do PDF ele começa, a partir de 1. */
  page?: number | null;
}

/** Grava um bloco com os seus vínculos, na posição dada. */
export function insertBlock(library: Db, resourceId: number): (order: number, block: BlockInput) => void {
  const insert = library.prepare(
    "INSERT INTO blocks (resource_id, sort_order, page, kind, level, text, text_fold) VALUES (?, ?, ?, ?, ?, ?, ?)",
  );
  const link = library.prepare(
    "INSERT INTO links (block_id, kind, ref_start, ref_end, start_offset, end_offset) VALUES (?, ?, ?, ?, ?, ?)",
  );
  return (order, { kind, level, text, anchor, mentions, page = null }) => {
    const id = insert.run(resourceId, order, page, kind, level, text, foldText(text)).lastInsertRowid;
    if (anchor) link.run(id, "anchor", anchor.refStart, anchor.refEnd, null, null);
    for (const { refStart, refEnd, start, end } of mentions) link.run(id, "mention", refStart, refEnd, start, end);
  };
}

/** Texto de um comentário, na ordem, com os vínculos de cada bloco. */
export function insertBlocks(library: Db, resourceId: number, blocks: readonly BlockInput[], onProgress?: (fraction: number) => void): void {
  const insert = insertBlock(library, resourceId);
  let order = 0;
  for (const block of blocks) {
    insert(order++, block);
    if (order % 50 === 0 || order === blocks.length) onProgress?.(order / blocks.length);
  }
}

export function renameCommentary(library: Db, id: number, title: string, author: string): void {
  library.prepare("UPDATE resources SET title = ?, author = ? WHERE id = ? AND kind = 'commentary'").run(title, author, id);
}

export function removeCommentary(library: Db, id: number): void {
  library.prepare("DELETE FROM resources WHERE id = ? AND kind = 'commentary'").run(id);
}

/** A obra que guarda as notas de uma Bíblia da pessoa. */
export const notesKey = (bible: string): string => `notas:${bible}`;

/** Bíblias, com as suas notas, originais e léxicos. O que a pessoa anotou fica no outro banco e volta se a obra voltar. */
export function removeWorks(library: Db, keys: readonly string[]): void {
  const remove = library.prepare("DELETE FROM resources WHERE (key = @key AND kind <> 'commentary') OR key = @notes");
  library.transaction(() => {
    for (const key of keys) remove.run({ key, notes: notesKey(key) });
  }).immediate();
}
