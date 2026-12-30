import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { type Db, getPassageText } from "@scriptorium/db";
import type { RelatedPassage } from "../shared/api.ts";

/** Feito por scripts/cross-references.mjs, com os dados do OpenBible.info. */
const FILE = join(import.meta.dirname, "../../resources/cross-references.gz");
let index: Map<number, string> | undefined;

/** Só a linha do versículo é interpretada: o arquivo inteiro tem 340 mil passagens. */
function read(): Map<number, string> {
  const lines = gunzipSync(readFileSync(FILE)).toString("latin1").split("\n");
  return new Map(lines.map((line) => [Number(line.slice(0, 8)), line.slice(line.indexOf(" ") + 1)]));
}

/** As passagens relacionadas a um versículo, das mais votadas às menos. Fica de fora o que a Bíblia em leitura não tem. */
export function listRelated(library: Db, bcv: number, bibleId: number): RelatedPassage[] {
  index ??= read();
  return (index.get(bcv)?.split(" ") ?? []).flatMap((item) => {
    const [refStart, refEnd = refStart] = item.split("-").map(Number) as [number, number?];
    const text = getPassageText(library, bibleId, refStart, refEnd);
    return text ? [{ refStart, refEnd, text }] : [];
  });
}
