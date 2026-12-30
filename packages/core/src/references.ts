import { type Bcv, chapterRange, decodeBcv, encodeBcv } from "./bcv.ts";
import { NUMBERED_BOOKS, PLAIN_BOOKS, WORDLIKE } from "./book-names.ts";
import { getBook } from "./books.ts";
import { foldText } from "./text.ts";
import { lastVerse } from "./verse-counts.ts";

export interface Passage {
  refStart: Bcv;
  /** Inclusivo. Capítulo inteiro vai do versículo 0 ao 999. */
  refEnd: Bcv;
}

export interface FoundReference extends Passage {
  /** Posições no texto recebido: text.slice(start, end). */
  start: number;
  end: number;
  /** Depende do trecho comentado, como "v. 31" ou "cap. 5". */
  relative: boolean;
}

/** O trecho que o texto está comentando: completa "v. 31" e "cap. 5". */
export interface ReferenceContext {
  book: number;
  chapter?: number;
}

export interface ParseOptions {
  context?: ReferenceContext;
  /** Em inglês, "Jn" é João; em português, Jonas. */
  language?: "pt" | "en";
}

// ---------------------------------------------------------------- livros

const ACCENTED: Record<string, string> = { a: "aáàâãä", e: "eéêè", i: "iíî", o: "oóôõö", u: "uúûü", c: "cç" };

const key = (name: string) => foldText(name).replace(/\s+/g, "");

function buildAliases(source: Readonly<Record<number, readonly [string, string]>>) {
  const books = new Map<string, { book: number; abbreviation: boolean }>();
  const names: string[] = [];
  for (const [book, lists] of Object.entries(source)) {
    lists.forEach((list, index) => {
      for (const name of list.split("|")) {
        // "Jó" e "Jo" têm a mesma chave; resolveBook separa os dois pelo acento.
        if (name !== "Jó") books.set(key(name), { book: Number(book), abbreviation: index === 1 });
        names.push(foldText(name));
      }
    });
  }
  const pattern = [...new Set(names)]
    .sort((a, b) => b.length - a.length)
    .map((name) => [...name].map((letter) => (letter === " " ? "\\s+" : ACCENTED[letter] ? `[${ACCENTED[letter]}]` : letter)).join(""))
    .join("|");
  return { books, pattern };
}

const plain = buildAliases(PLAIN_BOOKS);
const numbered = buildAliases(NUMBERED_BOOKS);

const ORDINAL = "[123][ªºa°]?(?=[\\s\\p{L}])|I{1,3}(?=[\\s\\p{Lu}])|primeir[ao]|segund[ao]|terceir[ao]";
const LETTER = "(?:(?:carta|ep[ií]stola|livro)\\s+)?(?:de\\s+paulo\\s+)?(?:(?:de|do|aos?|às?)\\s+)?";
const NOT_IN_WORD = "(?<![\\p{L}\\p{M}\\d])";
const WORD_END = "(?![\\p{L}\\p{M}])";
const BOOK_PATTERN = `(?:(?<ordinal>${ORDINAL})\\s*${LETTER}(?<numbered>${numbered.pattern})|(?<plain>${plain.pattern}))${WORD_END}`;

interface BookMatch {
  book: number;
  end: number;
  abbreviation: boolean;
  /** Minúscula ou palavra comum: só vale com capítulo e versículo. */
  doubtful: boolean;
  lower: boolean;
  /** Palavra comum em minúscula: nunca é livro no meio de um texto. */
  word: boolean;
}

// ---------------------------------------------------------------- leitura

const SPACE = "[ \\t\\u00a0]";
const CHAPTER_WORD = "(?:cap[íi]tulos?|caps?\\.?|chapters?|ch\\.)";
const VERSE_WORD = "(?:vers[íi]culos?|versos?|verses?|vv?\\.|vss?\\.)";
const sticky = (pattern: string) => new RegExp(pattern, "iuy");

