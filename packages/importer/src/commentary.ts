import {
  chapterRange,
  decodeBcv,
  findReferences,
  foldText,
  type FoundReference,
  getBook,
  parseHeading,
  parseReference,
  type ParseOptions,
  type Passage,
} from "@scriptorium/core";
import { contentsBlocks } from "./contents.ts";
import { guessLanguage, sampleOf } from "./language.ts";
import { type FoundTitle, unmarkedTitles } from "./titles.ts";
import { type MarkdownDocument, parseMarkdown, type TextBlock } from "./markdown.ts";
import { contextOf, mentionsIn, options } from "./mentions.ts";
import { verseNotes } from "./verse-notes.ts";

export interface CommentaryBlock extends Pick<TextBlock, "kind" | "level" | "text"> {
  /** Em que página do PDF ele começa, a partir de 1. */
  page?: number | null;
  /** O trecho bíblico que o bloco comenta; null quando o arquivo não diz. */
  anchor: Passage | null;
  /** O que o bloco só cita. */
  mentions: FoundReference[];
}

export interface Commentary {
  title: string;
  author: string;
  language: string;
  blocks: CommentaryBlock[];
}

const isIntroduction = (passage: Passage | null) => passage !== null && decodeBcv(passage.refStart).chapter === 0;

/** "Notas de estudo sobre Romanos" -> "Romanos". Sem uma palavra de estudo, "Vida de João" não é o livro. */
const STUDY_TITLE = /^(?:notas?|anotaç(?:ão|ões)|estudos?|comentários?|serm(?:ão|ões)|esboços?|notes|stud(?:y|ies)|commentary)\s(?:.*\s)?(?:de|do|da|em|sobre|aos?|à|on|of|to)\s+(\S.*)$/iu;

/** Em TXT não há "#": uma linha curta que só dá o trecho, como "CAPÍTULO 8" ou "Versículos 1–9 · A lei", é título. */
function plainHeading({ kind, text }: TextBlock, parse: ParseOptions): Passage | null {
  if (kind !== "paragraph" || text.length > 120 || /[.!?;,]$/.test(text)) return null;
  const found = parseHeading(text.replace(/[\s:–—-]+$/, ""), parse);
  const book = parse.context?.book;
  return found && (book === undefined || decodeBcv(found.refStart).book === book) ? found : null;
}

