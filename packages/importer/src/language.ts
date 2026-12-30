import { foldText } from "@scriptorium/core";

/** Palavras que existem em uma língua e não nas outras. */
const WORDS = {
  pt: new Set("nao em uma um ao aos do da dos das os seu sua porem foi pelo pela mais isso ele".split(" ")),
  en: new Set("the and of unto that was his is with for to from which".split(" ")),
  es: new Set("el los las y del una sus en con su".split(" ")),
};

export type Language = keyof typeof WORDS;

/** O idioma que as palavras mostram, ou null quando não dá para saber. */
export function guessLanguage(texts: readonly string[]): Language | null {
  const words = foldText(texts.join(" ")).match(/\p{L}+/gu) ?? [];
  const scores = (Object.keys(WORDS) as Language[]).map((language) => ({ language, score: words.filter((word) => WORDS[language].has(word)).length }));
  const [best, second] = scores.sort((a, b) => b.score - a.score);
  return best!.score > second!.score ? best!.language : null;
}

/** Trechos espalhados pela obra: a abertura de uma tradução pode estar toda na língua original. */
export function sampleOf(texts: readonly string[], limit = 300_000): string[] {
  const total = texts.reduce((sum, { length }) => sum + length, 0);
  const step = Math.max(1, Math.ceil(total / limit));
  return texts.filter((_, i) => i % step === 0);
}