const RX = {
  book: sticky(BOOK_PATTERN),
  scan: new RegExp(
    `${NOT_IN_WORD}(?:${BOOK_PATTERN}|(?<chapter>${CHAPTER_WORD})(?=\\s*(?:\\d|[ivxlc]+\\b))|(?<verse>${VERSE_WORD})(?=\\s*\\d)|(?<bare>(?<=\\(|(?<!\\p{L})(?:cf|cp|ver|vide|veja|compare)\\.?\\s)\\d{1,3}:[. ]{0,3}\\d))`,
    "giu",
  ),
  gap: sticky(`${SPACE}*\\n?${SPACE}*`),
  // "Jer . 22:30" vem de PDF e de tradução por programa.
  dot: sticky(`\\.|${SPACE}\\.(?=${SPACE}?\\d{1,3}\\s?[:.,]\\s?\\d)`),
  // PDF costuma quebrar o parágrafo logo depois da abreviação: "Mt.\n\n5:13".
  brokenLine: sticky("\\s*\\n\\s*(?=\\d{1,3}[:.,]\\d)"),
  dotSpace: sticky("\\. (?=\\d{1,3}\\s?[:.,]\\s?\\d)"),
  // "Rm 2. 12-16": só quando o que vem depois mostra que é versículo.
  loosePoint: sticky("\\. (?=\\d{1,3}\\s?(?:[-–]\\s?\\d|[),;]))"),
  space: sticky("\\s*"),
  spaces: sticky("\\s+"),
  number: sticky("\\d{1,3}(?!\\d)"),
  roman: sticky("[ivxlc]{1,8}(?![\\p{L}\\p{M}])"),
  chapterWord: sticky(`,?\\s*${CHAPTER_WORD}\\s*`),
  verseWord: sticky(`,?\\s*${VERSE_WORD}\\s*`),
  // "5:. 2" e "5.: 2" são comuns em textos convertidos ou traduzidos por programa.
  colon: sticky(`${SPACE}?(?:\\.{1,3}:${SPACE}?|:[. ]{2,6}|:${SPACE}?)(?=\\d)`),
  point: sticky("\\.(?=\\d)"),
  comma: sticky(",(?=\\d)"),
  part: sticky("[a-d](?![\\p{L}\\p{M}\\d])"),
  following: sticky(`${SPACE}?(ss|ff|s|f)(?![\\p{L}\\p{M}\\d])`),
  // Travessão com espaço separa ideias: "Capítulo 7 — 9:2".
  range: sticky(`(?:${SPACE}?[-‐‑–]\\s?|[—―]\\s?(?=\\d{1,3}[:.]\\d)|[—―]|\\s+(?:a|até|to)\\s+)(?=\\d)`),
  // Os pontos soltos são da mesma origem: "Mt 6:20. ; 19:21".
  list: sticky("(?:\\s*(?:\\.{1,3}\\s*)?[,;]\\s*(?:\\.{1,3}\\s*)?(?:(?:e|and)\\s+)?|\\s+(?:e|and|&)\\s+)(?=\\d|v|c)"),
  // "Rm 8:28, 12 anos depois": o número conta outra coisa.
  countsSomething: sticky("(?:[ºª°%\\d]|[.,:]\\d|\\s+(?!(?:e|a|até|and|to|ss|ff)\\s)\\p{Ll})"),
  // "Salmo 23(22):1": o segundo número é o da numeração católica.
  otherPsalm: sticky(`${SPACE}?\\(\\d{1,3}\\)(?=\\s?[:.,]\\s?\\d)`),
  // "Rm VIII, 28": só em maiúsculas e com o versículo.
  romanVerse: /([IVXLC]{1,8})(?:[:,][ \t\u00a0]?|\.)(?=\d{1,3}(?!\d))/uy,
  // "Daniel 3 vezes ao dia" fala da pessoa.
  counted: sticky("\\s+(?:vezes|anos?|dias?|m[êe]s(?:es)?|horas?|semanas?|homens|filh[oa]s|times|years?|days?|months?|hours?)(?![\\p{L}])"),
  of: sticky("\\s+d[eoa]s?\\s+(?:(?:livro|evangelho|carta|ep[íi]stola)\\s+(?:de|do|segundo|aos?|às?)\\s+)?(?:s[ãa]o\\s+)?"),
  ofThis: sticky("\\s+d[eoa]s?\\s+(?:livro|evangelho|carta|ep[íi]stola|mesm[oa])(?![\\p{L}])"),
};

