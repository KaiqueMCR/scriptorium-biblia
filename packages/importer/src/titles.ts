import { decodeBcv, findReferences, parseHeading, type ParseOptions, type Passage } from "@scriptorium/core";
import type { TextBlock } from "./markdown.ts";

export interface FoundTitle {
  /** Null quando a linha parece um título, mas não há como ter certeza: encerra o trecho de cima sem abrir outro. */
  passage: Passage | null;
  /** O endereço lido, mesmo na dúvida. */
  read: Passage;
  /** Nível gravado, como o de um título marcado. */
  level: number;
  /** Ordem ao abrir e fechar trechos: abaixo de todo título marcado (1–6) e acima do negrito (7). */
  depth: number;
  /** O endereço só vem no fim, entre parênteses. */
  proof: boolean;
  /** A linha é só o endereço: "Versículos 1 a 9". */
  bare: boolean;
}

interface Candidate extends FoundTitle {
  passage: Passage;
  index: number;
  book: number;
  chapter: number;
  /** Trecho do título marcado acima. */
  above: Passage | null;
  /** Pode ser a origem da frase de cima, como numa epígrafe. */
  source: boolean;
  /** Comprido demais, ou com ponto final: talvez não seja título. */
  long: boolean;
  /** Começa pelo nome do livro e chega ao versículo: "JEREMIAS 5:1-19". */
  named: boolean;
}

