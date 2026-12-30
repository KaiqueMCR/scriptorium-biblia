import { decodeBcv, findReferences, foldText, type FoundReference, getBook, type ParseOptions, type Passage } from "@scriptorium/core";

/** Livro e capítulo que completam "v. 31". Num trecho de vários capítulos, o capítulo fica em aberto. */
export function contextOf(anchor: Passage | null, book: number | undefined): ParseOptions["context"] {
  if (!anchor) return book === undefined ? undefined : { book };
  const start = decodeBcv(anchor.refStart);
  const sameChapter = start.chapter > 0 && start.chapter === decodeBcv(anchor.refEnd).chapter;
  return sameChapter ? { book: start.book, chapter: start.chapter } : { book: start.book };
}

export const options = (language: "pt" | "en", context: ParseOptions["context"]): ParseOptions =>
  context ? { language, context } : { language };

/**
 * Livros que o texto chama pelo nome sem dar número: "Isaías denunciou…". Ficam de fora os nomes que
 * também são de pessoas do Novo Testamento, como João, e palavras comuns, como Números.
 */
const OTHER_BOOK = /(?<!\p{L})(?:Gênesis|Êxodo|Levítico|Deuteronômio|Salmos?|Salmista|Provérbios|Eclesiastes|Isaías|Jeremias|Ezequiel|Daniel|Oseias|Oséias|Malaquias|Atos|Hebreus|Apocalipse)(?!\p{L})/gu;

/**
 * "v. 9" ou "(14:23)" valem para o trecho comentado, até o parágrafo citar outro lugar da Bíblia:
 * daí em diante podem ser de lá, e na dúvida não há vínculo. "Deste volume" é um capítulo do próprio comentário.
 */
function certain(text: string, found: readonly FoundReference[], anchor: Passage | null): FoundReference[] {
  const home = anchor && decodeBcv(anchor.refStart);
  const own = home ? getBook(home.book).name : "";
  const named = [...text.matchAll(OTHER_BOOK)].find(([name]) => foldText(name) !== foldText(own) && !(home?.book === 19 && /^salm/i.test(name)))?.index ?? Infinity;
  let away = false;
  return found.filter((item) => {
    const { book, chapter } = decodeBcv(item.refStart);
    if (!item.relative) {
      away = !home || book !== home.book || (home.chapter > 0 && chapter !== home.chapter && !(anchor && item.refStart >= anchor.refStart && item.refStart <= anchor.refEnd));
      return true;
    }
    if (/^\s*(?:(?:deste|do presente|desse)\s+(?:volume|coment[áa]rio)|(?:of|in)\s+this\s+(?:volume|commentary))/i.test(text.slice(item.end, item.end + 30))) return false;
    return !away && item.start < named;
  });
}

/** As citações de um parágrafo que comenta o trecho dado. */
export const mentionsIn = (text: string, anchor: Passage | null, language: "pt" | "en", book?: number): FoundReference[] =>
  certain(text, findReferences(text, options(language, contextOf(anchor, book))), anchor);
