import { type BlockInput, correct, correctedPlaces, type Db, listCommentaries, listCorrections, listResources, readBlocks, sameRun } from "@scriptorium/db";
import { mentionsIn } from "@scriptorium/importer/mentions";
import type { CorrectionChange, Corrections } from "../shared/api.ts";

/** Um trecho maior que isso é um livro inteiro sem versículo: levá-lo junto não seria uma correção. */
const RUN = 500;

const workOf = (library: Db, id: number) => {
  const work = listCommentaries(library).find((item) => item.id === id);
  if (!work) throw new Error("O material não está mais na biblioteca.");
  return work;
};

export function readCorrections(library: Db, user: Db, id: number): Corrections {
  const saved = listCorrections(user, workOf(library, id).key);
  return { count: saved.length, missed: saved.filter(({ missed }) => missed).length, places: correctedPlaces(saved) };
}

/** Faz a mudança no material, com as citações do texto novo, e a guarda. */
export function correctWork(library: Db, user: Db, id: number, change: CorrectionChange): Corrections {
  const language = listResources(library).find((item) => item.id === id)?.language;
  const { at } = change;
  const count = "blocks" in change ? change.count : change.follow ? sameRun(library, id, at, RUN) : 1;
  const old = readBlocks(library, id, at, count);
  const next = "blocks" in change
    ? change.blocks.map(({ refStart, refEnd, ...block }) => ({ ...block, anchor: refStart === null || refEnd === null ? null : { refStart, refEnd } }))
    : old.map((block) => ({ ...block, anchor: change.passage }));
  const same = (a: BlockInput["anchor"], b: BlockInput["anchor"]) => a?.refStart === b?.refStart && a?.refEnd === b?.refEnd;
  const now = next.map(({ kind, level, text, anchor }, i): BlockInput => {
    const was = old[Math.min(i, old.length - 1)]!;
    const kept = was.text === text && same(was.anchor, anchor);
    // O título que dá o trecho não é uma citação dele mesmo.
    const found = kind === "heading" ? [] : mentionsIn(text, anchor, language === "en" ? "en" : "pt");
    return { kind, level, text, anchor, page: was.page ?? null, mentions: kept ? was.mentions : found.map(({ refStart, refEnd, start, end }) => ({ refStart, refEnd, start, end })) };
  });
  correct(library, user, id, at, count, now);
  return readCorrections(library, user, id);
}
