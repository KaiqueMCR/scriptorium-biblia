import { chapterRange, decodeBcv, encodeBcv, getBook, lastVerse, parseHeading, type Passage } from "@scriptorium/core";
import type { TextBlock } from "./markdown.ts";

export interface LinkedNote {
  anchor: Passage | null;
  /** Abre um trecho: é um título, com o seu nível. */
  heading?: number;
  /** É a nota de um versículo, mesmo que o arquivo a tenha marcado como título. */
  note?: true;
}

interface Address {
  chapter: number;
  verse: number;
  toChapter: number;
  toVerse: number;
}

/** "* 1.3-6 Mulheres…", "14:15,16 atacou…". Um endereço sozinho é uma célula de tabela. */
const NOTE = /^[*•·†\s]*(\d{1,3})\s?[:.]\s?(\d{1,3})(?!\d)((?:\s?[-–—,]\s?(?:\d{1,3}\s?[:.]\s?)?\d{1,3}(?!\d))*)[a-d]?(?!\p{L})(?=.*\p{L}{2})/su;
/** "* 12,13 Uma carta…", nos livros de um capítulo só. */
const VERSE = /^[*•·†\s]*(\d{1,2})(?![\d:.])((?:\s?[-–—,]\s?\d{1,2}(?!\d))*)\s+["“‘([]*\p{L}/u;
/** "A. Seu nascimento (1:1—2:23)": uma linha do esboço, que abre o trecho. */
const OUTLINE = /^(?:([IVXL]+)|([A-Z])|(\d{1,2})|([a-z]))[.)]\s+\S.*\(([^()]+)\)\W*$/su;

function addressIn(text: string, single: boolean): Address | null {
  const full = NOTE.exec(text);
  const bare = !full && single ? VERSE.exec(text) : null;
  if (!full && !bare) return null;
  const chapter = full ? Number(full[1]) : 1;
  const verse = Number(full ? full[2] : bare![1]);
  let [toChapter, toVerse] = [chapter, verse];
  for (const [, c, v] of (full ? full[3]! : bare![2]!).matchAll(/(?:(\d{1,3})\s?[:.]\s?)?(\d{1,3})/g)) {
    const [nextChapter, nextVerse] = [c ? Number(c) : toChapter, Number(v)];
    // "1.14; 16" ou "2:10,3" já não continua o endereço.
    if (nextChapter * 1000 + nextVerse < toChapter * 1000 + toVerse) break;
    [toChapter, toVerse] = [nextChapter, nextVerse];
  }
  return { chapter, verse, toChapter, toVerse };
}

const at = ({ chapter, verse }: Pick<Address, "chapter" | "verse">) => chapter * 1000 + verse;
const isCapitals = (text: string) => text.length <= 100 && !/\p{Ll}/u.test(text) && (text.match(/\p{Lu}/gu)?.length ?? 0) >= 4;

/**
 * Notas versículo a versículo, como as de uma Bíblia de estudo: cada uma começa pelo capítulo e versículo,
 * e o nome do livro só aparece quando ele muda, às vezes numa linha comum.
 * A ordem dos endereços decide: um livro começa no capítulo 1, depois de anunciado, e só avança.
 * Null quando o arquivo não é assim. `first` é o livro de que o arquivo inteiro fala, quando ele diz.
 */