const GLUED = /^((?:[1-3]\s*)?\p{Lu}{2,}\s+\d{1,3}:\d{1,3}[a-d]?(?:\s*[-–—―]\s*(?:\d{1,3}:)?\d{1,3}[a-d]?)?\s+[^\p{Ll}•]*\p{Lu}{3}[^\p{Ll}•]*?)\s+(?=\d{1,3}\s?["“‘]?\p{Lu}?\p{Ll})/u;

/** Em PDF, o título às vezes vem colado ao texto: "ZACARIAS 10:1—11:17 PASTORES MENTIROSOS 1 Peça chuva…". */
function splitTitle(block: TextBlock): TextBlock[] {
  const title = GLUED.exec(block.text)?.[1];
  if (!title) return [block];
  return [{ ...block, kind: "paragraph", level: null, text: title, lead: "" }, { ...block, text: block.text.slice(title.length).trim(), lead: "" }];
}

/** O trecho de uma linha que é só um endereço, com o nome do livro: "Mateus 1:1–17". "Lucas 1:5–14, 18–25" vai do primeiro ao último versículo. */
function addressOf({ text }: TextBlock, language: "pt" | "en"): Passage | null {
  if (text.length > 60) return null;
  const [first, ...others] = findReferences(text, { language });
  if (!first || first.start !== 0 || first.relative || !/^(?:[\s\d,;:.–—-]|(?<!\p{L})[a-f](?!\p{L}))*$/u.test(text.slice(first.end))) return null;
  let { refStart, refEnd } = first;
  for (const { refStart: start, refEnd: end } of others) {
    if (start < refEnd || decodeBcv(start).book !== decodeBcv(refEnd).book || decodeBcv(start).chapter - decodeBcv(refEnd).chapter > 1) return null;
    refEnd = end;
  }
  return { refStart, refEnd };
}

/** O endereço e o título que abrem uma página de EPUB, em qualquer ordem: "Mateus 1:1–17" e "O Rei da graça". */
function openingOf(first: TextBlock, second: TextBlock, language: "pt" | "en"): { heading: TextBlock; anchor: Passage } | null {
  if (first.page === undefined || first.page !== second.page) return null;
  for (const [address, title] of [[first, second], [second, first]] as const) {
    // Um título com endereço acima de um subtítulo já diz tudo.
    if (title.kind !== "heading" || address.kind === "quote" || (address.kind === "heading" && address.level! <= title.level!)) continue;
    const anchor = parseHeading(title.text, { language }) ? null : addressOf(address, language);
    if (anchor) return { heading: { ...title, text: `${address.text} — ${title.text}` }, anchor };
  }
  return null;
}

/** Mais abaixo, na mesma página, outra seção do livro diz o seu endereço: então a página não fala de um trecho só. */
function hasSections(blocks: readonly TextBlock[], from: number, anchor: Passage, language: "pt" | "en"): boolean {
  const { book, chapter } = decodeBcv(anchor.refStart);
  const parse = { language, context: { book, ...(chapter > 0 && { chapter }) } };
  for (let i = from; i < blocks.length && blocks[i]!.page === blocks[from]!.page; i++) {
    const block = blocks[i]!;
    // Entre parênteses, no fim, é só citação: "A vida no Espírito (8:1–17)".
    const place = block.kind === "quote" ? null : block.kind === "heading" ? parseHeading(block.text.replace(/\s*\([^()]*\)\W*$/, ""), parse) : addressOf(block, language);
    if (place && decodeBcv(place.refStart).book === book && place.refStart > anchor.refEnd) return true;
  }
  return false;
}

/** "Romanos" numa linha e, embaixo, o título "Capítulo 8": sozinho, ele não diz de que livro é. */
function nameChapters(blocks: readonly TextBlock[], language: "pt" | "en", pdf: boolean): { blocks: TextBlock[]; opened: ReadonlyMap<TextBlock, Passage> } {
  const opened = new Map<TextBlock, Passage>();
  const result: TextBlock[] = [];
  for (const [i, block] of blocks.entries()) {
    const above = block.kind === "heading" && block.text.length <= 40 ? result.at(-1) : undefined;
    const named = above?.kind === "paragraph" && above.text.length <= 40 ? parseHeading(above.text, { language }) : null;
    if (above && named && isIntroduction(named)) {
      const { book } = decodeBcv(named.refStart);
      const found = parseHeading(block.text, { language, context: { book } });
      const place = found && decodeBcv(found.refStart);
      if (place && place.book === book && place.chapter > 0 && place.verse === 0) {
        // "Salmo 23" já diz o livro; repetir "Salmos" não ajuda.
        const whole = parseHeading(block.text, { language })?.refStart === found.refStart;
        result[result.length - 1] = whole ? block : { ...block, text: `${above.text} — ${block.text}` };
        continue;
      }
    }
    // Sem o endereço, o título pareceria mudar de assunto.
    const before = result.at(-1);
    const opening = !pdf && before && result.at(-2)?.page !== before.page ? openingOf(before, block, language) : null;
    if (opening && !hasSections(blocks, i + 1, opening.anchor, language)) {
      opened.set(opening.heading, opening.anchor);
      result[result.length - 1] = opening.heading;
      continue;
    }
    result.push(block);
  }
  return { blocks: result, opened };
}

/** O título que abre o texto de um livro de um capítulo só: começa pelo nome do livro, e embaixo vem o versículo 1. */
function opensText(text: string, next: string, introduction: Passage): boolean {
  const { name, chapters } = getBook(decodeBcv(introduction.refStart).book);
  return chapters === 1 && text.length <= 200 && foldText(text).startsWith(`${foldText(name)} `) && /^1\s*["“‘]?\p{L}/u.test(next);
}

/** Um comentário em Markdown, com cada bloco ligado ao trecho que ele comenta. */
export function parseCommentary(source: string, fileName: string): Commentary {
  return linkBlocks(parseMarkdown(source), fileName);
}

/** O mesmo para todo formato, depois de lido em blocos. */
export function linkBlocks({ fields, blocks: read }: MarkdownDocument, fileName: string, onProgress?: (fraction: number) => void): Commentary {
  const name = fileName.replace(/\.[^.]+$/, "").replace(/_+/g, " ").trim();
  const field = (...names: string[]) => names.map((key) => fields[key]).find(Boolean) ?? "";
  // As palavras decidem; o que o arquivo declara às vezes está errado e só vale na dúvida.
  const spoken = guessLanguage(sampleOf(read.map(({ text }) => text))) ?? (/^en/i.test(field("idioma", "language", "lang")) ? "en" : "pt");
  const language = spoken === "en" ? "en" : "pt";
  const pdf = /\.pdf$/i.test(fileName);
  const { blocks, opened } = nameChapters(pdf ? read.flatMap(splitTitle) : read, language, pdf);

  const firsts = blocks.filter(({ kind, level }) => kind === "heading" && level === 1);
  const title = field("título", "titulo", "title") || (firsts.length === 1 && blocks[0] === firsts[0] ? firsts[0]!.text : name);

  // O que o arquivo inteiro comenta, quando ele diz: "livro: Romanos", o título ou "Romanos 8.md".
  let base: Passage | null = null;
  for (const text of [field("referência", "referencia", "reference", "livro", "book"), title, name, name.replace(/-+/g, " ")]) {
    for (const candidate of [text, STUDY_TITLE.exec(text)?.[1]]) {
      if (candidate) base ??= parseHeading(candidate, { language }) ?? parseReference(candidate, { language });
    }
  }
  // A primeira linha pode ser só o nome do livro.
  if (!base && blocks[0]) {
    const first = parseHeading(blocks[0].text, { language });
    if (isIntroduction(first)) base = first;
  }
  const book = base ? decodeBcv(base.refStart).book : undefined;
  // Um livro inteiro ("Romanos") serve de contexto, mas o texto solto só é introdução no começo.
  if (base && decodeBcv(base.refStart).chapter === 0) {
    const start = base.refStart;
    base = { refStart: start, refEnd: start + 999 };
  }

  const notes = verseNotes(blocks, language, book);
  if (notes) {
    const linked = blocks.map(({ kind, level, text, page }, i): CommentaryBlock => {
      if (i % 50 === 0) onProgress?.(0.9 + (0.1 * i) / blocks.length);
      const { anchor, heading, note } = notes[i]!;
      return {
        ...(heading ? { kind: "heading", level: heading } : note && kind === "heading" ? { kind: "paragraph", level: null } : { kind, level }),
        text,
        anchor,
        // O título que dá o trecho não é uma citação dele mesmo.
        mentions: heading ? [] : mentionsIn(text, anchor, language),
        ...(page !== undefined && { page: page + 1 }),
      };
    });
    return { title, author: field("autor", "author"), language: spoken, blocks: linked };
  }

  /** Títulos abertos: um subtítulo sem referência continua no trecho do título acima dele. */
  const plain = /\.txt$/i.test(fileName);
  const contents = plain ? new Set<number>() : contentsBlocks(blocks, language);
  // Em Markdown o título tem marca. Em PDF, a letra nem sempre é maior.
  const unmarked = /\.(?:epub|docx|pdf|x?html?)$/i.test(fileName) ? unmarkedTitles(blocks, language, book, pdf) : new Map<number, FoundTitle>();
  let open: { level: number; anchor: Passage | null }[] = [];
  let begun = false;
  /** O livro que um título acabou de anunciar: "ROMANOS" e, no mesmo nível, "Introdução". */
  let announced: Passage | null = null;
  /** A última linha sem marca que deu um trecho. */
  let banded = -2;
  /** O trecho que uma linha só com o endereço abriu: dentro dele, um parágrafo que apenas cita um versículo não abre nem fecha nada. */
  let section: (typeof open)[number] | undefined;
  const closed = () => open.at(-1)?.level === 6.6 && open.at(-1)?.anchor === null;
  const current = () => {
    const anchor = open.at(-1)?.anchor ?? (closed() ? null : base);
    // Depois do primeiro versículo do livro, texto solto não é mais introdução dele. Na dúvida, sem vínculo.
    return begun && isIntroduction(anchor) ? null : anchor;
  };

  /** "CAPÍTULO 9" no meio da seção "8:11—9:7" só diz onde o texto bíblico vira a página. */
  const turnsPage = (passage: Passage | null) => {
    const section = open.findLast(({ level }) => level === 6.6)?.anchor;
    if (!passage || !section) return false;
    const { chapter, verse } = decodeBcv(passage.refStart);
    return chapter > 0 && verse === 0 && passage.refStart <= section.refEnd && passage.refEnd >= section.refStart;
  };

  /**
   * A página de um EPUB que abre dizendo de que trecho fala, "Mateus 1:1–17" ou "Introdução a Mateus", fala dele até o fim,
   * ou até outro título do mesmo nível.
   * Um subtítulo que dá outro endereço, como "Cego (Rm 1:21)" ou o esboço do livro, só o cita.
   */
  let whole: { page: number; level: number; anchor: Passage } | null = null;
  const strays = (place: Passage) => whole !== null && (place.refStart < whole.anchor.refStart || place.refEnd > whole.anchor.refEnd);

  const result: CommentaryBlock[] = [];
  for (const [i, block] of blocks.entries()) {
    if (i % 50 === 0) onProgress?.(0.9 + (0.1 * i) / blocks.length);
    const { text, lead } = block;
    let { kind, level } = block;
    const page = block.page === undefined ? {} : { page: block.page + 1 };
    if (whole && (block.page !== whole.page || (kind === "heading" && level! <= whole.level))) whole = null;
    if (!pdf && kind === "heading" && block.page !== undefined && blocks[i - 1]?.page !== block.page) {
      const introduced = /^introdu(?:ção|ction)\s/i.test(text) ? parseHeading(text, { language }) : null;
      const anchor = opened.get(block) ?? (isIntroduction(introduced) ? introduced : null);
      if (anchor && (opened.has(block) || !hasSections(blocks, i + 1, anchor, language))) whole = { page: block.page, level: level!, anchor };
    }
    if (contents.has(i)) {
      // O esboço dentro da introdução de um livro ainda é introdução dele.
      const inside = current();
      result.push({ kind, level, text, anchor: isIntroduction(inside) ? inside : null, mentions: [], ...page });
      continue;
    }
    let own: Passage | null = null;
    if (plain) {
      const chapter = open.find((item) => item.level === 1)?.anchor ?? base;
      const found = plainHeading(block, options(language, contextOf(chapter, book)));
      if (found) {
        kind = "heading";
        level = decodeBcv(found.refStart).verse === 0 ? 1 : 2;
      }
    }

    const line = unmarked.get(i);
    const cited = line && section && open.includes(section) && (line.proof || (!line.passage && !line.bare));
    const title = cited || (whole && (!line?.passage || strays(line.passage))) ? undefined : line;
    if (turnsPage(title ? title.read : kind === "heading" ? parseHeading(text, options(language, contextOf(current(), book))) : null)) {
      kind = "heading";
      level ??= 6;
    } else if (title && !title.passage) {
      // Só encerra o que outra linha sem marca abriu; um título marcado continua valendo.
      const last = open.at(-1);
      const inside = last?.anchor && title.read.refStart >= last.anchor.refStart && title.read.refEnd <= last.anchor.refEnd;
      if (!inside && open.some(({ level }) => level > 6 && level < 7)) {
        open = open.filter((item) => item.level <= 6);
        open.push({ level: 6.6, anchor: null });
      }
    } else if (title?.passage) {
      own = title.passage;
      begun = !isIntroduction(own);
      announced = begun ? null : own;
      kind = "heading";
      level = title.level;
      open = open.filter((item) => item.level < title.depth);
      open.push({ level: title.depth, anchor: own });
      if (!isIntroduction(own)) banded = i;
      if (title.bare && decodeBcv(own.refStart).verse > 0) section = open.at(-1);
    } else if (kind === "heading") {
      // O título colado embaixo de "Versículos 1 a 9" dá nome ao trecho: não o encerra.
      const band = banded === i - 1 ? open.at(-1) : undefined;
      open = open.filter((item) => item.level < level!);
      const above = open.at(-1)?.anchor ?? base;
      own = opened.get(block) ?? parseHeading(text, options(language, contextOf(above, book)));
      const other = (place: Passage) => above !== null && decodeBcv(place.refStart).book !== decodeBcv(above.refStart).book;
      // "João" num capítulo sobre Mateus 10 é o apóstolo, não o livro.
      if (own && isIntroduction(own) && !isIntroduction(above) && other(own)) own = null;
      if (own && strays(own)) own = null;
      // Cada livro de um comentário maior abre a sua introdução.
      if (announced && /^introdução(?:\s+geral)?\W*$/i.test(text)) own = announced;
      if (own) {
        begun = !isIntroduction(own);
        announced = begun ? null : own;
      }
      // Um título que cita outro livro, sem dar um trecho claro, não continua o assunto de cima.
      const away = !own && !whole && findReferences(text, { language }).some(other);
      const names = !own && band?.anchor && above && above.refStart <= band.anchor.refStart && above.refEnd >= band.anchor.refEnd;
      open.push({ level: level!, anchor: names ? band.anchor : own ?? (away ? null : above) });
      if (names) open.push(band);
    } else if (lead) {
      const context = contextOf(open.at(-1)?.anchor ?? base, book);
      const found = parseHeading(lead.replace(/[\s.:–—-]+$/, ""), options(language, context));
      const start = found && decodeBcv(found.refStart);
      // Negrito com um versículo do mesmo livro abre o trecho; de outro livro, é só citação.
      if (start && start.verse > 0 && !strays(found) && (context === undefined || start.book === context.book)) {
        own = found;
        begun = true;
        open = open.filter((item) => item.level < 7);
        open.push({ level: 7, anchor: own });
        if (lead === text) {
          kind = "heading";
          level = 6;
        }
      }
    }

    // Um comentário por seções transcreve o trecho e fecha com o endereço, "(5:3-4)": o que vem depois o comenta.
    // Só vale dentro do que o título acima já anunciou.
    if (kind === "quote" && !own) {
      const wide = open.findLast(({ level }) => level < 7)?.anchor;
      const place = wide && /\(\s*\d{1,3}\s?:[^()]{1,20}\)\W*$/.exec(text)?.[0];
      const [found] = place ? findReferences(place, options(language, contextOf(wide, book) ?? { book: decodeBcv(wide.refStart).book })) : [];
      if (wide && found && found.refStart >= wide.refStart && found.refEnd <= wide.refEnd) {
        own = { refStart: found.refStart, refEnd: found.refEnd };
        begun = true;
        open = open.filter((item) => item.level < 7);
        open.push({ level: 7, anchor: own });
      }
    }

    // Num livro de um capítulo só, o texto começa sem dizer "1:1": "OBADIAS “QUEM PODERIA…”" e, embaixo, "1 Visão de Obadias."
    const here = own ? null : current();
    if (here && !whole && isIntroduction(here) && opensText(text, blocks[i + 1]?.text ?? "", here)) {
      const { start, end } = chapterRange(decodeBcv(here.refStart).book, 1);
      own = { refStart: start, refEnd: end };
      begun = true;
      kind = "heading";
      level ??= 6;
      open = open.filter((item) => item.level < 6.4);
      open.push({ level: 6.4, anchor: own });
    }

    const anchor = own ?? current();
    // O título que dá o trecho não é uma citação dele mesmo.
    const mentions = own && kind === "heading" ? [] : mentionsIn(text, anchor ?? base, language, book);
    result.push({ kind, level, text, anchor, mentions, ...page });
  }
  return { title, author: field("autor", "author"), language: spoken, blocks: result };
}
