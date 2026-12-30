import { findReferences, parseHeading, type Passage } from "@scriptorium/core";
import type { TextBlock } from "./markdown.ts";

/**
 * "GÊNESIS 1:1 • No princípio GÊNESIS 1:2-5 • Domingo": várias entradas do sumário num bloco só.
 * Depois do endereço vem o título; numa lista de citações, como "(Is 6:5; cf. João 12:39)", não.
 */
const ENTRY = /(?<![(;,]\s*)(?<![Cc]f\.?\s*)(?<![\p{L}\d])(?:[1-3]\s*)?\p{Lu}\p{L}+\s+\d{1,3}\s?[:.]\s?\d[\d:.\-–—―]*[a-dA-D]?\s*[•·|–—-]?\s*["“]?(?=\p{Lu})/gu;
const isDense = (text: string) => {
  const entries = text.match(ENTRY)?.length ?? 0;
  return entries >= 3 && text.length / entries <= 90;
};
/** "Glossário", "| 11-21 | 2": acompanha as entradas, mas não conta. Uma frase curta já é texto. */
const isSmall = (text: string) => text.length <= 40 && !/[.!?…]\W*$/.test(text);
/** Títulos seguidos, sem texto entre eles, que já são um sumário. */
const ENOUGH = 4;

/**
 * Os blocos do sumário: entradas com endereço, na ordem, sem nenhum texto entre elas.
 * Elas dizem onde o autor vai falar de cada trecho, mas não falam dele.
 */
export function contentsBlocks(blocks: readonly TextBlock[], language: "pt" | "en"): Set<number> {
  const found = new Set<number>();
  let run: { index: number; passage: Passage | null }[] = [];
  let count = 0;
  let last: Passage | undefined;
  const close = (end: number) => {
    // Depois do sumário pode vir logo o primeiro título de verdade, que volta ao começo.
    const final = run.at(-1);
    const before = run.slice(0, -1).findLast(({ passage }) => passage)?.passage;
    const real = final?.index === end - 1 && final.passage && before && final.passage.refStart < before.refStart;
    if (count - (real ? 1 : 0) >= ENOUGH) for (let i = run[0]!.index; i < (real ? final.index : end); i++) found.add(i);
    run = [];
    count = 0;
    last = undefined;
  };
  for (const [index, { text }] of blocks.entries()) {
    const dense = isDense(text);
    // O endereço vem escrito inteiro e abre a linha: "8:28" ou "Capítulo 8" sozinhos podem ser subtítulos.
    const named = !dense && text.length <= 200 && findReferences(text, { language })[0]?.start === 0 ? parseHeading(text, { language }) : null;
    if (!dense && !named) {
      if (run.length > 0 && !isSmall(text)) close(index);
      continue;
    }
    // "Romanos 8" e, dentro dele, "Romanos 8:1-4" são títulos encaixados.
    if (!(named && last && named.refStart >= last.refStart && named.refEnd <= last.refEnd)) count++;
    if (named) last = named;
    run.push({ index, passage: named });
  }
  close(blocks.length);
  return found;
}