const startOf = (passage: Passage) => decodeBcv(passage.refStart);
const QUOTED = /^\s*["“«‘'].*["”»’']\W*$/su;

/** A linha inteira é um endereço, ou começa por ele: "Romanos 8:28-30 — A segurança", "CAPÍTULO 8", "Versículos 1-9". */
function candidateAt(blocks: readonly TextBlock[], index: number, options: ParseOptions): Candidate | null {
  const { kind } = blocks[index]!;
  const text = blocks[index]!.text.replace(/\s*\((?:continuação|continued)\)$/i, "");
  // Com travessão ou parênteses na frente, é a origem de uma citação.
  if (kind !== "paragraph" || text.length > 200 || /[;,]$/.test(text) || /^[\s—–(["“«-]/.test(text)) return null;
  // "O versículo 14 dá um exemplo" é uma frase.
  if (/^(?:os?|as?|n[oa]s?|em|d[oa]s?|est[ea]s?|ess[ea]s?|the|in|this)\s/i.test(text) && !/\)$/.test(text)) return null;
  const passage = parseHeading(text.replace(/[\s:–—-]+$/, ""), options);
  if (!passage) return null;
  const { book, chapter, verse } = startOf(passage);
  // "Vida no Espírito (Rm 8:1-17)" também pode ser uma afirmação com a sua prova, ou o fim de uma citação.
  const proof = parseHeading(text.replace(/\s*\([^()]*\)\W*$/, ""), options) === null;
  // "Romanos 8:28 diz que…" é uma frase; num título vem um sinal, uma maiúscula ou nada.
  const [first] = findReferences(text, options);
  if (first?.start === 0 && !/^\s*(?:$|[-–—:.|·,(“"]|\p{Lu})/u.test(text.slice(first.end))) return null;
  if (proof && !/^[\p{Lu}\d]/u.test(text)) return null;
  const before = blocks[index - 1];
  return {
    index, passage, read: passage, book, chapter,
    level: chapter === 0 ? 4 : verse === 0 ? 5 : 6,
    depth: chapter === 0 ? 6.2 : verse === 0 ? 6.4 : 6.6,
    above: null,
    proof,
    bare: first?.start === 0 && !/\p{L}/u.test(text.slice(first.end)),
    named: first?.start === 0 && !first.relative && verse > 0,
    long: text.length > (proof ? 110 : 150) || (proof && text.includes(";")) || /(?<!\.)\.$/.test(text),
    source: before !== undefined && (before.kind === "quote" || QUOTED.test(before.text)),
  };
}

/**
 * Títulos que o arquivo deixou como parágrafos comuns, frequentes em EPUB e Word.
 * Um endereço sozinho também aparece em epígrafes e índices: só vale quando o livro já é conhecido
 * ou quando outro endereço vizinho segue a ordem do mesmo livro.
 * Em PDF (ordered), o esboço de uma introdução também traz endereços no fim da linha: só vale o que abre a linha.
 */
export function unmarkedTitles(blocks: readonly TextBlock[], language: "pt" | "en", book: number | undefined, ordered = false): Map<number, FoundTitle> {
  const candidates: Candidate[] = [];
  /** Os marcados também dão a ordem do livro, mas só os outros se decidem aqui. */
  const order: Pick<Candidate, "passage" | "book" | "chapter">[] = [];
  let open: { level: number; passage: Passage | null }[] = [];
  let last: Candidate | undefined;
  for (const [index, { kind, level, text }] of blocks.entries()) {
    const above = open.at(-1)?.passage ?? null;
    // Debaixo de "Gênesis 18", uma citação ("Jó 28:5: “Dela vem o pão”") não muda o capítulo de "Versículos 16 a 22".
    const near = last && (last.bare || !above || startOf(above).chapter === 0) ? last.passage : above;
    const place = near && startOf(near);
    const known = place?.book ?? book;
    const context = known === undefined ? {} : { context: { book: known, ...(place && place.chapter > 0 && { chapter: place.chapter }) } };
    if (kind === "heading") {
      open = open.filter((item) => item.level < level!);
      const own = parseHeading(text, { language, ...context });
      open.push({ level: level!, passage: own ?? open.at(-1)?.passage ?? null });
      if (ordered && own && startOf(own).verse > 0) order.push({ passage: own, ...startOf(own) });
      last = undefined;
      continue;
    }
    const found = candidateAt(blocks, index, { language, ...context });
    if (!found || (ordered && found.proof)) continue;
    candidates.push((last = { ...found, above }));
    order.push(last);
  }

  type Place = (typeof order)[number] | undefined;
  /** Uma seção pode acabar em outro capítulo: "38:28—40:6" é seguida por "40:7". */
  const lastChapter = ({ passage, chapter }: (typeof order)[number]) => (startOf(passage).verse > 0 ? decodeBcv(passage.refEnd).chapter : chapter);
  const follows = (a: Place, b: Place) => a !== undefined && b !== undefined && a.book === b.book && b.passage.refStart >= a.passage.refStart && b.chapter - lastChapter(a) <= 1;
  const adjacent = (a: Candidate | undefined, b: Candidate | undefined) => a !== undefined && b !== undefined && b.index === a.index + 1;
  const titles = new Map<number, FoundTitle>();
  for (const [i, item] of candidates.entries()) {
    const [before, after] = [candidates[i - 1], candidates[i + 1]];
    // Três ou mais seguidos, sem texto entre eles, são um índice.
    const run = (adjacent(before, item) && (adjacent(item, after) || adjacent(candidates[i - 2], before))) || (adjacent(item, after) && adjacent(after, candidates[i + 2]));
    const { above } = item;
    const outside = above ? startOf(above).book !== item.book || (startOf(above).chapter > 0 && (item.passage.refStart < above.refStart || item.passage.refEnd > above.refEnd)) : book !== undefined && item.book !== book;
    // Um subtítulo ou uma citação no meio não quebra a ordem.
    const at = order.indexOf(item);
    const previous = [1, 2, 3].some((step) => follows(order[at - step], item));
    const next = [1, 2, 3].some((step) => follows(item, order[at + step]));
    // Num PDF, "CAPÍTULO 4" pode ser só o número no meio do texto bíblico: a seção seguinte, na ordem do livro, vale mais.
    // E a "INTRODUÇÃO" de um volume pode herdar o último livro do sumário.
    const elsewhere = outside && !(above && item.named && startOf(above).verse === 0 && (startOf(above).book === item.book ? previous || next : startOf(above).chapter === 0 && previous && next));
    // "João" sozinho pode ser só um nome: precisa de um capítulo ou versículo dele logo depois.
    const known = above !== null || book !== undefined;
    // Um endereço sozinho com um título marcado embaixo é a faixa que abre a seção, mesmo depois do esboço do capítulo.
    const below = blocks[item.index + 1];
    const headed = item.bare && item.chapter > 0 && below?.kind === "heading" && below.page === blocks[item.index]!.page && !(adjacent(before, item) && before!.bare);
    const sure = !elsewhere && !item.long && ((headed && above !== null) || (!run && (item.chapter === 0 ? next : item.source ? previous && next : item.proof ? (previous && next) || ((previous || next) && known) : previous || next || known)));
    if (sure) titles.set(item.index, item);
    else if (item.chapter > 0) titles.set(item.index, { ...item, passage: null });
  }
  return titles;
}
