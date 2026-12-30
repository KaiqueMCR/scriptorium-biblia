import type { TextRange } from "./search.ts";

/** Um trecho lembrado pelas próprias palavras e pelo que vem em volta: continua achável se o texto mudar um pouco. */
export interface Quote {
  quote: string;
  before: string;
  after: string;
}

/** Quanto do texto em volta basta para distinguir duas ocorrências iguais. */
export const CONTEXT = 32;

export function locateQuote(text: string, { quote, before, after }: Quote): TextRange | null {
  if (!quote) return null;
  let best: { start: number; score: number } | undefined;
  for (let start = text.indexOf(quote); start >= 0; start = text.indexOf(quote, start + 1)) {
    const end = start + quote.length;
    let score = 0;
    for (let i = 1; i <= before.length && text[start - i] === before[before.length - i]; i++) score++;
    for (let i = 0; i < after.length && text[end + i] === after[i]; i++) score++;
    if (!best || score > best.score) best = { start, score };
  }
  return best ? { start: best.start, end: best.start + quote.length } : null;
}