const CITING = /(?:\(|;\s|(?<!\p{L})(?:ver|veja|cf\.?|cons\.)\s)$/iu;

type Style = ":" | "." | ",";

const validVerse = (book: number, chapter: number, verse: number) => verse >= 1 && verse <= lastVerse(book, chapter);
const validChapter = (book: number, chapter: number) => chapter >= 1 && chapter <= getBook(book).chapters;

export function parseRoman(text: string): number {
  if (!/^(?=.)C?(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})$/i.test(text)) return 0;
  const values = [...text.toUpperCase()].map((letter) => ({ I: 1, V: 5, X: 10, L: 50, C: 100 })[letter]!);
  return values.reduce((sum, value, index) => sum + (value < (values[index + 1] ?? 0) ? -value : value), 0);
}

class Parser {
  private at = 0;
  readonly found: FoundReference[] = [];
  private readonly text: string;
  private readonly options: ParseOptions;
  /** Campo digitado pela pessoa: aceita "os 6" e "rm 8 28". */
  private readonly typed: boolean;

  constructor(text: string, options: ParseOptions, typed: boolean) {
    this.text = text;
    this.options = options;
    this.typed = typed;
  }

  private eat(regex: RegExp): RegExpExecArray | null {
    regex.lastIndex = this.at;
    const match = regex.exec(this.text);
    if (match) this.at = regex.lastIndex;
    return match;
  }

  private sees(regex: RegExp): boolean {
    regex.lastIndex = this.at;
    return regex.test(this.text);
  }

  private number(): number | null {
    const match = this.eat(RX.number);
    return match ? Number(match[0]) : null;
  }

  private add(start: number, refStart: Bcv, refEnd: Bcv, relative: boolean) {
    this.found.push({ start, end: this.at, refStart, refEnd, relative });
  }

  book(): BookMatch | null {
    const from = this.at;
    const match = this.eat(RX.book);
    if (!match) return null;
    const { ordinal, numbered: series, plain: name } = match.groups!;
    const word = (series ?? name)!;
    let result: { book: number; abbreviation: boolean };
    if (series) {
      const digit = /^\d/.test(ordinal!) ? Number(ordinal![0]) : /^i/i.test(ordinal!) ? ordinal!.length : "pst".indexOf(ordinal![0]!.toLowerCase()) + 1;
      const base = numbered.books.get(key(series))!;
      // Só João tem terceira carta. "i pedro" em minúscula não é numeral romano.
      if ((digit === 3 && base.book !== 62) || (/^i/.test(ordinal!) && !this.typed)) {
        this.at = from;
        return null;
      }
      result = { book: base.book + digit - 1, abbreviation: base.abbreviation };
    } else if (/^jó$/i.test(word)) {
      result = { book: 18, abbreviation: false };
    } else {
      result = plain.books.get(key(word))!;
      if (this.options.language === "en" && key(word) === "jn") result = { book: 43, abbreviation: true };
    }
    // "o salmo 23" é a grafia normal em português.
    const lower = !ordinal && /^\p{Ll}/u.test(word) && !/^salmos?$/.test(word);
    const wordlike = !ordinal && WORDLIKE.has(foldText(word)) && !/^êx/i.test(word);
    return {
      ...result,
      end: this.at,
      doubtful: !this.typed && (lower || wordlike),
      lower,
      word: !this.typed && lower && wordlike,
    };
  }

