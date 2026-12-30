import { createHash } from "node:crypto";
import { baseStrong, normalizeText } from "@scriptorium/core";
import { type Db, getLexicon, insertLexicon, type LexiconInput, listResources, replaceResource, setSources } from "@scriptorium/db";
import { OWN_DICTIONARY } from "./catalog.ts";
import { ImportError } from "./error.ts";
import { type SourceFile, sourcesOf } from "./open.ts";
import { READER } from "./reader.ts";
import type { StrongEntry } from "./strong.ts";

/** O que a pessoa confere antes de gravar o dicionário. Nada aqui muda a biblioteca. */
export interface DictionaryCheck {
  hash: string;
  title: string;
  greek: number;
  hebrew: number;
  /** De 0 a 1, quanto do texto grego da biblioteca ele explica; null sem esse texto. */
  covered: number | null;
  sample: { strongId: string; word: string; senses: string };
  /** O nome do dicionário que sai para este entrar. */
  replaces: string | null;
}

const hashOf = ({ bytes }: SourceFile) => createHash("sha256").update(OWN_DICTIONARY).update(bytes).digest("hex");
const current = (library: Db) => listResources(library).find(({ key }) => key === OWN_DICTIONARY);

export function checkDictionary(library: Db, file: SourceFile, entries: readonly StrongEntry[]): DictionaryCheck {
  const codes = new Set(entries.map(({ strongId }) => strongId));
  const used = library
    .prepare("SELECT strong_id AS strongId, count(*) AS total FROM tokens WHERE strong_id IS NOT NULL GROUP BY strong_id")
    .all() as { strongId: string; total: number }[];
  const sum = (items: typeof used) => items.reduce((total, item) => total + item.total, 0);
  const all = sum(used);
  // πρόθεσις, "propósito", em Romanos 8:28.
  const sample = entries.find(({ strongId }) => strongId === "G4286") ?? entries.find(({ strongId }) => strongId.startsWith("G")) ?? entries[0]!;
  return {
    hash: hashOf(file),
    title: "Dicionário Strong",
    greek: entries.filter(({ strongId }) => strongId.startsWith("G")).length,
    hebrew: entries.filter(({ strongId }) => strongId.startsWith("H")).length,
    covered: all > 0 ? sum(used.filter(({ strongId }) => codes.has(baseStrong(strongId)))) / all : null,
    sample: { strongId: sample.strongId, word: getLexicon(library, sample.strongId).find(({ lemma }) => lemma)?.lemma ?? sample.translit, senses: sample.senses },
    replaces: current(library)?.title ?? null,
  };
}

/** A palavra do arquivo vem sem acentos e às vezes cortada: o app mostra a do texto original. */
export const toLexicon = (entries: readonly StrongEntry[]): LexiconInput[] =>
  entries.map(({ strongId, translit, senses }) => ({ strongId, lemma: "", translit, shortDef: "", fullDef: normalizeText(senses) }));

/** Grava o dicionário conferido, no lugar do que houver: dois explicariam cada palavra em dobro. */
export function addDictionary(library: Db, file: SourceFile, entries: readonly StrongEntry[], { title, hash }: { title: string; hash: string }): { title: string; replaced: boolean } {
  const name = normalizeText(title).trim();
  if (!name) throw new ImportError("Dê um nome ao dicionário.");
  if (hashOf(file) !== hash) throw new ImportError("O arquivo mudou depois da conferência. Escolha-o de novo.");
  const replaced = current(library) !== undefined;
  replaceResource(library, { key: OWN_DICTIONARY, kind: "lexicon", title: name, language: "pt", license: "", attribution: "", sourceUrl: "", hash }, (id) => {
    insertLexicon(library, id, toLexicon(entries));
    setSources(library, id, READER, sourcesOf([file]));
  });
  return { title: name, replaced };
}
