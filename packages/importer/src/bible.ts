import { createHash } from "node:crypto";
import { BOOKS, decodeBcv, encodeBcv, findReferences, foldText, formatReference, fullChapter, getBook, lastVerse, normalizeText, outsideBook, parseHeading } from "@scriptorium/core";
import { type Db, insertNoteCalls, insertVerseMap, insertVerses, notesKey, replaceResource, setCover, setSources, type VerseCorrector } from "@scriptorium/db";
import { unzipSync } from "fflate/browser";
import { type BibleNote, type FoundNote, saveNotes, settleNotes, toBlocks } from "./bible-notes.ts";
import { OWN_BIBLE } from "./catalog.ts";
import { removeEndnotes } from "./endnotes.ts";
import { ImportError } from "./error.ts";
import { type HtmlDocument, plainText, tidy } from "./html.ts";
import { readMarkedBible, type Verse } from "./html-bible.ts";
import { guessLanguage } from "./language.ts";
import { BOOK_CODES, joinedVerses } from "./install.ts";
import { decodeText } from "./markdown.ts";
import { coverOf, type SourceFile, sourcesOf } from "./open.ts";
import { READER } from "./reader.ts";
import { type Doubt, settleRepeats } from "./repeats.ts";
import { parseUsfm, type UsfmNote } from "./usfm.ts";

/** O arquivo pode ser lido, mas não traz capítulos e versículos: talvez seja um material. */
export class NotBibleError extends ImportError {}

interface Reading {
  verses: Verse[];
  /** Linhas sem número, juntadas ao versículo de cima. */
  joined: number;
  /** Linhas antes do primeiro versículo, deixadas de fora. */
  loose: number;
  /** Livros fora dos 66, pelo código da fonte. */
  skipped: string[];
  /** Títulos e trechos sem lugar certo que ficaram de fora de uma Bíblia em EPUB, DOCX ou HTML. */
  titles: string[];
  dropped: string[];
  notes: FoundNote[];
}

/** O que a pessoa confere antes de gravar. Nada aqui muda a biblioteca. */
export interface BibleCheck {
  /** Identifica o conteúdo: o que é gravado precisa ser o que foi conferido. */
  hash: string;
  /** Sugestões, para a pessoa corrigir. */
  title: string;
  language: string;
  /** "Bíblia completa", "Novo Testamento", "Rute e Jonas" ou "12 livros". */
  coverage: string;
  books: number;
  chapters: number;
  verses: number;
  /** O que falta entre o que foi encontrado; só os primeiros, e missingTotal conta todos. */
  missing: string[];
  missingTotal: number;
  warnings: string[];
  /** O que é normal numa edição e só interessa a quem quiser saber. */
  details: string[];
  /** O arquivo traz outro texto para estes versículos; ele fica como nota. */
  doubts: { total: number; label: string; kept: string; other: string; others: string[] } | null;
  /** Versículos que parecem trazer notas ou títulos junto. */
  suspect: Suspect | null;
  sample: { label: string; text: string };
}

export interface Suspect {
  total: number;
  /** O caso mais claro, com o pedaço que levanta a dúvida. */
  label: string;
  text: string;
  /** Se o pedaço é o fim do versículo. */
  ending: boolean;
  /** Mais alguns. */
  others: string[];
}