  /** Livro seguido de número. Restaura a posição se não for uma referência. */
  explicit(start: number): boolean {
    this.at = start;
    const book = this.book();
    const isJn = book?.book === 32 && /^jn$/i.test(this.text.slice(start, book.end));
    if (!isJn) return this.withBook(start, book);
    // "Jn 3:16" não existe em Jonas, que só tem 10 versículos ali: é João.
    if (this.withBook(start, book)) {
      const { chapter, verse } = decodeBcv(this.found.at(-1)!.refStart);
      if (this.found.at(-1)!.start !== start || verse <= lastVerse(32, chapter)) return true;
      this.found.pop();
    }
    return this.withBook(start, { ...book, book: 43 });
  }

  /** "(At 2)" e "(Is 36-37; …": entre parênteses, a palavra comum é mesmo um livro. */
  private inParentheses(start: number): boolean {
    return this.text[start - 1] === "(" && /^\s*[);,]/.test(this.text.slice(this.at, this.at + 3));
  }

  private withBook(start: number, book: BookMatch | null): boolean {
    const mark = this.found.length;
    if (book) this.at = book.end;
    if (book && !book.word) {
      // Nome completo com ponto é fim de frase: "O sofrimento de Jó.\n3:1 Amaldiçoou…"
      // Só com "(", ";", "ver" ou "cf." antes é que "(Lucas. 22:20)" vale.
      if (book.abbreviation) {
        if (this.eat(RX.dot)) this.eat(RX.brokenLine);
      } else if (CITING.test(this.text.slice(Math.max(0, start - 8), start))) this.eat(RX.dotSpace);
      const chapterWord = this.eat(RX.chapterWord);
      if (!chapterWord) this.eat(RX.gap);
      if (this.chapters(book.book, start, false, chapterWord !== null)) {
        const [first] = this.found.slice(mark);
        const wholeChapter = decodeBcv(first!.refStart).verse === 0;
        if (!(book.doubtful && wholeChapter) || (!book.lower && this.inParentheses(start))) return true;
      }
    }
    this.found.length = mark;
    this.at = start;
    return false;
  }

  /** Separador entre capítulo e versículo, ou null. */
  private verseSeparator(style?: Style): Style | null {
    if (this.eat(RX.colon) || this.eat(RX.verseWord)) return ":";
    if (style !== "," && this.eat(RX.point)) return ".";
    if ((style === undefined || style === ",") && this.eat(RX.comma)) return ",";
    if (this.typed && style === undefined && /^ \d/.test(this.text.slice(this.at))) {
      this.at++;
      return ":";
    }
    return null;
  }

  /** A partir do número do capítulo. */
  private chapters(book: number, start: number, relative: boolean, roman: boolean): boolean {
    let chapter = this.number();
    const numeral = chapter === null ? this.eat(RX.romanVerse) : null;
    if (numeral) {
      chapter = parseRoman(numeral[1]!);
      const verse = this.number()!;
      if (!chapter || !validChapter(book, chapter) || !validVerse(book, chapter, verse)) return false;
      this.verses(book, chapter, verse, start, relative, ":");
      return true;
    }
    if (chapter === null && roman) chapter = parseRoman(this.eat(RX.roman)?.[0] ?? "");
    if (!chapter || (!this.typed && this.sees(RX.counted))) return false;
    if (book === 19) this.eat(RX.otherPsalm);
    const mark = this.at;
    let separator = this.verseSeparator() ?? (this.eat(RX.loosePoint) ? ":" : null);
    // "Ap 21,22": números seguidos são dois capítulos, não 21:22.
    if (separator === "," && !this.typed && this.number() === chapter + 1 && validChapter(book, chapter + 1)) {
      separator = null;
      this.at = mark;
    } else if (separator === ",") this.at = mark + 1;
    if (separator) {
      const verse = this.number();
      if (verse === null || !validChapter(book, chapter) || !validVerse(book, chapter, verse)) return false;
      this.verses(book, chapter, verse, start, relative, separator);
      return true;
    }
    // Livros de um capítulo só: "Judas 3" é o versículo 3.
    if (getBook(book).chapters === 1 && chapter > 1) {
      if (!validVerse(book, 1, chapter)) return false;
      this.verses(book, 1, chapter, start, relative, ":");
      return true;
    }
    if (!validChapter(book, chapter)) return false;
    this.wholeChapters(book, chapter, start, relative);
    return true;
  }

  private wholeChapters(book: number, first: number, start: number, relative: boolean) {
    const from = chapterRange(book, first).start;
    let last = first;
    let end = chapterRange(book, first).end;
    const before = this.at;
    if (this.eat(RX.range)) {
      const to = this.number();
      const verse = to !== null && this.verseSeparator(":") ? this.number() : null;
      if (to !== null && validChapter(book, to) && (verse === null ? to > first : to >= first && validVerse(book, to, verse))) {
        last = to;
        end = verse === null ? chapterRange(book, to).end : encodeBcv(book, to, verse);
      } else this.at = before;
    }
    this.add(start, from, end, relative);
    this.more(book, last, null, ":", relative);
  }

  private verses(book: number, chapter: number, verse: number, start: number, relative: boolean, style: Style) {
    const refStart = encodeBcv(book, chapter, verse);
    let last = { chapter, verse };
    this.eat(RX.part);
    const following = this.eat(RX.following)?.[1]?.toLowerCase();
    if (following) {
      // "s" é o versículo seguinte; "ss" não diz onde para, então vão só os dois seguintes.
      last = { chapter, verse: Math.min(verse + following.length, lastVerse(book, chapter)) };
    } else {
      const before = this.at;
      if (this.eat(RX.range)) {
        const to = this.rangeEnd(book, chapter, verse, style);
        if (to) last = to;
        else this.at = before;
      }
    }
    this.add(start, refStart, encodeBcv(book, last.chapter, last.verse), relative);
    this.more(book, last.chapter, last.verse, style, relative);
  }

  private rangeEnd(book: number, chapter: number, verse: number, style: Style) {
    const to = this.number();
    if (to === null) return null;
    const separator = this.sees(RX.colon) || (style !== ":" && this.sees(style === "." ? RX.point : RX.comma));
    if (separator) {
      this.verseSeparator(style);
      const end = this.number();
      if (end === null || !validChapter(book, to) || !validVerse(book, to, end)) return null;
      if (to < chapter || (to === chapter && end < verse)) return null;
      this.eat(RX.part);
      return { chapter: to, verse: end };
    }
    // "119:105-7" quer dizer 105-107.
    const digits = String(verse);
    const full = to < verse ? Number(digits.slice(0, -String(to).length) + to) : to;
    if (full <= verse || !validVerse(book, chapter, full)) return null;
    this.eat(RX.part);
    this.eat(RX.following);
    return { chapter, verse: full };
  }

  /** Continuação de lista: "8:28, 30-32; 9:1 e 5". Cada item vira uma referência. */
  private more(book: number, chapter: number, verse: number | null, style: Style, relative: boolean) {
    const before = this.at;
    const separator = this.eat(RX.list)?.[0] ?? (style === "," && this.eat(RX.point)?.[0]);
    if (!separator) return;
    const count = this.found.length;
    if (!this.item(book, chapter, verse, style, relative, separator)) {
      this.found.length = count;
      this.at = before;
    }
  }

  private item(book: number, chapter: number, verse: number | null, style: Style, relative: boolean, separator: string): boolean {
    const start = this.at;
    // "Rm 8:1, 2 Co 4:6": o 2 é do livro.
    if (this.sees(RX.book)) return false;
    if (this.eat(RX.chapterWord)) return this.chapters(book, start, relative, true);
    const verseWord = this.eat(RX.verseWord);
    const value = this.number();
    if (value === null) return false;

    if (!verseWord) {
      const next = this.sees(RX.colon) || (style !== ":" && this.sees(style === "." ? RX.point : RX.comma)) || (verse === null && this.sees(RX.point));
      if (next) {
        const used = this.verseSeparator(style === "," ? "," : undefined)!;
        const inner = this.number();
        if (inner === null || !validChapter(book, value) || !validVerse(book, value, inner)) return false;
        this.verses(book, value, inner, start, relative, used);
        return true;
      }
    }
    if (verse === null && !verseWord) {
      if (!validChapter(book, value) || value <= chapter || this.sees(RX.countsSomething)) return false;
      this.wholeChapters(book, value, start, relative);
      return true;
    }
    // "Rm 8:28; 9" pode ser capítulo ou versículo: melhor não adivinhar.
    if (separator.includes(";") && !verseWord) return false;
    if (!validVerse(book, chapter, value)) return false;
    if (!verseWord && (value <= (verse ?? 0) || this.sees(RX.countsSomething))) return false;
    this.verses(book, chapter, value, start, relative, style);
    return true;
  }

  /** "cap. 5", "capítulo 5 de Mateus", "v. 31", "versículo 3 do Salmo 23", "(5:3)". */
  relative(start: number, kind: "chapter" | "verse" | "bare"): boolean {
    const mark = this.found.length;
    this.at = start;
    if (this.tryRelative(start, kind)) return true;
    this.found.length = mark;
    this.at = start;
    return false;
  }

  private tryRelative(start: number, kind: "chapter" | "verse" | "bare"): boolean {
    const { context } = this.options;
    if (kind === "bare") return context !== undefined && this.chapters(context.book, start, true, false);

    this.eat(kind === "chapter" ? RX.chapterWord : RX.verseWord);
    const numbers = this.at;
    // Primeiro só passa pelos números, para ver se um livro vem depois.
    if (kind === "chapter" && this.eat(RX.roman) === null) this.number();
    else this.number();
    if (kind === "verse" || this.sees(RX.range)) if (this.eat(RX.range)) this.number();
    const after = this.at;

    let book = context?.book;
    let chapter = context?.chapter;
    let end: number | null = null;
    if (kind === "verse" && this.eat(RX.of) && this.eat(RX.chapterWord)) {
      chapter = this.number() ?? parseRoman(this.eat(RX.roman)?.[0] ?? "");
      if (!chapter) return false;
      end = this.at;
    } else this.at = after;

    const beforeOwner = this.at;
    if (this.eat(RX.of)) {
      const owner = this.book();
      if (owner && !owner.word) {
        book = owner.book;
        if (kind === "verse" && end === null) {
          if (owner.abbreviation) this.eat(RX.dot);
          this.eat(RX.gap);
          chapter = this.number() ?? undefined;
          if (chapter === undefined) return false;
        }
        end = this.at;
      } else {
        // "capítulo 5 das Institutas" não é da Bíblia; "capítulo 5 da carta" é.
        this.at = beforeOwner;
        if (!this.sees(RX.ofThis)) return false;
      }
    }
    if (book === undefined) return false;
    const relative = end === null || book === context?.book;

    this.at = numbers;
    const count = this.found.length;
    if (kind === "chapter") {
      if (!this.chapters(book, start, relative, true)) return false;
    } else {
      const verse = this.number();
      if (verse === null || !chapter || !validChapter(book, chapter) || !validVerse(book, chapter, verse)) return false;
      this.verses(book, chapter, verse, start, relative, ":");
    }
    if (end !== null) {
      this.at = Math.max(this.at, end);
      if (this.found.length === count + 1) this.found[count]!.end = this.at;
    }
    return true;
  }

  scan(): FoundReference[] {
    const { scan } = RX;
    for (;;) {
      scan.lastIndex = this.at;
      const match = scan.exec(this.text);
      if (!match) return this.found;
      const { chapter, verse, bare } = match.groups!;
      const ok = chapter || verse || bare
        ? this.relative(match.index, chapter ? "chapter" : verse ? "verse" : "bare")
        : this.explicit(match.index);
      if (!ok) this.at = match.index + 1;
    }
  }

  single(): Passage | null {
    if (this.explicit(0) && this.at === this.text.length && this.found.length === 1) {
      const { refStart, refEnd } = this.found[0]!;
      return { refStart, refEnd };
    }
    this.at = 0;
    const book = this.book();
    if (book?.abbreviation) this.eat(RX.dot);
    if (!book || this.at !== this.text.length) return null;
    return { refStart: encodeBcv(book.book, 0, 0), refEnd: chapterRange(book.book, getBook(book.book).chapters).end };
  }
}

