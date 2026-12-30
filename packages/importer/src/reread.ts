import type { Bcv } from "@scriptorium/core";
import { type BibleReading, type BlockInput, type Corrector, type Db, getWorkBlocks, type Highlight, insertBlocks, insertLexicon, insertNoteCalls, insertVerseMap, insertVerses, listSources, markRead, notesKey, replaceResource, type ResourceInput, setCover, setSources, type VerseCorrector } from "@scriptorium/db";
import { saveNotes, toBlocks } from "./bible-notes.ts";
import { readBibleFiles } from "./bible.ts";
import { toLexicon } from "./dictionary.ts";
import { readMaterial } from "./import.ts";
import { joinedVerses } from "./install.ts";
import { coverOf, type SourceFile } from "./open.ts";
import { READER } from "./reader.ts";

/**
 * updated: a leitura nova entrou. same: deu no mesmo. kept: a nova perderia algo, e a anterior ficou.
 * gone: a pessoa removeu ou trocou a obra enquanto o arquivo era lido.
 */
export type Reread = "updated" | "same" | "kept" | "gone";

interface Work extends ResourceInput {
  id: number;
}

const find = (library: Db, key: string) =>
  library.prepare("SELECT id, key, kind, title, author, language, license, attribution, source_url AS sourceUrl, hash FROM resources WHERE key = ?").get(key) as Work | undefined;

/** Lê outra vez os arquivos de uma obra. O nome, o autor e o idioma que a pessoa escolheu ficam. */
export function rereadWork(library: Db, key: string, files: readonly SourceFile[], highlights: readonly Highlight[] = [], corrector?: Corrector, verseCorrector?: VerseCorrector): Reread {
  const before = find(library, key);
  if (!before) return "gone";
  // O arquivo é lido antes de travar o banco: num PDF grande, leva meio minuto.
  const reading = before.kind === "commentary" ? material(files[0]!, key, corrector) : before.kind === "lexicon" ? dictionary(files[0]!) : bible(before, files, highlights, verseCorrector);

  const result = library.transaction((): Reread => {
    const work = find(library, key);
    if (work?.hash !== before.hash) return "gone";
    const result = reading.compare(library, work.id);
    /** A capa de uma Bíblia aparece nas notas dela. */
    const keepCover = () => setCover(library, work.kind === "bible" ? notesKey(key) : key, coverOf(files));
    if (result !== "updated") {
      keepCover();
      markRead(library, key, READER);
      return result;
    }
    const sources = listSources(library, key);
    const { id, ...input } = work;
    // As Bíblias aparecem na ordem do id. Um material ganha outro, e o leitor aberto percebe a troca.
    replaceResource(library, { ...input, ...(work.kind !== "commentary" && { id }) }, (id) => {
      reading.fill(library, id);
      setSources(library, id, READER, sources);
    });
    keepCover();
    return result;
  }).immediate();
  if (result === "updated" || result === "same") reading.settle?.();
  return result;
}

interface Reading {
  compare(library: Db, id: number): Exclude<Reread, "gone">;
  fill(library: Db, id: number): void;
  settle?(): void;
}

const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function sameBlocks(library: Db, id: number, blocks: readonly BlockInput[]): boolean {
  const old = getWorkBlocks(library, id, 0, Number.MAX_SAFE_INTEGER / 2)
    .map(({ kind, text, refStart, refEnd, mentions, page }) => [page, kind, text, refStart, refEnd, mentions.map(({ start, end, refStart }) => [start, end, refStart])]);
  return equal(old, blocks.map(({ kind, text, anchor, mentions, page = null }) =>
    [page, kind, text, anchor?.refStart ?? null, anchor?.refEnd ?? null, [...mentions].sort((a, b) => a.start - b.start).map(({ start, end, refStart }) => [start, end, refStart])]));
}

function material(file: SourceFile, key: string, corrector?: Corrector): Reading {
  const { blocks: read } = readMaterial(file.bytes, file.name, file.document);
  const { blocks, settle } = corrector?.(key, read) ?? { blocks: read, settle: () => {} };
  const linked = blocks.some(({ anchor, mentions }) => anchor || mentions.length > 0);
  return {
    compare(library, id) {
      if (!linked) return "kept";
      return sameBlocks(library, id, blocks) ? "same" : "updated";
    },
    fill: (library, id) => insertBlocks(library, id, blocks),
    settle,
  };
}

