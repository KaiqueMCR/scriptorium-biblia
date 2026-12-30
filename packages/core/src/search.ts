import { foldText } from "./text.ts";

export interface SearchQuery {
  /** Cada grupo precisa aparecer no texto; mais de uma palavra é uma frase exata. */
  groups: { words: string[]; prefix: boolean }[];
}

export interface TextRange {
  start: number;
  end: number;
}

const WORD = /[\p{L}\p{N}\p{M}]+/gu;
const wordsOf = (text: string) => [...text.matchAll(WORD)].map(([word]) => foldText(word)).filter(Boolean);

/** "graça de Deus" entre aspas é frase exata. A última palavra vale como começo de palavra, a menos que exact peça só a palavra inteira. */
export function parseQuery(input: string, exact = false): SearchQuery | null {
  const groups: SearchQuery["groups"] = [];
  for (const [, phrase, loose] of input.matchAll(/["“”]([^"“”]*)["“”]?|([^"“”]+)/g)) {
    if (phrase !== undefined) {
      const words = wordsOf(phrase);
      if (words.length > 0) groups.push({ words, prefix: false });
    } else for (const word of wordsOf(loose!)) groups.push({ words: [word], prefix: false });
  }
  const last = groups.at(-1);
  if (!exact && last && last.words.length === 1 && last.words[0]!.length > 1 && /[\p{L}\p{N}\p{M}]$/u.test(input.trimEnd())) last.prefix = true;
  // Uma letra sozinha traria quase tudo.
  return groups.some(({ words }) => words.join("").length > 1) ? { groups } : null;
}

/** Expressão do FTS5. As palavras vão entre aspas: nada do que a pessoa digita vira operador. */
export function toMatchExpression({ groups }: SearchQuery): string {
  return groups.map(({ words, prefix }) => `"${words.join(" ")}"${prefix ? "*" : ""}`).join(" ");
}

/** Onde a busca aparece no texto original, com acentos; null se faltar alguma palavra. */
export function findMatches(text: string, { groups }: SearchQuery): TextRange[] | null {
  const words = [...text.matchAll(WORD)].map((match) => ({ start: match.index, end: match.index + match[0].length, fold: foldText(match[0]) }));
  const found: TextRange[] = [];
  for (const { words: wanted, prefix } of groups) {
    const before = found.length;
    for (let i = 0; i + wanted.length <= words.length; i++) {
      const hit = wanted.every((word, j) => (prefix ? words[i + j]!.fold.startsWith(word) : words[i + j]!.fold === word));
      if (hit) found.push({ start: words[i]!.start, end: words[i + wanted.length - 1]!.end });
    }
    if (found.length === before) return null;
  }
  found.sort((a, b) => a.start - b.start || b.end - a.end);
  return found.filter((range, i) => i === 0 || range.start >= Math.max(...found.slice(0, i).map(({ end }) => end)));
}

/** Um trecho de texto longo em volta do primeiro resultado. */
export function excerpt(text: string, ranges: readonly TextRange[], size = 240): { text: string; ranges: TextRange[] } {
  if (text.length <= size) return { text, ranges: [...ranges] };
  const first = ranges[0]?.start ?? 0;
  const wanted = Math.min(Math.max(0, first - Math.round(size / 3)), text.length - size);
  const start = wanted <= 0 ? 0 : Math.min(first, text.indexOf(" ", wanted) + 1 || wanted);
  const limit = start + size;
  const space = text.lastIndexOf(" ", limit);
  const end = limit >= text.length ? text.length : space > start ? space : limit;
  const lead = start > 0 ? "…" : "";
  const shift = lead.length - start;
  return {
    text: lead + text.slice(start, end) + (end < text.length ? "…" : ""),
    ranges: ranges.filter((range) => range.start >= start && range.end <= end).map((range) => ({ start: range.start + shift, end: range.end + shift })),
  };
}