/**
 * Todas as referências de um texto, na ordem. O texto deve estar em NFC (normalizeText).
 * Na dúvida, não marca: um link errado é pior que um link ausente.
 */
export function findReferences(text: string, options: ParseOptions = {}): FoundReference[] {
  return new Parser(text, options, false).scan();
}

/** Uma referência digitada pela pessoa, como "rm 8 28" ou "Romanos". Null se sobrar texto. */
export function parseReference(input: string, options: Omit<ParseOptions, "context"> = {}): Passage | null {
  return new Parser(input.normalize("NFC").trim(), options, true).single();
}

// ---------------------------------------------------------------- títulos

const ORDINALS = ["primeiro", "segundo", "terceiro", "quarto", "quinto", "sexto", "sétimo", "oitavo", "nono", "décimo"];
const ORDINAL_WORDS = ORDINALS.join("|");
const ordinalNumber = (word: string) => ORDINALS.indexOf(word.toLowerCase()) + 1 || parseInt(word, 10);

/** Reescreve só as formas próprias de títulos; as posições não importam aqui. */
function cleanTitle(title: string): string {
  return title
    .normalize("NFC")
    .replace(/^[\s#*_—–-]+|[\s*_]+$/g, "")
    .replace(/^c\s*a\s*p\s*[íi]\s*t\s*u\s*l\s*o(?=\s|\d)/i, "Capítulo")
    .replace(/^i\s*n\s*t\s*r\s*o\s*d\s*u\s*[cç]\s*[aã]\s*o(?!\p{L})/iu, "Introdução")
    // "V I" espaçado, só até o fim ou um separador.
    .replace(/^(Capítulo)\s+([ivxlc](?:\s+[ivxlc])+)(?=\s*(?:$|[-–—.:]))/i, (_, word: string, roman: string) => `${word} ${roman.replace(/\s+/g, "")}`)
    .replace(new RegExp(`(cap[íi]tulo|salmo)\\s+(${ORDINAL_WORDS})(?!\\p{L})`, "iu"), (_, word: string, n: string) => `${word} ${ordinalNumber(n)}`)
    .replace(new RegExp(`^(\\d{1,3}\\.?[º°ª]|${ORDINAL_WORDS})\\s+(cap[íi]tulo|salmo)(?!\\p{L})`, "iu"), (_, n: string, word: string) => `${word} ${ordinalNumber(n)}`)
    // Partes de versículo: "10:3-A", "1-B-5", "14b, c".
    .replace(/(\d)\s?-?\s?[a-f](?=\s*[-–),;])/gi, "$1")
    .replace(/(\d)(?:,\s?[b-f])+(?=\s*[,;)])/gi, "$1")
    .replace(/((?:cap[íi]tulo|cap\.|salmo)\s*\d{1,3})\.?[º°]/iu, "$1");
}

