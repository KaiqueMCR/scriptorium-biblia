import { expect, it } from "vitest";
import { describeMorph } from "./morph.ts";

it.each([
  ["N-ASF", "substantivo feminino, acusativo singular"],
  ["N-NSM-P", "substantivo masculino, nominativo singular"],
  ["A-NSN-C", "adjetivo neutro comparativo, nominativo singular"],
  ["A-NUI", "numeral indeclinável"],
  ["P-1GS", "pronome pessoal, 1ª pessoa, genitivo singular"],
  ["P-GSM", "pronome pessoal masculino, genitivo singular"],
  ["F-3DSM", "pronome reflexivo masculino, 3ª pessoa, dativo singular"],
  ["S-1PNPM", "pronome possessivo masculino, 1ª pessoa do plural, nominativo plural"],
  ["V-PAI-3S", "verbo no indicativo, presente, voz ativa, 3ª pessoa do singular"],
  ["V-2AAP-GSN", "verbo no particípio, aoristo, voz ativa, genitivo singular neutro"],
  ["V-PAN", "verbo no infinitivo, presente, voz ativa"],
  ["PRT-N", "partícula de negação"],
  ["CONJ", "conjunção"],
  ["", ""],
  ["Zz-9", ""],
])("descreve %s", (code, text) => expect(describeMorph(code)).toBe(text));