function dictionary(file: SourceFile): Reading {
  const entries = toLexicon(file.document?.strong ?? []);
  const shape = ({ strongId, translit, fullDef }: (typeof entries)[number]) => [strongId, translit, fullDef];
  return {
    compare(library, id) {
      const old = library.prepare("SELECT strong_id AS strongId, translit, full_def AS fullDef FROM lexicon WHERE resource_id = ?").all(id) as typeof entries;
      const codes = new Set(entries.map(({ strongId }) => strongId));
      if (!old.every(({ strongId }) => codes.has(strongId))) return "kept";
      const sorted = (items: typeof entries) => items.map(shape).sort((a, b) => (a[0]! < b[0]! ? -1 : 1));
      return equal(sorted(old), sorted(entries)) ? "same" : "updated";
    },
    fill: (library, id) => insertLexicon(library, id, entries),
  };
}

/** O texto de cada versículo, pelo endereço comum a todas as traduções. */
type Verses = Map<Bcv, string>;

function placed(verses: readonly { bcv: Bcv; text: string }[], pairs: readonly (readonly [source: Bcv, canonical: Bcv])[]): Verses {
  const own = new Map(verses.map(({ bcv, text }) => [bcv, text]));
  return new Map([...own, ...pairs.map(([source, canonical]) => [canonical, own.get(source) ?? ""] as const)]);
}

/** Se as palavras grifadas ainda estão nos versículos: um grifo de vários traz uma linha para cada um. */
function holds(verses: Verses, { refStart, refEnd, quote }: Highlight): boolean {
  const lines = quote.split("\n");
  return verses.get(refStart)?.includes(lines[0]!) === true && verses.get(refEnd)?.includes(lines.at(-1)!) === true;
}

/** Os números Strong, na mesma ordem em que o banco os devolve. */
const marksOf = (verses: BibleReading["verses"]) =>
  verses.flatMap(({ bcv, strong = [] }) =>
    [...strong].sort((a, b) => a.start - b.start || (a.strongId < b.strongId ? -1 : 1)).map(({ start, end, strongId }) => [bcv, start, end, strongId]));

function bible({ key, title, language, hash }: Work, files: readonly SourceFile[], highlights: readonly Highlight[], corrector?: VerseCorrector): Reading {
  const { verses: read, notes: found } = readBibleFiles(files);
  const { blocks, calls: called } = toBlocks(found, language);
  const reading = { verses: read, pairs: joinedVerses(read), calls: called, notes: blocks };
  const { verses, pairs, calls, notes, settle } = corrector?.(key, reading) ?? { ...reading, settle: () => {} };
  const now = placed(verses, pairs);
  return {
    compare(library, id) {
      const rows = library.prepare("SELECT bcv, text FROM verses WHERE resource_id = ? ORDER BY bcv").all(id) as { bcv: Bcv; text: string }[];
      const strong = library.prepare(
        "SELECT bcv, start_offset, end_offset, strong_id FROM verse_strong JOIN verses ON verses.id = verse_id WHERE resource_id = ? ORDER BY 1, 2, 4",
      ).raw().all(id);
      const map = library.prepare("SELECT source_bcv, canonical_bcv FROM verse_map WHERE resource_id = ? ORDER BY 1, 2").raw().all(id) as [Bcv, Bcv][];
      const old = placed(rows, map);
      if (![...old.keys()].every((bcv) => now.has(bcv))) return "kept";
      if (highlights.some((item) => holds(old, item) && !holds(now, item))) return "kept";
      const oldCalls = library.prepare("SELECT bcv, at, block FROM note_calls WHERE resource_id = ? ORDER BY bcv, at, block").all(id);
      const newCalls = [...calls].sort((a, b) => a.bcv - b.bcv || a.at - b.at || a.block - b.block).map(({ bcv, at, block }) => ({ bcv, at, block }));
      const notesId = library.prepare("SELECT id FROM resources WHERE key = ?").pluck().get(notesKey(key)) as number | undefined;
      return equal([rows, map, strong, oldCalls], [verses.map(({ bcv, text }) => ({ bcv, text })), pairs, marksOf(verses), newCalls]) && sameBlocks(library, notesId ?? -1, notes) ? "same" : "updated";
    },
    fill(library, id) {
      insertVerses(library, id, verses);
      insertVerseMap(library, id, pairs);
      saveNotes(library, { key, title, before: title, language, hash }, notes);
      insertNoteCalls(library, id, calls);
    },
    settle,
  };
}
