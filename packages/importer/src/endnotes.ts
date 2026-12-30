import { decodeBcv } from "@scriptorium/core";
import type { FoundNote } from "./bible-notes.ts";
import type { Verse } from "./html-bible.ts";

/** Texto fora dos versículos, e quantos versículos vieram antes dele. */
export interface Stray {
  at: number;
  text: string;
}

interface Token {
  rank: number;
  start: number;
  end: number;
}

interface Call extends Token {
  verse: Verse;
  note?: FoundNote;
}

/** "[a]", "[ ak ]" ou "[12]". */
const LABEL = /\[\s*(?:([a-z]{1,3})|(\d{1,3}))\s*\]/g;
/** "1:26" ou "1:1-3", logo depois do rótulo. */
const ADDRESS = /^\s*(\d{1,3})\s?[:.]\s?(\d{1,3})(?:\s?[-–—]\s?(\d{1,3})(?![\d:]))?/;

/** a = 1, z = 26, aa = 27; os números ficam longe das letras. */
const rankOf = (letters: string | undefined, digits: string | undefined) =>
  letters ? [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 96, 0) : 100_000 + Number(digits);

const tokensOf = (text: string): Token[] => [...text.matchAll(LABEL)].map((match) => ({ rank: rankOf(match[1], match[2]), start: match.index, end: match.index + match[0].length }));

/**
 * Notas reunidas no fim de um livro ou capítulo, com chamadas como "[ak]" no meio do texto: saem as duas, e as notas são devolvidas à parte.
 * Uma palavra entre colchetes também pode ser da tradução, como "[e]". Por isso só vale quando
 * a sequência de rótulos recomeça e corresponde às chamadas que vieram antes.
 */
export function removeEndnotes(verses: Verse[], strays: readonly Stray[] = [], placed: readonly FoundNote[] = []): { notes: FoundNote[]; strays: Set<Stray> } {
  const used = new Set<Stray>();
  const cuts = new Map<Verse, Call[]>();
  const cut: Verse[] = [];
  const found: FoundNote[] = [];
  let calls: Call[] = [];
  let book = 0;

  /** Onde começam as notas no texto; undefined se não há nenhuma. */
  const settle = (text: string, own: Verse | undefined): number | undefined => {
    const tokens = tokensOf(text);
    if (tokens.length === 0) return undefined;
    let first = tokens.length - 1;
    while (first > 0 && tokens[first - 1]!.rank < tokens[first]!.rank) first--;
    const notes = new Map(
      tokens.slice(first).map(({ rank, end }) => {
        const [, chapter, from, to] = ADDRESS.exec(text.slice(end, end + 20)) ?? [];
        return [rank, chapter ? { chapter: Number(chapter), from: Number(from), to: Number(to ?? from) } : null] as const;
      }),
    );
    const start = tokens[first]!.start;
    if (!/(?:^|[.!?…:;\]][”"’'»)\]]*)\s*$/.test(text.slice(0, start))) return undefined;

    const before = own ? [...calls, ...tokens.slice(0, first).map((token) => ({ ...token, verse: own }))] : calls;
    const matched: Call[] = [];
    let placed = 0;
    let last = 0;
    for (const call of before) {
      const note = notes.get(call.rank);
      if (note === undefined || call.rank <= last) continue;
      const from = decodeBcv(call.verse.bcv);
      const until = decodeBcv(call.verse.end ?? call.verse.bcv).verse;
      const here = note !== null && note.chapter === from.chapter && note.from <= until && note.to >= from.verse;
      // Sem endereço, ou com ele um pouco fora, só a que vem a seguir na contagem.
      if (!here && !(call.rank === last + 1 && (!note || note.chapter === from.chapter))) continue;
      if (here) placed++;
      matched.push(call);
      last = call.rank;
    }
    if (placed === 0 && (matched.length < 3 || matched.length < notes.size * 0.5)) return undefined;

    for (const call of matched) cuts.set(call.verse, [...(cuts.get(call.verse) ?? []), call]);
    const callOf = new Map(matched.map((call) => [call.rank, call]));
    for (const [i, { rank, end }] of tokens.entries()) {
      if (i < first) continue;
      const call = callOf.get(rank);
      const note: FoundNote = { place: call?.verse ?? null, book: book || null, text: text.slice(end, tokens[i + 1]?.start).trim() };
      if (call) call.note = note;
      found.push(note);
    }
    calls = [];
    return start;
  };

  const read = (stray: Stray) => {
    if (settle(stray.text, undefined) === 0) used.add(stray);
  };
  let next = 0;
  for (const [i, verse] of verses.entries()) {
    while (strays[next] && strays[next]!.at <= i) read(strays[next++]!);
    const own = Math.floor(verse.bcv / 1_000_000);
    if (own !== book) calls = [];
    book = own;
    const start = settle(verse.text, verse);
    if (start === undefined) calls.push(...tokensOf(verse.text).map((token) => ({ ...token, verse })));
    else {
      // Só apara no fim: até lá, as posições das chamadas ainda valem.
      verse.text = verse.text.slice(0, start);
      cut.push(verse);
    }
  }
  while (strays[next]) read(strays[next++]!);

  const callsIn = Map.groupBy(placed.flatMap(({ call }) => call ?? []), (call) => call.in);
  for (const [verse, list] of cuts) {
    const calls = callsIn.get(verse) ?? [];
    callsIn.set(verse, calls);
    for (const { start, end, note } of list.sort((a, b) => b.start - a.start)) {
      const length = verse.text.length;
      const before = verse.text.slice(0, start).trimEnd();
      const after = verse.text.slice(end);
      verse.text = before + (/^[\p{L}\p{N}]/u.test(after) ? " " : "") + after;
      // As chamadas depois desta andam junto com o texto.
      for (const call of calls) if (call.at > start) call.at = Math.max(before.length, call.at + verse.text.length - length);
      if (note) calls.push((note.call = { in: verse, at: before.length }));
    }
  }
  for (const verse of cut) {
    const spaces = verse.text.length - verse.text.trimStart().length;
    verse.text = verse.text.trim();
    for (const call of callsIn.get(verse) ?? []) call.at = Math.min(verse.text.length, Math.max(0, call.at - spaces));
  }
  return { notes: found, strays: used };
}
