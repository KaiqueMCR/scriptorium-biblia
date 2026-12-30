import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

/** Feito por scripts/strong-words.mjs, com os dados do STEPBible.org. */
const FILE = join(import.meta.dirname, "../../resources/strong-words.gz");
let index: Map<string, { lemma: string; translit: string }> | undefined;

/** A palavra em grego ou hebraico de um número Strong. O dicionário da pessoa nem sempre a traz. */
export function findOriginal(strongId: string): { lemma: string; translit: string } | undefined {
  index ??= new Map(
    gunzipSync(readFileSync(FILE)).toString("utf8").split("\n").map((line) => {
      const [id, lemma, translit] = line.split("\t") as [string, string, string];
      return [id, { lemma, translit }];
    }),
  );
  return index.get(strongId);
}
