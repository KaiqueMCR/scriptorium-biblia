import { type Bcv, chapterRange, decodeBcv, encodeBcv, findReferences, formatReference, getBook, type Passage } from "@scriptorium/core";
import { type BlockInput, type Db, insertBlocks, type NoteCallInput, notesKey, replaceResource } from "@scriptorium/db";
import { tidy } from "./html.ts";
import type { Verse } from "./html-bible.ts";

/** Uma nota do jeito que o leitor a encontrou. */
export interface FoundNote {
  /** O versículo da chamada; com o versículo 0, só o capítulo; null se não há chamada conhecida. */
  place: Verse | Bcv | null;
  /** Null quando nem o livro é certo. */
  book: number | null;
  text: string;
  /** O versículo e o ponto do texto em que a chamada estava. */
  call?: { in: { readonly bcv: Bcv }; at: number };
}

/** Uma nota no lugar dela; anchor é null quando o arquivo não diz de que versículo ela é. */
export interface BibleNote {
  book: number | null;
  anchor: Passage | null;
  text: string;
  /** Onde o texto bíblico a chama; sem chamada no arquivo, o começo do versículo dela. */
  call?: { bcv: Bcv; at: number };
}

/** "1:1-3" ou "8.26b", como muitas edições começam cada nota. */
const ADDRESS = /^(\d{1,3})\s?[:.]\s?(\d{1,3})[a-d]?(?:\s?[-–—]\s?(\d{1,3})[a-d]?(?![\d:.]))?\.?(?=\s)\s*/;
/** Um rótulo que não é o da chamada, por engano da edição: "[ w ] 14:10" ou "118 37.1". */
const LABEL = /^(?:\[\s*[a-z]{1,3}\s*\]|\d{1,3}(?=\s+\d{1,3}[.:]\d))\s*/;

/** A chamada diz o versículo. O endereço escrito na nota só o completa, ou o substitui quando não há chamada. */
function settle({ place, book, text: source }: FoundNote): BibleNote {
  const text = tidy(source).replace(LABEL, "").replace(/ (?=[,.;:!?”»)](?!\.))/g, "");
  const start = typeof place === "object" ? place?.bcv : place;
  const end = (typeof place === "object" ? place?.end : undefined) ?? start;
  const [written, chapter, from, to = from] = ADDRESS.exec(text) ?? [];
  if (written && book !== null) {
    const own = { refStart: encodeBcv(book, Number(chapter), Number(from)), refEnd: encodeBcv(book, Number(chapter), Number(to)) };
    const known = start !== undefined && start !== null && start % 1000 > 0;
    const fits = known ? own.refStart <= end! && own.refEnd >= start : Number(chapter) >= 1 && Number(chapter) <= getBook(book).chapters;
    if (fits && own.refEnd >= own.refStart) return { book, anchor: own, text: text.slice(written.length) };
  }
  if (start === undefined || start === null) return { book, anchor: null, text };
  if (start % 1000 > 0) return { book, anchor: { refStart: start, refEnd: end! }, text };
  const at = decodeBcv(start);
  const range = chapterRange(at.book, at.chapter);
  // "6 título Em hebraico": o app já mostra o capítulo.
  const [, number, rest] = /^(\d{1,3})\s+(?:título\s+)?(?=\p{Lu})(.*)$/su.exec(text) ?? [];
  return { book, anchor: { refStart: range.start, refEnd: range.end }, text: Number(number) === at.chapter ? rest! : text };
}

function withCall(found: FoundNote): BibleNote {
  const note = settle(found);
  if (found.call) return { ...note, call: { bcv: found.call.in.bcv, at: found.call.at } };
  return note.anchor && note.anchor.refStart % 1000 > 0 ? { ...note, call: { bcv: note.anchor.refStart, at: 0 } } : note;
}

/** Na ordem da Bíblia; as que não têm versículo ficam no fim do seu livro. */
export function settleNotes(found: readonly FoundNote[]): BibleNote[] {
  const order = ({ book, anchor }: BibleNote) => anchor?.refStart ?? (book === null ? Number.MAX_SAFE_INTEGER : (book + 1) * 1_000_000 - 1);
  return found.filter(({ text }) => /[\p{L}\p{N}]/u.test(text)).map(withCall).sort((a, b) => order(a) - order(b));
}

/** As notas na forma de um material: um título por capítulo e um parágrafo por nota; e de onde o texto chama cada uma. */
export function toBlocks(notes: readonly BibleNote[], language: string): { blocks: BlockInput[]; calls: NoteCallInput[] } {
  const blocks: BlockInput[] = [];
  const calls: NoteCallInput[] = [];
  let open = 0;
  for (const { book, anchor, text, call } of notes) {
    const at = anchor && decodeBcv(anchor.refStart);
    if (at) {
      const { start, end } = chapterRange(at.book, at.chapter);
      const chapter = { refStart: start, refEnd: end };
      if (start !== open) blocks.push({ kind: "heading", level: 2, text: formatReference(chapter), anchor: chapter, mentions: [] });
      open = start;
    }
    const context = at ? { book: at.book, chapter: at.chapter } : book === null ? undefined : { book };
    if (call) calls.push({ ...call, block: blocks.length });
    blocks.push({ kind: "paragraph", level: null, text, anchor, mentions: findReferences(text, { language: language === "en" ? "en" : "pt", ...(context && { context }) }) });
  }
  return { blocks, calls };
}

const nameOf = (bible: string) => `Notas: ${bible}`;

interface OwnBible {
  key: string;
  title: string;
  /** O nome que ela tinha, se já estava na biblioteca. */
  before: string | undefined;
  language: string;
  hash: string;
}

/** As notas entram, mudam e saem junto com a Bíblia. O título e o autor que a pessoa corrigiu ficam. */
export function saveNotes(library: Db, bible: OwnBible, blocks: readonly BlockInput[]): void {
  const key = notesKey(bible.key);
  if (blocks.length === 0) {
    library.prepare("DELETE FROM resources WHERE key = ?").run(key);
    return;
  }
  const old = library.prepare("SELECT title, author FROM resources WHERE key = ?").get(key) as { title: string; author: string } | undefined;
  const title = old && old.title !== nameOf(bible.before ?? "") ? old.title : nameOf(bible.title);
  replaceResource(library, { key, kind: "commentary", title, author: old?.author ?? "", language: bible.language, license: "", attribution: "", sourceUrl: "", hash: bible.hash }, (id) => insertBlocks(library, id, blocks));
}
