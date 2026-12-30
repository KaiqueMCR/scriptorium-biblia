/** Endereço bíblico BBCCCVVV. Capítulo 0 = introdução do livro; versículo 0 = título. */
export type Bcv = number;

export interface Reference {
  book: number;
  chapter: number;
  verse: number;
}

function assertInRange(name: string, value: number, min: number, max: number): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`${name} inválido: ${value}`);
  }
}

export function encodeBcv(book: number, chapter: number, verse: number): Bcv {
  assertInRange("Livro", book, 1, 66);
  assertInRange("Capítulo", chapter, 0, 999);
  assertInRange("Versículo", verse, 0, 999);
  return book * 1_000_000 + chapter * 1_000 + verse;
}

export function decodeBcv(bcv: Bcv): Reference {
  const reference = {
    book: Math.floor(bcv / 1_000_000),
    chapter: Math.floor(bcv / 1_000) % 1_000,
    verse: bcv % 1_000,
  };
  encodeBcv(reference.book, reference.chapter, reference.verse);
  return reference;
}

/** Intervalo do capítulo inteiro, incluindo o título (versículo 0). */
export function chapterRange(book: number, chapter: number): { start: Bcv; end: Bcv } {
  return { start: encodeBcv(book, chapter, 0), end: encodeBcv(book, chapter, 999) };
}
