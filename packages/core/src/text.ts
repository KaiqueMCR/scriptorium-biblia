/** Forma em que todo texto é gravado. Posições de links se referem a ela. */
export function normalizeText(text: string): string {
  return text.normalize("NFC");
}

/**
 * Forma usada só para busca: sem acentos, vogais hebraicas ou sinais gregos.
 * Pode mudar o tamanho do texto, então nunca use suas posições no original.
 */
export function foldText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\u05BE/g, " ") // maqaf une palavras hebraicas
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/ς/g, "σ");
}
