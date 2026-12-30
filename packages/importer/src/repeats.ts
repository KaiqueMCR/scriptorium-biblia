import { foldText } from "@scriptorium/core";
import type { FoundNote } from "./bible-notes.ts";
import type { Verse } from "./html-bible.ts";

/** Um versículo que o arquivo traz duas vezes, com textos diferentes. */
export interface Doubt {
  /** O que ficou no texto. */
  kept: Verse;
  other: string;
}

const words = (text: string) => ` ${foldText(text).replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
const endOf = ({ bcv, end = bcv }: Verse) => end;

/**
 * Edições repetem trechos por engano ou de propósito, e uma repetição não pode impedir a Bíblia inteira de entrar.
 * Textos iguais viram um; as partes do título de um salmo se juntam; entre textos diferentes,
 * fica o que continua a contagem do capítulo. Recebe os versículos na ordem do arquivo e os devolve na da Bíblia.
 */
export function settleRepeats(read: readonly Verse[], notes: readonly FoundNote[]): { verses: Verse[]; doubts: Doubt[] } {
  const place = new Map(read.map((verse, i) => [verse, i]));
  const sorted = [...read].sort((a, b) => a.bcv - b.bcv || place.get(a)! - place.get(b)!);
  const chapterOf = (verse: Verse | undefined) => Math.floor((verse?.bcv ?? 0) / 1000);
  /** Quantos versículos seguidos há em volta deste, no arquivo. Um capítulo no lugar dele, entre os vizinhos, vale mais que qualquer contagem. */
  const run = (verse: Verse) => {
    const at = place.get(verse)!;
    let first = at, last = at;
    while (first > 0 && endOf(read[first - 1]!) + 1 === read[first]!.bcv) first--;
    let start = at, stop = at;
    while (start > 0 && chapterOf(read[start - 1]) === chapterOf(verse)) start--;
    while (stop < read.length - 1 && chapterOf(read[stop + 1]) === chapterOf(verse)) stop++;
    const placed = chapterOf(read[start - 1]) + 1 === chapterOf(verse) || chapterOf(read[stop + 1]) - 1 === chapterOf(verse);
    while (last < read.length - 1 && endOf(read[last]!) + 1 === read[last + 1]!.bcv) last++;
    return last - first + (placed ? 1000 : 0);
  };
  /** As chamadas de nota de um texto que mudou de lugar vão junto; as de um que saiu ficam no começo do versículo. */
  const moveCalls = (from: Verse, to: Verse, by: number | null) => {
    for (const { call } of notes) if (call?.in === from) Object.assign(call, { in: to, at: by === null ? 0 : call.at + by });
  };

  const verses: Verse[] = [];
  const doubts: Doubt[] = [];
  for (const verse of sorted) {
    const before = verses.at(-1);
    if (!before || endOf(before) < verse.bcv) {
      verses.push(verse);
      continue;
    }
    if (before.bcv < verse.bcv && endOf(verse) > endOf(before)) {
      // "2-3" e depois "3-4": cada um responde pelo que é só dele.
      if (verse.bcv - 1 > before.bcv) before.end = verse.bcv - 1;
      else delete before.end;
      verses.push(verse);
      continue;
    }
    const [old, own] = [words(before.text), words(verse.text)];
    if (old.includes(own)) {
      moveCalls(verse, before, null);
      continue;
    }
    if (verse.bcv % 1000 === 0 && !own.includes(old)) {
      moveCalls(verse, before, before.text.length + 1);
      before.text += ` ${verse.text}`;
      continue;
    }
    const better = before.bcv === verse.bcv && (own.includes(old) || run(verse) > run(before));
    const [kept, other] = better ? [verse, before] : [before, verse];
    moveCalls(other, kept, null);
    for (const doubt of doubts) if (doubt.kept === other) doubt.kept = kept;
    if (better) verses[verses.length - 1] = verse;
    if (!own.includes(old)) doubts.push({ kept, other: other.text });
  }
  return { verses, doubts };
}
