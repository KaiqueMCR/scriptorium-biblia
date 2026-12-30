export interface Book {
  /** Posição no cânon protestante, de 1 a 66. */
  number: number;
  osis: string;
  name: string;
  chapters: number;
}

const DATA: ReadonlyArray<readonly [osis: string, name: string, chapters: number]> = [
  ["Gen", "Gênesis", 50], ["Exod", "Êxodo", 40], ["Lev", "Levítico", 27],
  ["Num", "Números", 36], ["Deut", "Deuteronômio", 34], ["Josh", "Josué", 24],
  ["Judg", "Juízes", 21], ["Ruth", "Rute", 4], ["1Sam", "1 Samuel", 31],
  ["2Sam", "2 Samuel", 24], ["1Kgs", "1 Reis", 22], ["2Kgs", "2 Reis", 25],
  ["1Chr", "1 Crônicas", 29], ["2Chr", "2 Crônicas", 36], ["Ezra", "Esdras", 10],
  ["Neh", "Neemias", 13], ["Esth", "Ester", 10], ["Job", "Jó", 42],
  ["Ps", "Salmos", 150], ["Prov", "Provérbios", 31], ["Eccl", "Eclesiastes", 12],
  ["Song", "Cânticos", 8], ["Isa", "Isaías", 66], ["Jer", "Jeremias", 52],
  ["Lam", "Lamentações", 5], ["Ezek", "Ezequiel", 48], ["Dan", "Daniel", 12],
  ["Hos", "Oseias", 14], ["Joel", "Joel", 3], ["Amos", "Amós", 9],
  ["Obad", "Obadias", 1], ["Jonah", "Jonas", 4], ["Mic", "Miqueias", 7],
  ["Nah", "Naum", 3], ["Hab", "Habacuque", 3], ["Zeph", "Sofonias", 3],
  ["Hag", "Ageu", 2], ["Zech", "Zacarias", 14], ["Mal", "Malaquias", 4],
  ["Matt", "Mateus", 28], ["Mark", "Marcos", 16], ["Luke", "Lucas", 24],
  ["John", "João", 21], ["Acts", "Atos", 28], ["Rom", "Romanos", 16],
  ["1Cor", "1 Coríntios", 16], ["2Cor", "2 Coríntios", 13], ["Gal", "Gálatas", 6],
  ["Eph", "Efésios", 6], ["Phil", "Filipenses", 4], ["Col", "Colossenses", 4],
  ["1Thess", "1 Tessalonicenses", 5], ["2Thess", "2 Tessalonicenses", 3],
  ["1Tim", "1 Timóteo", 6], ["2Tim", "2 Timóteo", 4], ["Titus", "Tito", 3],
  ["Phlm", "Filemom", 1], ["Heb", "Hebreus", 13], ["Jas", "Tiago", 5],
  ["1Pet", "1 Pedro", 5], ["2Pet", "2 Pedro", 3], ["1John", "1 João", 5],
  ["2John", "2 João", 1], ["3John", "3 João", 1], ["Jude", "Judas", 1],
  ["Rev", "Apocalipse", 22],
];

export const BOOKS: readonly Book[] = DATA.map(([osis, name, chapters], index) => ({
  number: index + 1,
  osis,
  name,
  chapters,
}));

export function getBook(number: number): Book {
  const book = BOOKS[number - 1];
  if (!book) throw new RangeError(`Livro inválido: ${number}`);
  return book;
}
