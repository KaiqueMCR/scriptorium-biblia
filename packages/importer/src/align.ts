import { normalizeText } from "@scriptorium/core";

/** O que a limpeza nunca tira nem troca de ordem: serve para achar no texto limpo um lugar do original. */
export const solid = (text: string) => normalizeText(text).replace(/[\s¶\u00AD]/g, "");

/** Onde cada letra de solid(text) está em text. */
export const solidPlaces = (text: string) => [...text.matchAll(/\S/gu)].flatMap(({ 0: char, index }) => Array.from({ length: char.length }, (_, i) => index + i));

/** Leva um ponto do original ao texto limpo, logo depois da mesma letra. Sem certeza, nada. */
export function pointIn(source: string, at: number, text: string): number | undefined {
  if (solid(source) !== solid(text)) return undefined;
  const before = solid(source.slice(0, at)).length;
  if (before === 0) return 0;
  const last = solidPlaces(text)[before - 1];
  return last === undefined ? undefined : last + 1;
}