export function verseNotes(blocks: readonly TextBlock[], language: "pt" | "en", first?: number): LinkedNote[] | null {
  const full = blocks.map(({ text }) => addressIn(text, false));
  const total = full.filter(Boolean).length;
  if (total < 50 || total < blocks.length * 0.2) return null;
  const titles = blocks.map(({ kind, text }, i) => {
    if (text.length > 60 || full[i] || kind === "quote") return 0;
    const place = parseHeading(text, { language });
    const start = place && decodeBcv(place.refStart);
    return start?.chapter === 0 ? start.book : 0;
  });
  // "Mateus", "Marcos" e "Lucas" seguidos são uma tabela ou uma lista.
  const named = titles.map((book, i) => (blocks[i]!.kind !== "heading" && [titles[i - 1], titles[i + 1]].some((other) => other && other !== book) ? 0 : book));
  // "1 Coríntios" é um livro, não a nota do versículo 1.
  const single = blocks.map(({ text }, i) => full[i] ?? (titles[i] ? null : addressIn(text, true)));

  /** As próximas notas continuam daqui? Uma linha que só começa por uma citação não tem continuação. */
  const continues = (i: number, notes: readonly (Address | null)[]) => {
    let seen = 0, good = 0;
    for (let next = i + 1; next < blocks.length && next < i + 60 && seen < 3; next++) {
      const place = notes[next];
      if (named[next] && blocks[next]!.kind === "heading") break;
      if (!place) continue;
      seen++;
      if (at(place) >= at(notes[i]!) && place.chapter <= notes[i]!.chapter + 1) good++;
    }
    return good >= Math.min(seen, 2);
  };
  /** Até que capítulo vão as notas que começam aqui. */
  const reach = (i: number) => {
    let chapter = 1;
    for (let next = i; next < blocks.length; next++) {
      const place = full[next];
      if (place?.chapter === 1 && chapter > 1 && place.verse <= 5 && continues(next, full)) break;
      if (place?.chapter === chapter + 1 && continues(next, full)) chapter++;
    }
    return chapter;
  };

  const result: LinkedNote[] = blocks.map(() => ({ anchor: null }));
  let book = first ?? 0;
  /** A última nota aceita. */
  let last: Address = { chapter: 0, verse: 0, toChapter: 0, toVerse: 0 };
  let anchor: Passage | null = null;
  /** Os livros que uma linha comum nomeou desde a última nota. */
  let waiting: number[] = [];
  let accepted = 0;

  const introduce = (number: number, from: number, to: number) => {
    book = number;
    last = { chapter: 0, verse: 0, toChapter: 0, toVerse: 0 };
    anchor = { refStart: encodeBcv(number, 0, 0), refEnd: encodeBcv(number, 0, 999) };
    for (let i = from; i < to; i++) result[i] = { anchor };
    if (named[from] === number) result[from] = { anchor, heading: blocks[from]!.level ?? 2 };
  };
  const chaptersOf = (number: number) => (number ? getBook(number).chapters : 0);

  for (const [i, block] of blocks.entries()) {
    const { kind, text } = block;
    if (kind === "heading" && !single[i]) {
      if (named[i]) {
        if (named[i] !== book || last.chapter === 0) introduce(named[i]!, i, i + 1);
        else result[i] = { anchor };
        waiting = [];
        continue;
      }
      // Outro título marcado, como "Introdução aos profetas", encerra o livro até a próxima nota dele.
      if (text.length <= 120 && block.level !== null && block.level <= 2) anchor = null;
      result[i] = { anchor };
      continue;
    }
    if (named[i]) waiting.push(i);

    const finished = !book || last.chapter >= chaptersOf(book);
    let place = chaptersOf(book) === 1 ? single[i]! : full[i]!;
    // Um livro novo: alguém o anunciou, o anterior acabou e a contagem volta ao começo.
    if (finished && waiting.length > 0) {
      const opening = full[i];
      if (opening?.chapter === 1 && opening.verse <= 10 && continues(i, full)) {
        const end = reach(i);
        const fits = waiting.filter((from) => named[from] !== book && chaptersOf(named[from]!) >= end);
        const best = fits.find((from) => chaptersOf(named[from]!) === end) ?? fits.at(-1);
        if (best !== undefined) {
          const number = named[best]!;
          const from = fits.find((other) => named[other] === number && blocks[other]!.page === block.page) ?? fits.findLast((other) => named[other] === number)!;
          introduce(number, from, i);
          place = opening;
        }
      } else if (!opening && single[i] && single[i]!.verse <= 5 && i - waiting.at(-1)! <= 3 && chaptersOf(named[waiting.at(-1)!]!) === 1 && named[waiting.at(-1)!] !== book) {
        introduce(named[waiting.at(-1)!]!, waiting.at(-1)!, i);
        place = single[i]!;
      }
    }
    // 2 e 3 João às vezes seguem 1 João sem nome nenhum: só a contagem volta ao 1.
    const bare = !full[i] && single[i]?.verse === 1 ? single[i]! : null;
    if (bare && book && finished && book < 66 && chaptersOf(book + 1) === 1 && last.verse >= lastVerse(book, chaptersOf(book)) - 3 && continues(i, single)) {
      introduce(book + 1, i, i);
      place = bare;
    }

    const valid = book > 0 && place && place.chapter <= chaptersOf(book) && place.verse >= 1 && place.verse <= lastVerse(book, place.chapter) + 1;
    const notes = chaptersOf(book) === 1 ? single : full;
    const ahead = valid && place.chapter > last.chapter;
    // No mesmo capítulo, uma nota fora de ordem ainda é uma nota; em outro, só se as próximas a seguirem.
    if (valid && (place.chapter === last.chapter || (ahead && continues(i, notes)))) {
      const end = place.toChapter <= chaptersOf(book) ? place : { toChapter: place.chapter, toVerse: place.verse };
      anchor = { refStart: encodeBcv(book, place.chapter, place.verse), refEnd: encodeBcv(book, end.toChapter, end.toVerse) };
      if (last.chapter === 0) openSections(i, anchor);
      if (ahead || at(place) >= at(last)) last = place;
      waiting = [];
      accepted++;
      result[i] = { anchor, note: true };
      continue;
    }

    const section: ReturnType<typeof sectionAt> = anchor && last.chapter > 0 ? sectionAt(i) : null;
    if (section && section.anchor.refStart >= encodeBcv(book, last.chapter, 0) && decodeBcv(section.anchor.refStart).chapter <= last.chapter + 1) {
      anchor = section.anchor;
      result[i] = section;
      continue;
    }
    // Um quadro ou a bibliografia no meio das notas não é da última nota: fala do capítulo.
    if (anchor && last.chapter > 0 && isCapitals(text)) {
      const { start, end } = chapterRange(book, last.chapter);
      anchor = { refStart: start, refEnd: end };
    }
    result[i] = { anchor };
  }
  return accepted >= total * 0.8 ? result : null;

  function sectionAt(i: number): { anchor: Passage; heading: number } | null {
    const { kind, text } = blocks[i]!;
    const found = kind === "quote" || text.length > 200 ? null : OUTLINE.exec(text);
    if (!found) return null;
    // "12-17", num livro de um capítulo só, são versículos.
    const place = parseHeading(chaptersOf(book) === 1 && !/[:.]/.test(found[5]!) ? `1:${found[5]}` : found[5]!, { language, context: { book } });
    if (!place || decodeBcv(place.refStart).book !== book || decodeBcv(place.refStart).verse === 0) return null;
    return { anchor: place, heading: found[1] ? 3 : found[2] ? 4 : found[3] ? 5 : 6 };
  }

  /** As linhas do esboço logo acima da primeira nota já são títulos do texto, não da introdução. */
  function openSections(i: number, note: Passage): void {
    for (let above = i - 1; above >= 0 && result[above]!.heading === undefined; above--) {
      const section = sectionAt(above);
      if (!section || section.anchor.refStart !== note.refStart) return;
      result[above] = section;
    }
  }
}
