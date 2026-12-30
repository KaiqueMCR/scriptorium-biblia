import { type Bcv, chapterRange, decodeBcv, encodeBcv, formatReference, getBook, lastVerse, type Passage, parseReference } from "@scriptorium/core";
import { type EditorState, TextSelection } from "prosemirror-state";

/** O "/" que a pessoa está escrevendo: do sinal até o cursor. */
export interface Slash {
  from: number;
  to: number;
  query: string;
}

/** Só no começo da linha ou depois de um espaço: "e/ou" e "12/3" são texto. */
export function slashAt({ selection }: EditorState): Slash | null {
  if (!(selection instanceof TextSelection) || !selection.empty) return null;
  const { $from, from } = selection;
  // Cada palavra em grego ocupa uma posição só, como no documento.
  const before = $from.parent.textBetween(0, $from.parentOffset, null, "\ufffc");
  const query = /(?:^|\s)\/((?!\s)[^/]{0,40})?$/u.exec(before);
  return query && { from: from - (query[1]?.length ?? 0) - 1, to: from, query: query[1] ?? "" };
}

/** O que mostrar para o que foi escrito. */
export type Target =
  /** Ainda sem nada: os versículos do sermão, para começar. */
  | { kind: "start"; verses: Bcv[] }
  | { kind: "passage"; passage: Passage }
  /** As palavras de um versículo no original, com o que procurar entre elas. */
  | { kind: "words"; bcv: Bcv; filter: string }
  /** Falta algo para ser uma passagem que se cite. */
  | { kind: "hint"; text: string };

const MOST = 30;
const FIRST = 3;

export function targetOf(query: string, base: Passage | null): Target | null {
  const start = base && decodeBcv(base.refStart);
  const chapter = start && Math.max(1, start.chapter);
  if (!query) {
    if (!start || !base) return { kind: "start", verses: [] };
    const first = encodeBcv(start.book, chapter!, Math.max(1, start.verse));
    const end = Math.min(base.refEnd, encodeBcv(start.book, chapter!, lastVerse(start.book, chapter!)));
    return { kind: "start", verses: Array.from({ length: FIRST }, (_, index) => first + index).filter((bcv) => bcv === first || bcv <= end) };
  }
  const [, address = "", , filter = ""] = /^(.*?)(\s+(?:grego|hebraico|original)(?:\s+(.*))?)?$/iu.exec(query) ?? [];
  const words = address !== query;
  // "28" e "8:28" falam do livro do sermão.
  const short = start && (/^\d+(?:\s*[-–]\s*\d+)?$/.test(address) ? `${getBook(start.book).name} ${chapter}:${address}` : /^\d+\s*[:.]\s*\d/.test(address) && `${getBook(start.book).name} ${address}`);
  const passage = parseReference(short || address);
  if (!passage) return query.length > 16 ? null : { kind: "hint", text: "Escreva a passagem, como em jo 3:16" };
  const from = decodeBcv(passage.refStart), to = decodeBcv(passage.refEnd);
  if (from.verse === 0) {
    const name = formatReference(passage);
    return { kind: "hint", text: from.chapter === 0 ? `Continue com o capítulo e o versículo: ${name} 1:1` : `Continue com o versículo: ${name}:1` };
  }
  if (from.chapter !== to.chapter || to.verse - from.verse >= MOST) return { kind: "hint", text: `Cite até ${MOST} versículos de um mesmo capítulo` };
  if (from.verse > lastVerse(from.book, from.chapter)) return { kind: "hint", text: `${formatReference(chapterOf(passage.refStart))} vai até o versículo ${lastVerse(from.book, from.chapter)}` };
  return words ? { kind: "words", bcv: passage.refStart, filter } : { kind: "passage", passage: { refStart: passage.refStart, refEnd: passage.refEnd } };
}

const chapterOf = (bcv: Bcv): Passage => {
  const { book, chapter } = decodeBcv(bcv);
  const { start, end } = chapterRange(book, chapter);
  return { refStart: start, refEnd: end };
};
