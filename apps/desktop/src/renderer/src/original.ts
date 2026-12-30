import type { StudyEntry, StudyWord } from "../../shared/api.ts";
import type { OriginalWord } from "./draft.ts";

/** Sem a pontuação e os colchetes da edição. */
export const bareWord = (word: string) => word.replace(/^[^\p{L}]+|[^\p{L}\p{M}'’᾽ʼ]+$/gu, "");

/** Null para o que nenhum léxico explica: não haveria a que voltar. */
export function originalOf({ word, translit, entries }: StudyWord, bcv: number, language: string): OriginalWord | null {
  const text = bareWord(word), entry = entries[0];
  return entry && text ? { kind: "original", text, translit: translit || entry.translit, language, strongId: entry.strongId, bcv } : null;
}

/** A palavra original por trás de uma palavra em português: a forma do versículo, se o texto grego está instalado, ou a do dicionário. */
export function behindOf({ form, lemma, translit, strongId }: StudyEntry, bcv: number): OriginalWord | null {
  const text = form ? bareWord(form) : lemma;
  return text ? { kind: "original", text, translit, language: strongId.startsWith("H") ? "hbo" : "grc", strongId, bcv } : null;
}
