import { tidy } from "./html.ts";
import type { PdfItem, PdfPage } from "./pdf.ts";

/** Um verbete de um dicionário Strong. */
export interface StrongEntry {
  /** "G4286" ou "H0430", como no texto original. */
  strongId: string;
  translit: string;
  /** Um sentido por linha, com o número do dicionário: "1a) com os olhos". */
  senses: string;
}

/** O último código de cada língua; depois dele vêm sinônimos e gramática, que não são palavras. */
const LAST = { G: 5624, H: 8674 };
const SENSE = /^(\d{1,2}(?:[a-z]\d{0,2}){0,4})\)\s*/;

interface Row {
  text: string;
  /** O tamanho da letra que abre a linha. */
  size: number;
}

function toRows(items: readonly PdfItem[]): Row[] {
  const rows: Row[] = [];
  let last: PdfItem | undefined;
  for (const item of items) {
    const row = rows.at(-1);
    if (row && last && Math.abs(item.y - last.y) < 4) {
      // Uma letra de outro tamanho encosta na anterior sem espaço nenhum no arquivo.
      row.text += item.size === last.size ? item.text : ` ${item.text}`;
    } else if (item.text.trim()) rows.push({ text: item.text, size: item.size });
    else continue;
    last = item;
  }
  return rows;
}

/**
 * Lê um dicionário Strong em PDF: o número em letra maior, a palavra, a origem e os sentidos numerados.
 * Vazio se o arquivo não for um.
 */
export function readStrong(pages: readonly PdfPage[]): StrongEntry[] {
  const entries = new Map<string, StrongEntry>();
  let headings = 0;
  let entry: { id: string; translit: string; senses: string[] } | undefined;
  const close = () => {
    // Um número repetido é erro do dicionário: vale o primeiro.
    if (entry && entry.senses.length > 0 && !entries.has(entry.id)) entries.set(entry.id, { strongId: entry.id, translit: entry.translit, senses: entry.senses.map(tidy).join("\n") });
    entry = undefined;
  };
  for (const { items } of pages) {
    for (const { text, size } of toRows(items)) {
      const line = text.trim();
      const [, number, rest = ""] = (size >= 13 && /^(\d{1,5})(?!\d)(.*)$/su.exec(line)) || [];
      if (number) {
        close();
        headings++;
        const language = /\p{Script=Greek}/u.test(rest) ? "G" : /\p{Script=Hebrew}/u.test(rest) ? "H" : undefined;
        if (!language || Number(number) < 1 || Number(number) > LAST[language]) continue;
        // Um verbete pode trazer variantes da palavra, cada uma com a sua transliteração: basta a primeira.
        const translit = /[\p{Script=Latin}'’‘`]+(?:[ -][\p{Script=Latin}'’‘`]+)*/u.exec(rest)?.[0] ?? "";
        entry = { id: `${language}${number.replace(/^0+/, "").padStart(4, "0")}`, translit, senses: [] };
      } else if (!entry) continue;
      // Antes dos sentidos, a palavra pode seguir na linha de baixo; depois deles, letra maior é outra parte do livro.
      else if ((size >= 13 && entry.senses.length > 0) || /^Sin[ôo]nimos ver/i.test(line)) close();
      else if (SENSE.test(line)) entry.senses.push(line);
      else if (entry.senses.length > 0) entry.senses.push(`${entry.senses.pop()} ${line}`);
    }
  }
  close();
  // Um livro com capítulos numerados tem alguns títulos parecidos; um dicionário é só isso.
  return entries.size >= 20 && entries.size >= pages.length && entries.size > headings * 0.8 ? [...entries.values()] : [];
}
