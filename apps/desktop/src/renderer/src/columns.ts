/**
 * Troca a obra de uma coluna. Se ela já está em outra coluna, as duas trocam de lugar:
 * a mesma obra nunca ocupa duas colunas.
 */
export function chooseColumn<T>(columns: readonly T[], index: number, chosen: T): T[] {
  const current = columns[index]!;
  return columns.map((item, i) => (i === index ? chosen : item === chosen ? current : item));
}
