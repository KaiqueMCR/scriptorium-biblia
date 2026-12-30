import { type Bcv, decodeBcv, encodeBcv, findReferences, getBook, outsideBook, parseHeading } from "@scriptorium/core";
import type { StrongMark } from "@scriptorium/db";
import { pointIn } from "./align.ts";
import type { FoundNote } from "./bible-notes.ts";
import { removeEndnotes, type Stray } from "./endnotes.ts";
import { type HtmlBlock, type HtmlDocument, isLinkList, type Mark, noteText, plainText, tidy } from "./html.ts";

export interface Verse {
  bcv: Bcv;
  text: string;
  /** Último versículo, quando a edição une vários num texto só, como "2-3". */
  end?: Bcv;
  /** Os números Strong, quando o arquivo os traz. */
  strong?: StrongMark[];
}

export interface MarkedReading {
  verses: Verse[];
  /** Títulos entre os versículos, deixados de fora. */
  titles: string[];
  /** Trechos sem lugar certo, deixados de fora. */
  dropped: string[];
  /** Livros que o app não tem. */
  skipped: string[];
  notes: FoundNote[];
}

interface Numbered {
  mark: Mark;
  from: number;
  to: number;
}

const ENDED = /[.!?…:;][”"’'»)\]]*$/;
/** "Gênesis 2" ou "2", num parágrafo comum: o que vem embaixo não continua uma frase. */
const CHAPTER = /^(?:[1-3]\s?)?(?:\p{Lu}[\p{L}. ]{0,30}\s)?\d{1,3}$/u;
/** Só o fim de uma frase, sem "," ou ";". */
const SENTENCE = /[.!?…][”"’'»)\]]*$/;
const SALMOS = 19;
/** "LIVRO II (Salmos 42–72)", entre um salmo e outro. */
const PSALM_BOOK = /^livro\s+(?:[ivx]+|\d|primeiro|segundo|terceiro|quarto|quinto)\b/i;

/** "Salmo de Davi" ou "Ao mestre de canto": o título antigo, que é do próprio salmo. */
const PSALM_TITLE = /(?:^|[^\p{L}])(?:salmo|c[âa]ntico|masquil|mict[ãa][om]?|ora[çc][ãa]o|hino|davi|asafe|cor[áa]|salom[ãa]o|mois[ée]s|cantor-mor|mestre de (?:canto|m[úu]sica)|did[áa]tico)(?!\p{L})/iu;

function numberOf(mark: Mark): Numbered | undefined {
  const match = /^[[(]?(\d{1,3})(?:\s?[-–—]\s?(\d{1,3}))?[.:]?[\])]?$/.exec(mark.text);
  if (!match || mark.note) return undefined;
  const from = Number(match[1]);
  const to = Number(match[2] ?? from);
  return to >= from && to - from < 30 ? { mark, from, to } : undefined;
}

/** Quais marcas são versículos: as que aparecem mais e contam de um em um. Um capítulo pode começar no 2, quando o 1 é o próprio capítulo. */
function verseSigns(marks: readonly Numbered[]): Set<string> {
  const groups = Map.groupBy(marks, ({ mark }) => mark.sign);
  const candidates = [...groups].filter(([, list]) => {
    let steps = 0;
    for (const [i, { from }] of list.entries()) if (from <= 2 || from === (list[i - 1]?.to ?? 0) + 1) steps++;
    return list.some(({ from }, i) => i > 0 && from === list[i - 1]!.to + 1) && steps >= list.length * 0.8;
  });
  const isLink = ([, list]: [string, Numbered[]]) => list[0]!.mark.href !== "";
  const plain = candidates.filter((item) => !isLink(item));
  const [main] = (plain.length > 0 ? plain : candidates).sort(([, a], [, b]) => b.length - a.length);
  if (!main) return new Set();

  // A mesma edição pode marcar alguns versículos com outra classe: vale se eles completam a contagem.
  const signs = new Set([main[0]]);
  for (const [sign, list] of groups) {
    if (signs.has(sign) || list.length < 3 || list[0]!.mark.href) continue;
    const own = marks.filter(({ mark }) => mark.sign === main[0] || mark.sign === sign);
    const fitting = own.filter(({ mark, from, to }, i) => mark.sign === sign && (own[i - 1]?.to === from - 1 || own[i + 1]?.from === to + 1)).length;
    if (fitting >= list.length * 0.8) signs.add(sign);
  }
  return signs;
}

/** "(Mt 27.57-61; Lc 23.50-56)" embaixo de um título: as passagens paralelas. */
const parallels = (text: string) => /^\((?=[^()]*\d[.:]\d)[^()]{4,150}\)$/.test(text) && findReferences(text).length > 0;

/** Classes que só servem a títulos: curtas, sem ponto final, entre uma frase completa e um número. Alguns caem no meio de um versículo, antes de uma frase nova. */
function titleStyles(blocks: readonly HtmlBlock[], opens: (block: HtmlBlock) => boolean, holds: (block: HtmlBlock) => boolean): Set<string> {
  const styles = new Map<string, { total: number; fits: number; loose: number; texts: Set<string> }>();
  const texts = blocks.map(plainText);
  const keep = (i: number) => {
    const block = blocks[i]!;
    const entry = styles.get(block.style) ?? { total: 0, fits: 0, loose: 0, texts: new Set<string>() };
    styles.set(block.style, entry);
    entry.total++;
    entry.texts.add(texts[i]!);
    if (holds(block)) return;
    let next = i + 1;
    while (blocks[next] && !holds(blocks[next]!) && (blocks[next]!.style === block.style || parallels(texts[next]!))) next++;
    if (texts[i]!.length <= 150 && !/[.,;]$/.test(texts[i]!) && (i === 0 || blocks[i - 1]!.style === block.style || ENDED.test(texts[i - 1]!) || CHAPTER.test(texts[i - 1]!))) {
      if (!blocks[next] || opens(blocks[next]!)) entry.fits++;
      else if (/^[“‘"(]?\p{Lu}/u.test(texts[next]!)) entry.loose++;
    }
  };
  blocks.forEach((_, i) => keep(i));
  // "Interlúdio" também fica entre versículos, mas se repete: é texto, e não título.
  return new Set([...styles].flatMap(([style, { total, fits, loose, texts }]) => (total >= 5 && fits >= total * 0.7 && fits + loose >= total * 0.85 && texts.size > total * 0.5 ? [style] : [])));
}

const ORDINALS = ["primeir", "segund", "terceir"];
const WORKS = /(?:^|\s)(?:livro|carta|ep[íi]stola|evangelho)(?=\s|$)|^[oa]s?\s+(?:atos|lamenta[çc][õo]es|apocalipse)(?=\s|$)/iu;
/** O que só enfeita o nome do livro, no começo do título. */
const FORMAL = /^(?:(?:[oa]s?|d[eoa]s?|aos?|às?|primeir[oa]|segund[oa]|terceir[oa]|quart[oa]|quint[oa]|[1-5][.ºª]*|I{1,3}|livro|carta|ep[íi]stola|evangelho|universal|geral|ap[óo]stolo|profeta|s[ãa]o|paulo|mois[ée]s|chamad[oa]),?(?:\s+|$))+/iu;

/** "O Primeiro Livro de Moisés, chamado GÊNESIS" ou "Primeira Carta do Apóstolo Paulo aos CORÍNTIOS". */
export function formalTitle(title: string, language: "pt" | "en"): number | null {
  const text = title.replace(/\s+/g, " ").trim();
  if (!WORKS.test(text)) return null;
  const name = text.replace(FORMAL, "").replace(/^(atos|lamenta[çc][õo]es|apocalipse)\s.*$/iu, "$1");
  const [, word, digit] = /^(?:[oa]\s+)?(?:(primeir|segund|terceir)[oa]|([1-3]|I{1,3})[.ºª]*)\s/iu.exec(text) ?? [];
  const number = word ? ORDINALS.indexOf(word.toLowerCase()) + 1 : digit && /i/i.test(digit) ? digit.length : Number(digit ?? 0);
  // "Segunda Epístola de João" é 2 João; "Segundo Livro de Moisés, chamado Êxodo" é só Êxodo.
  const place = (number > 0 && parseHeading(`${number} ${name}`, { language })) || parseHeading(name, { language });
  const { book, chapter } = place ? decodeBcv(place.refStart) : { book: 0, chapter: 1 };
  return chapter === 0 ? book : null;
}

/** Um capítulo de dois algarismos pode vir partido, "1" e "0": vale juntar quando completa a contagem. */
function joinDigits(blocks: readonly HtmlBlock[]): HtmlBlock[] {
  const last = new Map<string, number>();
  return blocks.map((block) => {
    const marks = block.pieces.filter((piece) => piece.kind !== "text" || piece.text.trim());
    const [first, second] = marks;
    if (first?.kind !== "mark" || !/^\d{1,3}$/.test(first.text) || first.href) return block;
    const before = last.get(first.sign) ?? 0;
    const whole = second?.kind === "mark" && second.sign === first.sign && /^\d{1,2}$/.test(second.text) ? first.text + second.text : "";
    const joined = Number(whole) === before + 1 && Number(first.text) !== before + 1;
    last.set(first.sign, Number(joined ? whole : first.text));
    return joined ? { ...block, pieces: block.pieces.flatMap((piece) => (piece === second ? [] : [piece === first ? { ...first, text: whole } : piece])) } : block;
  });
}

/** Uma Bíblia em que os números dos versículos vêm marcados, como em quase todo EPUB. */
export function readMarkedBible({ blocks: all }: Pick<HtmlDocument, "blocks">, language: "pt" | "en"): MarkedReading {
  const blocks = joinDigits(all.filter((block) => !block.note && !isLinkList(block)));
  const numbered = new Map<Mark, Numbered>();
  for (const { pieces } of blocks) {
    for (const piece of pieces) {
      const number = piece.kind === "mark" ? numberOf(piece) : undefined;
      if (number) numbered.set(number.mark, number);
    }
  }
  const signs = verseSigns([...numbered.values()]);
  const isVerse = (mark: Mark) => numbered.has(mark) && signs.has(mark.sign);
  const order = [...numbered.values()].filter(({ mark }) => isVerse(mark));
  const holds = ({ pieces }: HtmlBlock) => pieces.some((piece) => piece.kind === "mark" && isVerse(piece));
  const first = ({ pieces }: HtmlBlock) => pieces.find((piece) => piece.kind === "mark" || (piece.kind === "text" && piece.text.trim()));
  const pages = new Set(blocks.filter(holds).map(({ page }) => page));
  const opens = (block: HtmlBlock) => {
    const piece = first(block);
    return block.kind === "heading" || (piece?.kind === "mark" && !piece.raised) || (piece?.kind === "mark" && isVerse(piece));
  };
  const titled = titleStyles(blocks.filter(({ page, kind }) => pages.has(page) && kind !== "heading"), opens, holds);

  let titleBefore = false;
  /** Classes que já serviram a subtítulos em outros livros: "Davi confia em Deus" não é o título antigo do salmo. */
  const editorial = new Set<string>();

  /** Um parágrafo todo em negrito, sem ponto final, entre uma frase completa e um versículo. */
  const boldTitle = (i: number) => {
    const block = blocks[i]!;
    const text = plainText(block);
    if (block.lead !== text || text.length > 150 || /[.,;]$/.test(text)) return false;
    let next = i + 1;
    while (blocks[next] && !holds(blocks[next]!) && blocks[next]!.lead === plainText(blocks[next]!)) next++;
    return i > 0 && ENDED.test(plainText(blocks[i - 1]!)) && blocks[next] !== undefined && opens(blocks[next]!) && blocks.filter((other) => other.lead === text && plainText(other) === text).length <= 2;
  };

  const verses: Verse[] = [];
  const titles: string[] = [];
  const dropped: string[] = [];
  const strays: Stray[] = [];
  const skipped: string[] = [];
  let book: number | undefined;
  let chapter: number | undefined;
  /** O último capítulo deste livro que trouxe versículos. */
  let done = 0;
  let last = 0;
  let current: Verse | undefined;
  /** Texto no começo de uma página nova: só é do versículo aberto se ele ficou no meio da frase. */
  let held: string | undefined;
  let passed = 0;
  const notes: FoundNote[] = [];
  /** As chamadas do texto que ainda não se sabe de quem é. */
  let waiting: { note: FoundNote; at: number }[] = [];
  /** A chamada num título não é do versículo de cima: vale o capítulo, ou o endereço que a nota trouxer. */
  const aside = ({ pieces }: HtmlBlock) => {
    if (book === undefined) return;
    for (const piece of pieces) if (piece.kind === "mark" && piece.note) notes.push({ place: chapter ? encodeBcv(book, chapter, 0) : null, book, text: noteText(piece) });
  };

  let page = -1;
  /** Blocos com classe própria de texto bíblico: numa página nova, continuam o versículo aberto. */
  const carrying = new Set(blocks.filter(holds).flatMap(({ style }) => (/\.\S/.test(style) ? [style] : [])));
  let carried = false;
  const settle = (fits: boolean) => {
    const source = held ?? "";
    const text = tidy(source);
    held = undefined;
    const calls = waiting;
    waiting = [];
    if (!text) return;
    if (fits && current && (carried || /^\p{Ll}/u.test(text) || !SENTENCE.test(tidy(current.text)))) {
      const start = current.text.length + 1;
      current.text += ` ${text}`;
      for (const { note, at } of calls) {
        note.place = current;
        const point = pointIn(source, at, text);
        if (point !== undefined) note.call = { in: current, at: start + point };
      }
    } else {
      strays.push({ at: verses.length, text });
      if (current && pages.has(page)) dropped.push(text);
    }
  };
  const append = (raw: string) => {
    // O sinal de parágrafo das edições antigas.
    const text = raw.replace(/¶\s?/g, "");
    if (held !== undefined) held += text;
    else if (current) current.text += text;
  };
  /** Onde acaba o primeiro bloco depois do número do salmo, e a classe dele. */
  let heading: { end: number; style: string; second?: string } | undefined;
  const enter = (number: number) => {
    heading = undefined;
    settle(number === (chapter ?? 0) + 1);
    chapter = number;
    last = 0;
    // O que vem antes do versículo 1 é o título de um salmo; sem o número 1, é o próprio versículo 1.
    verses.push((current = { bcv: encodeBcv(book!, number, 0), text: "" }));
  };
  const canEnter = (number: number, next: number | undefined) => {
    if (book === undefined || number < 1 || number > getBook(book).chapters + 1 || (next !== undefined && next > 2)) return false;
    if (last > 0 || chapter === undefined) return number > (chapter ?? 0);
    // Um capítulo aberto e ainda sem versículos: o esperado não dá lugar a um salto, como "Sl 53" embaixo de "Salmo 14",
    // e toma o lugar de um, como o "36" que sobrou do índice antes de "Números 1".
    return number === chapter || number === done + 1 || number === chapter + 1 || (number > chapter && chapter !== done + 1);
  };

  for (const [index, block] of blocks.entries()) {
    if (block.page !== page) {
      settle(false);
      page = block.page;
      held = "";
      carried = true;
    }
    const next = order[passed]?.from;
    // "8ᵃ": a chamada não é parte do título nem do número do capítulo.
    const text = plainText({ ...block, pieces: block.pieces.filter((piece) => piece.kind !== "mark" || !piece.note) });
    let start = 0;
    if (!holds(block)) {
      if (text.length <= 80 && (next === undefined || next <= 2)) {
        // "Tobias" depois de Neemias: sem isto, os capítulos dele entrariam em Neemias.
        const other = book === undefined || (chapter ?? 0) >= getBook(book).chapters ? outsideBook(text) : null;
        if (other) {
          settle(false);
          if (!skipped.includes(other)) skipped.push(other);
          book = chapter = undefined;
          current = undefined;
          last = 0;
          continue;
        }
        const name = text.replace(/[\s:–—-]+$/, "");
        // "Segunda Epístola do Apóstolo" num título e "João" no seguinte: sozinho, ele seria o Evangelho.
        const above = blocks[index - 1];
        const split = block.kind === "heading" && above?.kind === "heading" && above.page === block.page ? formalTitle(`${plainText(above)} ${name}`, language) : null;
        const formal = split ?? formalTitle(name, language);
        const place = formal ? { refStart: encodeBcv(formal, 0, 0), refEnd: encodeBcv(formal, 0, 999) } : parseHeading(name, book === undefined ? { language } : { language, context: { book } });
        const from = place && decodeBcv(place.refStart);
        if (from && from.verse === 0 && !/^intro/i.test(text) && (from.chapter === 0 || from.chapter === decodeBcv(place.refEnd).chapter)) {
          if (from.book !== book) {
            settle(false);
            book = from.book;
            current = undefined;
            done = last = 0;
            // Obras de um capítulo só costumam trazer apenas o nome do livro.
            chapter = getBook(book).chapters === 1 ? 1 : undefined;
          }
          if (from.chapter > 0 && canEnter(from.chapter, next)) enter(from.chapter);
          aside(block);
          continue;
        }
      }
      if (/^\d{1,3}$/.test(text) && canEnter(Number(text), next)) {
        enter(Number(text));
        aside(block);
        continue;
      }
    }
    const piece = first(block);
    const opening = piece?.kind === "mark" && !isVerse(piece) && !piece.raised && !piece.href ? numbered.get(piece) : undefined;
    if (opening && canEnter(opening.from, next)) {
      enter(opening.from);
      start = block.pieces.indexOf(opening.mark) + 1;
    } else if (!holds(block) && !(book === SALMOS && last === 0 && chapter && current && block.kind !== "heading" && PSALM_TITLE.test(text) && !editorial.has(block.style) && !PSALM_BOOK.test(text) && !parallels(text)) && (block.kind === "heading" || titled.has(block.style) || boldTitle(index) || (book === SALMOS && text.length <= 80 && PSALM_BOOK.test(text)) || (titleBefore && parallels(text)))) {
      if (current && pages.has(page)) titles.push(text);
      if (book !== undefined && book !== SALMOS && titled.has(block.style)) editorial.add(block.style);
      titleBefore = true;
      aside(block);
      continue;
    }
    titleBefore = false;

    if (held !== undefined && text && !holds(block)) carried &&= carrying.has(block.style);
    let called = false;
    for (const piece of block.pieces.slice(start)) {
      if (piece.kind !== "mark") {
        // "Noemi,[b]a sogra": a chamada fazia as vezes do espaço.
        if (called && piece.kind === "text" && /^\p{L}/u.test(piece.text) && /[,.;:!?]$/.test(held ?? current?.text ?? "")) append(" ");
        called = false;
        append(piece.kind === "text" ? piece.text : " ");
        continue;
      }
      if (piece.note) {
        called = true;
        if (book !== undefined) {
          const note: FoundNote = { place: held === undefined ? (current ?? null) : null, book, text: noteText(piece) };
          notes.push(note);
          if (held !== undefined) waiting.push({ note, at: held.length });
          else if (current) note.call = { in: current, at: current.text.length };
        }
        continue;
      }
      // O 19 com uma classe só dele, no começo do parágrafo, entre o 18 e o 20.
      const own = numbered.get(piece);
      const lone = !isVerse(piece) && own !== undefined && piece === first(block) && !piece.href && last > 0 && own.from === last + 1 && order[passed]?.from === own.to + 1;
      if (!isVerse(piece) && !lone) {
        // Uma chamada sem nota não é texto bíblico; um número comum é.
        if (!/^[†‡*]+$/.test(piece.text) && !(piece.raised && !/\s$/.test(current?.text ?? " "))) append(piece.text);
        continue;
      }
      const { from, to } = numbered.get(piece)!;
      if (!lone) passed++;
      const following = order[passed]?.from;
      const follows = from > last && (last === 0 || from <= last + 2 || following === to + 1);
      if (book === undefined || chapter === undefined || !follows) {
        // A contagem recomeçou sem um capítulo novo: é outra coisa, como um plano de leitura no fim do livro.
        if (from === 1 && following === to + 1 && last > 1) {
          chapter = undefined;
          current = undefined;
        }
        if (current && book !== undefined) dropped.push(`${getBook(book).name} ${chapter ?? "?"}, número ${piece.text}`);
        continue;
      }
      if (last === 0 && from === 2 && current && current.bcv % 1000 === 0 && /\p{L}/u.test(current.text)) {
        // Sem o número 1, o título do salmo e o versículo 1 vêm em blocos de classes diferentes.
        if (book === SALMOS && heading?.second && heading.second !== heading.style) {
          const rest = current.text.slice(heading.end);
          current.text = current.text.slice(0, heading.end);
          verses.push((current = { bcv: current.bcv, text: rest }));
        }
        current.bcv++;
        current.text = current.text.replace(/^\s*1\s?(?=\p{Lu})/u, "");
      }
      settle(from === last + 1);
      last = to;
      done = chapter;
      verses.push((current = { bcv: encodeBcv(book, chapter, from), text: "", ...(to > from && { end: encodeBcv(book, chapter, to) }) }));
    }
    append(" ");
    if (current && current.bcv % 1000 === 0 && held === undefined && text) {
      if (!heading) heading = { end: current.text.length, style: block.style };
      else heading.second ??= block.style;
    }
  }
  settle(false);

  const endnotes = removeEndnotes(verses, strays, notes);
  const used = new Set([...endnotes.strays].map(({ text }) => text));
  const found = [...notes, ...endnotes.notes];
  const cleaned = new Map(verses.map((verse) => [verse as { bcv: Bcv }, { source: verse.text, text: tidy(verse.text).replace(/ (?=[,.;:!?”»)]|’(?!\p{L}))/gu, "") }]));
  for (const note of found) {
    const { source, text } = (note.call && cleaned.get(note.call.in)) ?? {};
    const at = source === undefined ? undefined : pointIn(source, note.call!.at, text!);
    if (at === undefined) delete note.call;
    else note.call!.at = at;
  }
  return {
    notes: found,
    verses: verses.flatMap((verse, i) => {
      const { text } = cleaned.get(verse)!;
      if (!/\p{L}/u.test(text)) return [];
      // "Salmo 32" num plano de leitura ou num índice: não vem nenhum versículo depois.
      if (verse.bcv % 1000 === 0 && Math.floor((verses[i + 1]?.bcv ?? 0) / 1000) !== verse.bcv / 1000) return [];
      if (verse.bcv % 1000 === 0 && decodeBcv(verse.bcv).book !== SALMOS) {
        titles.push(text);
        return [];
      }
      // O mesmo objeto: as chamadas das notas apontam para ele.
      return [Object.assign(verse, { text })];
    }),
    titles,
    dropped: dropped.filter((text) => !used.has(text)),
    skipped,
  };
}
