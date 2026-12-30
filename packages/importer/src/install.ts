import { createHash } from "node:crypto";
import { type Bcv, BOOKS, encodeBcv } from "@scriptorium/core";
import { type Db, insertLexicon, insertTokens, insertVerseMap, insertVerses, replaceResource, type StrongMark, type VerseCorrector } from "@scriptorium/db";
// A versão para Node declara um "require" que quebra o app compilado.
import { strFromU8, unzipSync } from "fflate/browser";
import { type CatalogItem, GREEK_LEXICON } from "./catalog.ts";
import { parseTagnt, parseTbesg } from "./step.ts";
import { TR_ORDER } from "./tr-order.ts";
import { parseUsfm } from "./usfm.ts";

/** Código de cada livro nas fontes, na ordem do cânon. */
export const BOOK_CODES = (
  "GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL " +
  "MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV"
).split(" ");
const FIRST_GREEK = BOOK_CODES.indexOf("MAT") + 1;

/**
 * Lê a Bíblia inteira de um ZIP de arquivos USFM. Os 66 livros precisam estar completos:
 * a fonte pode mudar, e é melhor recusar do que gravar uma Bíblia com buracos.
 */
export function readBible(zip: Uint8Array): { bcv: Bcv; text: string; end?: Bcv; strong?: StrongMark[] }[] {
  const files = Object.values(unzipSync(zip, { filter: ({ name }) => /\.u?sfm$/i.test(name) })).map((bytes) => strFromU8(bytes));
  const books = new Map(files.map((usfm) => [/^\uFEFF?\\id\s+(\w{3})/.exec(usfm)?.[1]?.toUpperCase(), usfm]));
  return BOOKS.flatMap(({ number, name, chapters }) => {
    const usfm = books.get(BOOK_CODES[number - 1]);
    if (!usfm) throw new Error(`Falta o livro ${name}`);
    const verses = parseUsfm(usfm);
    const found = new Set(verses.filter(({ verse }) => verse > 0).map(({ chapter }) => chapter)).size;
    if (found !== chapters) throw new Error(`${name} tem ${found} capítulos em vez de ${chapters}`);
    return verses.map(({ chapter, verse, text, end, strong }) => ({ bcv: encodeBcv(number, chapter, verse), text, ...(end && { end: encodeBcv(number, chapter, end) }), ...(strong && { strong }) }));
  });
}

/** Um texto que une versículos responde por todos eles. */
export function joinedVerses(verses: readonly { bcv: Bcv; end?: Bcv }[]): (readonly [Bcv, Bcv])[] {
  return verses.flatMap(({ bcv, end }) => (end ? Array.from({ length: end - bcv + 1 }, (_, i) => [bcv, bcv + i] as const) : []));
}

/** Grava uma obra do catálogo, inteira ou nada. files vem na ordem de item.files. */
export function installItem(library: Db, item: CatalogItem, files: readonly Uint8Array[], corrector?: VerseCorrector): void {
  for (const [i, { url, sha256 }] of item.files.entries()) {
    if (sha256 && createHash("sha256").update(files[i]!).digest("hex") !== sha256) throw new Error(`Conteúdo inesperado em ${url}`);
  }
  const { key, kind, title, author = "", language, license, attribution, sourceUrl } = item;
  const hash = createHash("sha256");
  for (const file of files) hash.update(file);
  // Gravada de novo, a Bíblia fica no mesmo lugar da lista.
  const before = library.prepare("SELECT id FROM resources WHERE key = ?").pluck().get(key) as number | undefined;
  const resource = { key, kind, title, author, language, license, attribution, sourceUrl, hash: hash.digest("hex") };

  // Tudo é lido antes de abrir a transação: um arquivo inválido não mexe na biblioteca.
  if (kind === "bible") {
    const verses = readBible(files[0]!);
    const present = new Set(verses.map(({ bcv }) => bcv));
    const moved = (item.moved ?? [])
      .map(([printed, canonical]) => [encodeBcv(...printed), encodeBcv(...canonical)] as const)
      .filter(([printed]) => present.has(printed));
    const reading = { verses, pairs: [...moved, ...joinedVerses(verses)], calls: [], notes: [] };
    const corrected = corrector?.(key, reading);
    replaceResource(library, { ...resource, ...(before !== undefined && { id: before }) }, (id) => {
      insertVerses(library, id, (corrected ?? reading).verses);
      insertVerseMap(library, id, (corrected ?? reading).pairs);
    });
    corrected?.settle();
    return;
  }

  const [lexiconText = "", ...texts] = files.map((bytes) => strFromU8(bytes));
  const entries = parseTbesg(lexiconText);
  const lexicon = new Map(entries.map((entry) => [entry.strongId, entry]));
  const tokens = texts.flatMap((text) =>
    BOOK_CODES.slice(FIRST_GREEK - 1).flatMap((code, i) =>
      parseTagnt(text, { book: FIRST_GREEK + i, code: code[0] + code.slice(1).toLowerCase(), edition: "TR", lexicon, order: TR_ORDER }),
    ),
  );
  library.transaction(() => {
    replaceResource(library, resource, (id) => insertTokens(library, id, tokens));
    replaceResource(library, { ...resource, ...GREEK_LEXICON, kind: "lexicon", language: "en" }, (id) => insertLexicon(library, id, entries));
  }).immediate();
}
