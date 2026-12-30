/** Um pedaço de texto da página, com o lugar dele em px. */
export interface PageItem {
  text: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
}
export type Box = Omit<PageItem, "text">;

const solid = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
/** Letras que bastam para reconhecer um lugar da página. */
const ENOUGH = 28;

/** Onde um parágrafo está na página: uma caixa por coluna. Vazio se não for achado, porque foi corrigido ou começa em outra página. */
export function findOnPage(items: readonly PageItem[], paragraph: string): Box[] {
  const wanted = solid(paragraph);
  if (!wanted) return [];
  const parts = items.map(({ text }) => solid(text));
  const page = parts.join("");
  // Uma palavra corrigida no começo não impede de achar o resto.
  let start = -1;
  for (let from = 0; start < 0 && (from === 0 || from + ENOUGH <= wanted.length); from += 12) {
    const found = page.indexOf(wanted.slice(from, from + ENOUGH));
    if (found >= 0) start = Math.max(0, found - from);
  }
  if (start < 0) return [];
  // O fim do parágrafo diz onde parar; se ele continua na outra página, vai até onde o tamanho alcança.
  const tail = wanted.slice(-ENOUGH);
  const last = page.indexOf(tail, start);
  const end = last >= 0 && last - start < wanted.length * 1.3 ? last + tail.length : start + wanted.length;

  const boxes: Box[] = [];
  let at = 0;
  for (const [i, part] of parts.entries()) {
    const inside = part.length > 0 && at < end && at + part.length > start;
    at += part.length;
    if (!inside) continue;
    const { left, top, right, bottom } = items[i]!;
    const box = boxes.at(-1);
    // Subir mais que uma linha é começar outra coluna.
    if (!box || bottom < box.bottom - (bottom - top) * 2) boxes.push({ left, top, right, bottom });
    else Object.assign(box, { left: Math.min(box.left, left), top: Math.min(box.top, top), right: Math.max(box.right, right), bottom: Math.max(box.bottom, bottom) });
  }
  return boxes;
}
