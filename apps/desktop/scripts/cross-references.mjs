/**
 * Gera resources/cross-references.gz a partir do arquivo do OpenBible.info.
 * Fonte: https://www.openbible.info/labs/cross-references/ (CC BY 4.0).
 *
 * node scripts/cross-references.mjs cross_references.txt
 *
 * Uma linha por versículo: o endereço e as passagens, da mais votada à menos ("45008028 60005010 45005003-45005005").
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { BOOKS, encodeBcv, lastVerse } from "@scriptorium/core";

const numbers = new Map(BOOKS.map(({ osis }, index) => [osis, index + 1]));
const address = (text) => {
  const [name, chapter, verse] = text.split(".");
  const book = numbers.get(name);
  if (!book || !(Number(verse) >= 1 && Number(verse) <= lastVerse(book, Number(chapter)))) throw new Error(`Endereço desconhecido: ${text}`);
  return encodeBcv(book, Number(chapter), Number(verse));
};

const found = new Map();
let dropped = 0;
for (const line of readFileSync(process.argv[2], "utf8").split("\n").slice(1)) {
  if (!line) continue;
  const [source, target, votes] = line.split("\t");
  const from = address(source);
  const [start, end = start] = target.split("-").map(address);
  // Mais votos contra do que a favor, ou a passagem que inclui o próprio versículo.
  if (Number(votes) < 0 || end < start || (start <= from && from <= end)) {
    dropped++;
    continue;
  }
  if (!found.has(from)) found.set(from, []);
  found.get(from).push({ start, end, votes: Number(votes) });
}
const lines = [...found].sort(([a], [b]) => a - b).map(([from, items]) => {
  const passages = items.sort((a, b) => b.votes - a.votes || a.start - b.start).map(({ start, end }) => (start === end ? start : `${start}-${end}`));
  return [from, ...passages].join(" ");
});
const file = join(import.meta.dirname, "../resources/cross-references.gz");
const bytes = gzipSync(lines.join("\n"), { level: 9 });
writeFileSync(file, bytes);
console.log(`${lines.length} versículos, ${[...found.values()].reduce((sum, { length }) => sum + length, 0)} passagens, ${dropped} de fora, ${bytes.length} bytes.`);
