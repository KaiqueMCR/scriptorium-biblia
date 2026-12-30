/**
 * Gera resources/strong-words.gz: a palavra em grego ou hebraico de cada número Strong, e como se lê a grega.
 * Fonte: TBESG e TAHOT, de STEPBible.org (CC BY 4.0). Só a palavra é aproveitada; os arquivos deles não vão no app.
 *
 * node scripts/strong-words.mjs TBESG.txt TAHOT-1.txt TAHOT-2.txt …
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const [greek, ...hebrew] = process.argv.slice(2);
const words = new Map();
for (const line of readFileSync(greek, "utf8").split("\n")) {
  const [, extended, , lemma, translit] = line.split("\t");
  const id = /^(G\d{4})/.exec(extended ?? "")?.[1];
  // Os sentidos de um mesmo número vêm em seguida, com a mesma palavra: basta o primeiro.
  if (id && Number(id.slice(1)) <= 5624 && lemma && !words.has(id)) words.set(id, `${lemma.split(",")[0].trim()}\t${translit.split(",")[0].trim()}`);
}
const counts = new Map();
for (const file of hebrew) {
  for (const [, id, lemma] of readFileSync(file, "utf8").matchAll(/(H\d{4})[A-Za-z]?=([\u0590-\u05FF][^=»}]*)=/g)) {
    if (Number(id.slice(1)) > 8674) continue;
    const forms = counts.get(id) ?? new Map();
    forms.set(lemma.trim(), (forms.get(lemma.trim()) ?? 0) + 1);
    counts.set(id, forms);
  }
}
// Um número com mais de uma grafia fica com a mais usada.
for (const [id, forms] of counts) words.set(id, `${[...forms].sort((a, b) => b[1] - a[1])[0][0]}\t`);
const lines = [...words].sort(([a], [b]) => (a < b ? -1 : 1)).map(([id, rest]) => `${id}\t${rest}`);
const file = join(import.meta.dirname, "../resources/strong-words.gz");
writeFileSync(file, gzipSync(lines.join("\n").normalize("NFC"), { level: 9 }));
console.log(`${lines.filter((line) => line[0] === "G").length} palavras gregas e ${counts.size} hebraicas.`);