const INTRO = /^(?:introdução|prefácio)(?:\s+geral)?(?:\s+(?:à|ao|aos|às|a|de|do|da)\s+|\s*[-–—:]\s*|$)/iu;
const WORK = /^(?:(?:coment[áa]rio(?:\s+b[íi]blico)?|estudos?)\s+(?:(?:sobre|de|do|da|em|aos?|às?|a|o)\s+)*)?(?:(?:o|a)\s+)?(?:(?:livro|evangelho|carta|ep[íi]stola)\s+(?:do\s+ap[óo]stolo\s+|de\s+)?(?:paulo\s+)?(?:(?:segundo|de|do|aos?|às?|a)\s+)?)?(?:s[ãa]o\s+)?/iu;

const introduction = (book: number): Passage => ({ refStart: encodeBcv(book, 0, 0), refEnd: encodeBcv(book, 0, 999) });

/**
 * O trecho que um título anuncia: "Romanos — Capítulo I", "Rm 3.1–8 — O juízo",
 * "Vida no Espírito (Rm 8:1-17)". Nome de livro sozinho e "Introdução" viram o capítulo 0.
 * Só para linhas que já se sabe serem títulos; numa frase comum, use findReferences.
 */
export function parseHeading(title: string, options: ParseOptions = {}): Passage | null {
  const text = cleanTitle(title);
  const intro = INTRO.exec(text);
  let rest = text.slice(intro?.[0].length ?? 0).replace(WORK, "");
  if (intro && !rest) return options.context ? introduction(options.context.book) : null;

  const whole = parseReference(rest.replace(/[\s.:–—-]+$/, ""), options);
  if (whole) {
    const start = decodeBcv(whole.refStart);
    return start.chapter === 0 ? introduction(start.book) : whole;
  }
  if (intro) return null;

  // "Romanos — Capítulo I": o livro vale para o que vem depois.
  const named = /^(.{2,40}?)\s*[-–—:,|]\s*(?=(?:cap|\d))/iu.exec(rest);
  const owner = named && parseReference(named[1]!, options);
  if (owner && decodeBcv(owner.refStart).chapter === 0) {
    options = { ...options, context: { book: decodeBcv(owner.refStart).book } };
    rest = rest.slice(named[0].length);
  }
  // "1:1-7 — Saudação" ganha a palavra que o parser exige fora de títulos.
  if (/^\d{1,3}:\d/.test(rest)) rest = `cap. ${rest}`;
  const references = findReferences(rest, options);
  const [first] = references;
  if (first?.start === 0) return { refStart: first.refStart, refEnd: first.refEnd };

  // "Vida no Espírito (Rm 8:1-17)" ou "Vida no Espírito — Rm 8:1-17".
  let last = references.at(-1);
  // "(Lucas 1:5-14, 18-25)": o título cobre do primeiro ao último, no mesmo capítulo.
  if (first && last && references.length > 1 && Math.floor(first.refStart / 1000) === Math.floor(last.refEnd / 1000) && references.every(({ start }, i) => i === 0 || /^[\s,;e]+$/.test(rest.slice(references[i - 1]!.end, start)))) {
    last = { ...last, start: first.start, refStart: first.refStart };
    references.length = 1;
  }
  if (references.length === 1 && last && /(?:[–—:|-]\s*|\([^()\d]{0,40})$/.test(rest.slice(0, last.start)) && /^[\s).]*$/.test(rest.slice(last.end))) {
    return { refStart: last.refStart, refEnd: last.refEnd };
  }
  return null;
}

// ---------------------------------------------------------------- escrita

/** "Romanos 8:28–30", "Gênesis 1–3", "Romanos 1:18–3:20", "Judas 3", "Salmos 3, título", "Romanos (introdução)". */
export function formatReference({ refStart, refEnd }: Passage): string {
  const from = decodeBcv(refStart);
  const to = decodeBcv(refEnd);
  const { name, chapters } = getBook(from.book);
  if (from.chapter === 0) return to.chapter === 0 ? `${name} (introdução)` : name;
  const wholeEnd = to.verse === 999;
  if (from.verse === 0 && wholeEnd) return `${name} ${from.chapter}${to.chapter > from.chapter ? `–${to.chapter}` : ""}`;
  if (from.verse === 0 && refStart === refEnd) return `${name} ${from.chapter}, título`;
  const start = chapters === 1 ? `${from.verse}` : `${from.chapter}:${from.verse}`;
  if (refStart === refEnd) return `${name} ${start}`;
  if (wholeEnd) return `${name} ${start}–${to.chapter}`;
  return `${name} ${start}–${to.chapter === from.chapter ? to.verse : `${to.chapter}:${to.verse}`}`;
}