const MISSING_LIMIT = 60;
/** Ester 8:9, o maior versículo, fica perto de 600 letras. */
const LONGEST = 900;
/** O fim de uma frase. */
const ENDED = /[.!?…][”"’'»)\]]*$/;
/** Uma Bíblia inteira tem cerca de 5 MB; muito além disso é outra coisa ou um arquivo malicioso. */
const MAX_BYTES = 200_000_000;

// ---------------------------------------------------------------- leitura

/** "Mt 3.1-12; Lc 3.1-18": uma linha só de passagens paralelas, que muitas edições põem sob o título. */
function onlyReferences(line: string, language: "pt" | "en", book: number | undefined): boolean {
  if (line.length > 200) return false;
  const found = findReferences(line, book === undefined ? { language } : { language, context: { book } });
  if (!found.some(({ refStart }) => refStart % 1000 > 0)) return false;
  let rest = "";
  let end = 0;
  for (const item of found) {
    rest += `${line.slice(end, item.start)} `;
    end = item.end;
  }
  return /^(?:[\s;,.()[\]–—-]|(?<!\p{L})(?:cf|cp|ver|veja|e|and|see)(?!\p{L}))*$/iu.test(rest + line.slice(end));
}

/**
 * Os versículos que vêm na mesma linha: "1 No princípio… 2 A terra… 3 Disse Deus…".
 * "12 homens" também é um número no meio do texto: só vale se a contagem chega aonde deveria.
 */
function splitVerses(text: string, first: number, until: number | null, book: number, chapter: number): { verse: number; end: number; text: string }[] | null {
  const target = until ?? lastVerse(book, chapter);
  const parts: { verse: number; end: number; text: string }[] = [];
  let open = { verse: first, end: first };
  let start = 0;
  const find = (verse: number) => {
    const mark = new RegExp(`(?<![\\p{L}\\d.,:–-])${verse}(?:[-–—](\\d{1,3}))?(?:[.)]|\\s?[-–—](?!\\d))?\\s*(?=[^\\p{L}\\d.,;:!?)]{0,3}\\p{L})`, "gu");
    mark.lastIndex = start + 1;
    const places = [...text.matchAll(mark)].filter(([, end]) => !end || (Number(end) > verse && Number(end) <= target));
    return { places, ended: places.find(({ index }) => /[.,;:!?…][”"’'»)\]]*\s*$/.test(text.slice(start, index))) };
  };
  while (open.end < target) {
    const { places, ended } = find(open.end + 1);
    let verse = open.end + 1;
    let place = ended ?? places[0];
    // Edições modernas omitem um versículo aqui e ali.
    if (!place && verse < target) place = find(++verse).ended;
    if (!place) break;
    parts.push({ ...open, text: text.slice(start, place.index).trim() });
    start = place.index + place[0].length;
    open = { verse, end: Number(place[1] ?? verse) };
  }
  if (parts.length === 0 || (until === null ? open.end < fullChapter(book, chapter) && parts.length < 3 : open.end < target)) return null;
  return [...parts, { ...open, text: text.slice(start).trim() }];
}

/**
 * Bíblia em texto corrido, um versículo por linha: "Romanos 8:28 E sabemos…",
 * ou "Romanos 8" e, nas linhas seguintes, "28 E sabemos…".
 */
export function readTextBible(source: string, language: "pt" | "en" = "pt"): Reading {
  const verses: Verse[] = [];
  const titles: string[] = [];
  const skipped: string[] = [];
  /** Linhas juntadas a cada versículo; as que começam por um número podem ser versículos na mesma linha. */
  const tails = new Map<Verse, { plain: number; numbered: number }>();
  let loose = 0;
  /** Dentro de um livro que o app não tem, até o próximo que ele conhece. */
  let outside = false;
  let book: number | undefined;
  let chapter: number | undefined;
  let last = 0;

  const add = (toChapter: number, verse: number, text: string, end = verse) => {
    chapter = toChapter;
    last = end;
    verses.push({ bcv: encodeBcv(book!, toChapter, verse), text, ...(end > verse && { end: encodeBcv(book!, toChapter, end) }) });
  };

  const lines = normalizeText(source.replace(/^\uFEFF/, "")).split(/\r\n?|\n/).map((raw) => {
    // Marcas de Markdown em volta dos números e do texto.
    const line = raw.replace(/^\s*(?:#{1,6}|>)\s+/, "").replace(/\*\*|__|<\/?sup>/g, "").replace(/\s+/g, " ").trim();
    const title = /^\s*#{1,6}\s/.test(raw);
    const numbered = title ? null : /^(\d{1,3})(?:[-–—](\d{1,3}))?(?:[.:)]|\s?[-–—](?!\d))?\s+(\S.*)$/.exec(line);
    return { line, title, number: Number(numbered?.[1] ?? 0), end: Number(numbered?.[2] ?? numbered?.[1] ?? 0), text: numbered?.[3] ?? "", next: 0 };
  });
  for (let i = lines.length - 1, next = 0; i >= 0; i--) {
    lines[i]!.next = next;
    next = lines[i]!.number || next;
  }

  // Linhas que começam em minúscula continuam uma frase: o arquivo quebra o texto numa largura fixa.
  const wrapped = lines.filter(({ line }) => /^\p{Ll}/u.test(line)).length > lines.filter(({ number }) => number > 0).length * 0.02;

  for (const { line, title, number, end, text: numberedText, next } of lines) {
    if (!line) continue;

    const other = book === undefined || (chapter ?? 0) >= getBook(book).chapters || outside ? outsideBook(line) : null;
    if (other) {
      if (!skipped.includes(other)) skipped.push(other);
      outside = true;
      book = chapter = undefined;
      last = 0;
      continue;
    }
    if (onlyReferences(line, language, book)) {
      // Um endereço sozinho anuncia a linha seguinte; vários são uma remissão.
      if (/[;(,]/.test(line)) titles.push(line);
      continue;
    }

    // Só o começo da linha importa, e varrer o versículo inteiro seria lento.
    const start = line.slice(0, 60);
    if (/^.{0,45}?\d\s?[:.,]\s?\d/.test(start)) {
      const [found] = findReferences(start, book === undefined ? { language } : { language, context: { book } });
      const place = found?.start === 0 ? decodeBcv(found.refStart) : undefined;
      const text = found ? line.slice(found.end).replace(/^\s*[-–—:.]?\s*/, "") : "";
      if (place && place.verse > 0) {
        if (!text) continue;
        book = place.book;
        outside = false;
        const to = decodeBcv(found!.refEnd);
        add(place.chapter, place.verse, text, to.chapter === place.chapter ? to.verse : place.verse);
        continue;
      }
      const bare = /^(\d{1,3}):(\d{1,3})\s+(\S.*)$/.exec(line);
      if (bare && book !== undefined && Number(bare[1]) <= getBook(book).chapters) {
        add(Number(bare[1]), Number(bare[2]), bare[3]!);
        continue;
      }
    }

    if (line.length <= 60 && !/[.!?,;]$/.test(line)) {
      const heading = parseHeading(line.replace(/[\s:–—-]+$/, ""), book === undefined ? { language } : { language, context: { book } });
      const from = heading && decodeBcv(heading.refStart);
      // "…disse a / Josué:" quebrado em duas linhas não é o livro de Josué.
      const inside = !title && last > 0 && from?.chapter === 0 && ((next === last + 1 && next > 2) || ((wrapped || next !== 1) && !/[.,;:!?…][”"’'»)\]]*$/.test(verses.at(-1)?.text ?? ".")));
      if (from && from.verse === 0 && !inside) {
        book = from.book;
        outside = false;
        // Obras de um capítulo só costumam trazer apenas o nome do livro.
        chapter = from.chapter || (getBook(book).chapters === 1 ? 1 : undefined);
        last = 0;
        continue;
      }
    }
    if (outside) continue;
    if (title) {
      if (/^\d{1,3}$/.test(line) && book !== undefined && Number(line) <= getBook(book).chapters) {
        chapter = Number(line);
        last = 0;
      } else titles.push(line);
      continue;
    }

    // Um capítulo inteiro numa linha pode não trazer o número 1.
    if (last === 0 && !number && book !== undefined && chapter !== undefined) {
      const parts = splitVerses(line, 1, null, book, chapter) ?? (next === 2 ? [{ verse: 1, end: 1, text: line }] : next > 2 ? splitVerses(line, 1, next - 1, book, chapter) : null);
      if (parts) {
        for (const part of parts) add(chapter, part.verse, part.text, part.end);
        continue;
      }
    }

    // Um número fora da sequência é texto: "12 homens foram…" no meio de um versículo quebrado em linhas.
    // Um salto só vale quando a contagem segue dali.
    // O mesmo número logo adiante é o verdadeiro: "homens com / 25 anos", dentro do versículo 24.
    const again = last > 0 && next === number && !ENDED.test(verses.at(-1)?.text ?? "");
    const follows = number > last && !again && end >= number && end < number + 30 && (last === 0 || number <= last + 2 || next === end + 1);
    if (follows && book !== undefined && chapter !== undefined) add(chapter, number, numberedText, end);
    else if (verses.length > 0 && last > 0) {
      const verse = verses.at(-1)!;
      // "A pregação de João Batista", entre um versículo que terminou e o seguinte.
      if (!wrapped && !number && line.length <= 80 && /^\p{Lu}/u.test(line) && /[\p{L}\d]$/u.test(line) && ENDED.test(verse.text) && (next === last + 1 || next === 1)) {
        titles.push(line);
        continue;
      }
      const tail = tails.get(verse) ?? { plain: 0, numbered: 0 };
      tails.set(verse, tail);
      tail[number ? "numbered" : "plain"]++;
      verse.text += ` ${line}`;
    } else loose++;
  }

  let joined = 0;
  const result = verses.flatMap((verse, i) => {
    const { book, chapter, verse: first } = decodeBcv(verse.end ?? verse.bcv);
    const after = verses[i + 1] && decodeBcv(verses[i + 1]!.bcv);
    const until = after?.book === book && after.chapter === chapter ? after.verse - 1 : null;
    const parts = first > 0 && (until === null || until > first) ? splitVerses(verse.text, first, until, book, chapter) : null;
    const tail = tails.get(verse);
    if (tail) joined += tail.plain + (parts ? 0 : tail.numbered);
    if (!parts) return [verse];
    const [own, ...rest] = parts;
    return [{ ...verse, text: own!.text }, ...rest.map(({ verse, end, text }) => ({ bcv: encodeBcv(book, chapter, verse), text, ...(end > verse && { end: encodeBcv(book, chapter, end) }) }))];
  });
  return { verses: result, joined, loose, skipped, titles, dropped: [], notes: removeEndnotes(result).notes };
}

function readUsfmBible(books: readonly string[]): Reading {
  const verses: Verse[] = [];
  const skipped: string[] = [];
  const notes: FoundNote[] = [];
  for (const usfm of books) {
    const code = /^\uFEFF?\s*\\id\s+(\w{3})/.exec(usfm)?.[1]?.toUpperCase() ?? "";
    const book = BOOK_CODES.indexOf(code) + 1;
    if (book === 0) {
      if (/\\v\s/.test(usfm)) skipped.push(code || "sem nome");
      continue;
    }
    const own: UsfmNote[] = [];
    try {
      for (const { chapter, verse, text, end, strong } of parseUsfm(usfm, (note) => own.push(note))) verses.push({ bcv: encodeBcv(book, chapter, verse), text, ...(end && { end: encodeBcv(book, chapter, end) }), ...(strong && { strong }) });
      for (const { chapter, verse, text, at } of own) {
        const bcv = chapter ? encodeBcv(book, chapter, verse) : null;
        notes.push({ place: bcv, book, text, ...(bcv !== null && at !== undefined && { call: { in: { bcv }, at } }) });
      }
    } catch (error) {
      throw new ImportError(`Não consegui ler ${getBook(book).name}, então nada foi adicionado. ${(error as Error).message}.`);
    }
  }
  return { verses, joined: 0, loose: 0, skipped, titles: [], dropped: [], notes };
}

function unzip({ name, bytes }: SourceFile): string[] {
  let size = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: ({ name, originalSize }) => /\.u?sfm$/i.test(name) && !/(?:^|\/)(?:__MACOSX\/|\.)/.test(name) && (size += originalSize) <= MAX_BYTES,
    });
  } catch {
    throw new ImportError(`Não consegui abrir “${name}”. O arquivo pode estar incompleto.`);
  }
  if (size > MAX_BYTES) throw new ImportError(`“${name}” é grande demais para ser uma Bíblia.`);
  if (Object.keys(files).length === 0) throw new ImportError(`“${name}” não traz arquivos USFM.`);
  return Object.values(files).map(decodeText);
}

/** Números marcados no arquivo, ou, sem eles, um versículo por linha: vale a leitura que achar mais. */
function readDocument(document: HtmlDocument, language: "pt" | "en"): Reading {
  const marked = readMarkedBible(document, language);
  const lines = document.blocks.flatMap((block) => (block.note ? [] : [`${block.kind === "heading" ? "# " : ""}${block.pieces.map((piece) => ("text" in piece ? piece.text.replace(/\n/g, " ") : piece.kind === "break" ? "\n" : " ")).join("")}`]));
  const text = readTextBible(lines.join("\n"), language);
  if (text.verses.length > marked.verses.length * 1.05) {
    const loose = document.blocks.filter(({ note }) => note).map((block): FoundNote => ({ place: null, book: null, text: tidy(plainText(block)) }));
    return { ...text, notes: [...text.notes, ...loose] };
  }
  return { joined: 0, loose: 0, ...marked };
}

const label = ({ bcv }: Verse) => formatReference({ refStart: bcv, refEnd: bcv });

/** Todos os arquivos formam uma Bíblia só. */
export function readBibleFiles(files: readonly SourceFile[]): Omit<Reading, "notes"> & { notes: BibleNote[]; doubts: Doubt[]; language: string } {
  const usfm: string[] = [];
  const texts: string[] = [];
  const documents: HtmlDocument[] = [];
  for (const file of files) {
    if (/\.zip$/i.test(file.name)) usfm.push(...unzip(file));
    else if (file.document) documents.push(file.document);
    else {
      const text = decodeText(file.bytes);
      if (text.includes("\0")) throw new ImportError(`“${file.name}” não é um arquivo de texto.`);
      (/\.u?sfm$/i.test(file.name) ? usfm : texts).push(text);
    }
  }
  if ([usfm, texts, documents].filter((list) => list.length > 0).length > 1) throw new ImportError("Escolha arquivos de um só tipo.");
  // O que o arquivo declara às vezes está errado: as palavras decidem.
  const sources = documents.length > 0 ? documents.map(({ blocks }) => blocks.map(plainText).join(" ")) : texts.length > 0 ? texts : usfm;
  const language = guessLanguage([sources.map((text) => text.slice(0, 200_000)).join(" ").slice(0, 400_000)]) ?? "pt";
  const names = language === "en" ? "en" : "pt";
  const parts = usfm.length > 0 ? [readUsfmBible(usfm)] : [...texts.map((text) => readTextBible(text, names)), ...documents.map((document) => readDocument(document, names))];
  const found = parts.flatMap((part) => part.notes);
  const { verses, doubts } = settleRepeats(parts.flatMap((part) => part.verses), found);
  if (!verses.some(({ bcv }) => bcv % 1000 > 0)) throw new NotBibleError("Não encontrei capítulos e versículos neste arquivo.");
  // Poucas repetições são descuido da edição; muitas são duas Bíblias misturadas.
  if (doubts.length > Math.max(files.length > 1 ? 0 : 30, verses.length * 0.03)) {
    throw new ImportError(`${files.length > 1 ? "Estes arquivos trazem" : "Este arquivo traz"} mais de um texto para ${doubts.length.toLocaleString("pt-BR")} ${doubts.length === 1 ? "versículo" : "versículos"}, como ${label(doubts[0]!.kept)}. ${files.length > 1 ? "Escolha os arquivos de uma Bíblia só." : "Parece ter duas Bíblias juntas."}`);
  }
  for (const { kept, other } of doubts) found.push({ place: kept, book: decodeBcv(kept.bcv).book, text: `Outro texto para este versículo, no mesmo arquivo: “${other}”` });
  const sum = (key: "joined" | "loose") => parts.reduce((total, part) => total + part[key], 0);
  return { verses, joined: sum("joined"), loose: sum("loose"), skipped: parts.flatMap((part) => part.skipped), titles: parts.flatMap((part) => part.titles), dropped: parts.flatMap((part) => part.dropped), doubts, notes: settleNotes(found), language };
}

/** Se um arquivo escolhido como material é, na verdade, uma Bíblia: quase só versículos, em sequência. */
export function looksLikeBible(source: string | HtmlDocument): boolean {
  const { verses, joined, loose } = typeof source === "string" ? readTextBible(source) : readDocument(source, "pt");
  if (verses.length < 25 || joined > verses.length * 0.1 || loose > verses.length * 0.1) return false;
  const following = verses.filter(({ bcv }, i) => i === 0 || bcv === (verses[i - 1]!.end ?? verses[i - 1]!.bcv) + 1 || bcv % 1000 === 1).length;
  const length = verses.reduce((sum, { text }) => sum + text.length, 0) / verses.length;
  if (typeof source !== "string") {
    // Um livro que só cita um capítulo inteiro continua sendo um livro.
    const whole = source.blocks.reduce((sum, block) => sum + (block.note ? 0 : plainText(block).length), 0);
    // O que vem depois do último versículo citado cai nele: um texto longo demais não é versículo.
    const quoted = verses.reduce((sum, { text }) => sum + (text.length <= 700 ? text.length : 0), 0);
    if (quoted < whole * 0.4) return false;
  }
  // O maior versículo passa de 400 letras, mas a média fica perto de 130.
  return following > verses.length * 0.9 && length < 260;
}

// ---------------------------------------------------------------- conferência

const hashOf = (files: readonly SourceFile[]) => {
  // O prefixo separa esta Bíblia da mesma obra baixada do catálogo.
  const hash = createHash("sha256").update(OWN_BIBLE);
  for (const digest of files.map(({ bytes }) => createHash("sha256").update(bytes).digest("hex")).sort()) hash.update(digest);
  return hash.digest("hex");
};

const list = new Intl.ListFormat("pt-BR", { type: "conjunction" });
const testaments = [{ name: "Antigo Testamento", first: 1, last: 39 }, { name: "Novo Testamento", first: 40, last: 66 }] as const;

export function checkBible(files: readonly SourceFile[]): BibleCheck {
  const { verses, joined, skipped, titles, dropped, notes, doubts, language } = readBibleFiles(files);
  // Um versículo tem perto de 130 letras. Com mais de 500 em média, é um comentário que segue a ordem da Bíblia.
  if (verses.length >= 25 && verses.reduce((sum, { text }) => sum + text.length, 0) > verses.length * 500) throw new NotBibleError("Este arquivo parece um comentário, não uma Bíblia.");
  const found = new Map<number, Map<number, Set<number>>>();
  for (const { bcv, end = bcv } of verses) {
    const { book, chapter, verse } = decodeBcv(bcv);
    const chapters = found.get(book) ?? new Map<number, Set<number>>();
    const present = chapters.get(chapter) ?? new Set<number>();
    for (let item = verse; item <= verse + end - bcv; item++) present.add(item);
    found.set(book, chapters.set(chapter, present));
  }

  const missing: string[] = [];
  const warnings: string[] = [];
  const details: string[] = [];
  // Um testamento quase inteiro deveria estar inteiro; uma coleção de poucos livros, não.
  for (const { first, last } of testaments) {
    const books = BOOKS.slice(first - 1, last);
    const absent = books.filter(({ number }) => !found.has(number));
    if (absent.length < books.length * 0.3) missing.push(...absent.map(({ name }) => name));
  }
  for (const [book, chapters] of found) {
    const { name, chapters: expected } = getBook(book);
    if (Math.max(...chapters.keys()) > expected) {
      warnings.push(`${name} vai até o capítulo ${Math.max(...chapters.keys())}, e não ${expected}: a numeração é diferente, e a comparação com outras traduções pode desalinhar.`);
    }
    for (let chapter = 1; chapter <= expected; chapter++) {
      const present = chapters.get(chapter);
      if (!present) {
        missing.push(`${name} ${chapter}`);
        continue;
      }
      // Até o último da edição ou o que toda edição completa traz, o que for maior.
      const end = Math.max(...present, fullChapter(book, chapter));
      for (let verse = 1; verse <= end; verse++) {
        if (present.has(verse)) continue;
        const start = verse;
        while (verse < end && !present.has(verse + 1)) verse++;
        missing.push(formatReference({ refStart: encodeBcv(book, chapter, start), refEnd: encodeBcv(book, chapter, verse) }));
      }
    }
  }
  if (skipped.length > 0) warnings.push(`${skipped.length === 1 ? "Um livro ficou" : `${skipped.length} livros ficaram`} de fora, porque o app só tem os 66 livros do cânon protestante: ${skipped.join(", ")}.`);
  const examples = (items: readonly string[]) => items.slice(0, 3).map((item) => `“${item.length > 60 ? `${item.slice(0, 60)}…` : item}”`).join(", ");
  if (titles.length > 0) details.push(`${titles.length.toLocaleString("pt-BR")} ${titles.length === 1 ? "título ficou" : "títulos ficaram"} de fora do texto dos versículos: ${examples(titles)}.`);
  const own = notes.length - doubts.length;
  if (own > 0) details.push(`${own.toLocaleString("pt-BR")} ${own === 1 ? "nota vem junto e fica" : "notas vêm junto e ficam"} em Materiais, fora do texto bíblico.`);
  if (dropped.length > 0) warnings.push(`${dropped.length.toLocaleString("pt-BR")} ${dropped.length === 1 ? "trecho ficou" : "trechos ficaram"} de fora, sem versículo certo: ${examples(dropped)}.`);
  const units = verses.filter(({ end }) => end).length;
  if (units > 0) details.push(`${units.toLocaleString("pt-BR")} ${units === 1 ? "texto une" : "textos unem"} mais de um versículo, como nesta edição.`);
  if (joined > 0) warnings.push(`${joined.toLocaleString("pt-BR")} ${joined === 1 ? "linha sem número foi juntada" : "linhas sem número foram juntadas"} ao versículo anterior.`);

  const books = [...found.keys()];
  const whole = testaments.find(({ first, last }) => books.length === last - first + 1 && books.every((book) => book >= first && book <= last));
  const coverage = books.length === 66 ? "Bíblia completa" : whole ? whole.name : books.length <= 3 ? list.format(books.map((book) => getBook(book).name)) : `${books.length} livros`;
  const sample = [43003016, 45008028, 19023001].flatMap((bcv) => verses.find((item) => item.bcv === bcv) ?? [])[0] ?? verses.find(({ bcv }) => bcv % 1000 > 0)!;
  const [file] = files;
  return {
    hash: hashOf(files),
    title: files.length === 1 && file!.document?.title ? file!.document.title : files.length === 1 ? file!.name.replace(/\.[^.]+$/, "").replace(/_+/g, " ").trim() : "",
    language,
    coverage,
    books: books.length,
    chapters: [...found.values()].reduce((sum, { size }) => sum + size, 0),
    verses: verses.reduce((sum, { bcv, end = bcv }) => sum + (bcv % 1000 > 0 ? end - bcv + 1 : 0), 0),
    missing: missing.slice(0, MISSING_LIMIT),
    missingTotal: missing.length,
    warnings,
    details,
    doubts: doubts[0] ? { total: doubts.length, label: label(doubts[0].kept), kept: doubts[0].kept.text, other: doubts[0].other, others: doubts.slice(1, 5).map(({ kept }) => label(kept)) } : null,
    suspect: findSuspects(verses),
    sample: { label: formatReference({ refStart: sample.bcv, refEnd: sample.bcv }), text: sample.text },
  };
}

const CALL = /\[\s*[a-z]{1,3}\s*\]/g;

function findSuspects(verses: readonly Verse[]): Suspect | null {
  const long = verses.filter(({ text, end }) => !end && text.length > LONGEST).sort((a, b) => b.text.length - a.text.length);
  const marked = verses.filter((verse) => !long.includes(verse) && (verse.text.match(CALL)?.length ?? 0) >= 4);
  const [first, ...others] = [...long, ...marked];
  if (!first) return null;
  const { text } = first;
  const ending = long.length > 0;
  // Um pedaço que caiba em duas linhas, sem cortar palavras.
  const at = ending ? text.length - 130 : Math.max(0, text.search(CALL) - 40);
  const start = at > 0 ? text.indexOf(" ", at) + 1 : 0;
  const end = ending || start + 130 >= text.length ? text.length : text.lastIndexOf(" ", start + 130);
  return {
    total: others.length + 1,
    label: label(first),
    text: `${start > 0 ? "…" : ""}${text.slice(start, end)}${end < text.length ? "…" : ""}`,
    ending,
    others: others.slice(0, 4).map(label),
  };
}

export interface BibleChoice {
  title: string;
  language: string;
  /** O da conferência. */
  hash: string;
}

/** Grava a Bíblia conferida, inteira ou nada. Com o nome de outra que a pessoa já trouxe, toma o lugar dela. */
export function addBible(library: Db, files: readonly SourceFile[], { title, language, hash }: BibleChoice, corrector?: VerseCorrector): { title: string; replaced: boolean; notes: number } {
  const name = normalizeText(title).trim();
  if (!name) throw new ImportError("Dê um nome à Bíblia.");
  if (hashOf(files) !== hash) throw new ImportError("O arquivo mudou depois da conferência. Escolha-o de novo.");
  const { verses, notes } = readBibleFiles(files);
  // Os grifos dependem da chave: o mesmo arquivo com outro nome continua sendo a mesma obra.
  const same = library.prepare("SELECT key FROM resources WHERE kind = 'bible' AND hash = ?").pluck().get(hash) as string | undefined;
  const key = same ?? OWN_BIBLE + foldText(name);
  const before = library.prepare("SELECT title FROM resources WHERE key = ?").pluck().get(key) as string | undefined;
  const { blocks, calls } = toBlocks(notes, language);
  const reading = { verses, pairs: joinedVerses(verses), calls, notes: blocks };
  const corrected = corrector?.(key, reading);
  const read = corrected ?? reading;
  replaceResource(library, { key, kind: "bible", title: name, language, license: "", attribution: "", sourceUrl: "", hash }, (id) => {
    insertVerses(library, id, read.verses);
    insertVerseMap(library, id, read.pairs);
    setSources(library, id, READER, sourcesOf(files));
    saveNotes(library, { key, title: name, before, language, hash }, read.notes);
    insertNoteCalls(library, id, read.calls);
    setCover(library, notesKey(key), coverOf(files));
  });
  corrected?.settle();
  return { title: name, replaced: before !== undefined, notes: notes.length };
}
