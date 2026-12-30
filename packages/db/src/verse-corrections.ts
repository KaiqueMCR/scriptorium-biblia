import { type Bcv, CONTEXT, locateQuote } from "@scriptorium/core";
import { type Highlight, listHighlights, moveHighlights } from "./highlights.ts";
import type { Db } from "./open.ts";
import { type BlockInput, insertNoteCalls, insertVerseMap, insertVerses, type NoteCallInput, notesKey, type StrongMark } from "./write.ts";

export interface VerseText {
  bcv: Bcv;
  text: string;
}

/** Um versículo com o que está preso às palavras dele. */
interface Verse extends VerseText {
  strong: StrongMark[];
  calls: { at: number; block: number }[];
  /** Os endereços comuns a que ele responde, se não é só o dele. */
  answers: Bcv[];
}

/** Uma mudança da pessoa numa Bíblia: estes versículos deram lugar a estes. */
export interface VerseCorrection {
  id: string;
  /** A chave da Bíblia. */
  work: string;
  /** Inteiros, para desfazer devolver também o que as palavras apagadas levaram. */
  was: Verse[];
  now: VerseText[];
  time: number;
}

/** Já existe um versículo no endereço pedido. */
export class TakenError extends Error {
  readonly bcv: Bcv;
  constructor(bcv: Bcv) {
    super(`Já existe um versículo em ${bcv}.`);
    this.bcv = bcv;
  }
}

interface Token {
  verse: number;
  start: number;
  end: number;
  text: string;
}
const tokensOf = (verses: readonly VerseText[]): Token[] =>
  verses.flatMap(({ text }, verse) => [...text.matchAll(/[\p{L}\p{N}\p{M}]+|[^\s]/gu)].map(({ 0: found, index }) => ({ verse, start: index, end: index + found.length, text: found })));

/** Mais que isso não é a correção de alguns versículos: o meio fica sem par. */
const MOST = 4_000_000;

/** Que palavra de agora é cada uma das de antes; -1 para a que saiu. */
function pair(old: readonly Token[], now: readonly Token[]): number[] {
  const pairs = old.map(() => -1);
  let head = 0;
  while (head < Math.min(old.length, now.length) && old[head]!.text === now[head]!.text) pairs[head] = head++;
  let tail = 0;
  while (tail < Math.min(old.length, now.length) - head && old.at(-1 - tail)!.text === now.at(-1 - tail)!.text) {
    pairs[old.length - 1 - tail] = now.length - 1 - tail;
    tail++;
  }
  const n = old.length - head - tail, m = now.length - head - tail;
  if (n > 0 && m > 0 && n * m <= MOST) {
    const width = m + 1;
    const best = new Uint32Array((n + 1) * width);
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
      best[i * width + j] = old[head + i]!.text === now[head + j]!.text ? best[(i + 1) * width + j + 1]! + 1 : Math.max(best[(i + 1) * width + j]!, best[i * width + j + 1]!);
    }
    for (let i = 0, j = 0; i < n && j < m;) {
      if (old[head + i]!.text === now[head + j]!.text) pairs[head + i++] = head + j++;
      else if (best[(i + 1) * width + j]! >= best[i * width + j + 1]!) i++;
      else j++;
    }
  }
  // Uma palavra só no lugar de outra é a mesma, corrigida: traduz o mesmo original.
  return pairs.map((to, i) => {
    if (to >= 0) return to;
    const before = i === 0 ? -1 : pairs[i - 1]!, after = i === pairs.length - 1 ? now.length : pairs[i + 1]!;
    const alone = (i === 0 || before >= 0) && after >= 0 && after - before === 2;
    return alone && /[\p{L}\p{N}]/u.test(old[i]!.text) && /[\p{L}\p{N}]/u.test(now[before + 1]!.text) ? before + 1 : -1;
  });
}

/** Leva aos textos novos o que estava preso às palavras que continuam. */
function carry(was: readonly Verse[], now: readonly VerseText[]): Verse[] {
  const old = tokensOf(was), next = tokensOf(now), pairs = pair(old, next);
  const result = now.map(({ bcv, text }): Verse => {
    const from = was.find((verse) => verse.text === text) ?? was.find((verse) => verse.bcv === bcv);
    return { bcv, text, strong: [], calls: [], answers: from ? from.answers.map((answer) => answer + bcv - from.bcv) : [] };
  });
  for (const [verse, { strong, calls, bcv }] of was.entries()) {
    const own = old.flatMap((token, i) => (token.verse === verse ? [i] : []));
    for (const { start, end, strongId } of strong) {
      const inside = own.filter((i) => old[i]!.end > start && old[i]!.start < end);
      const to = inside.map((i) => pairs[i]!);
      if (to.length === 0 || to.some((at, k) => at < 0 || at !== to[0]! + k || next[at]!.verse !== next[to[0]!]!.verse)) continue;
      const first = next[to[0]!]!, last = next[to.at(-1)!]!;
      // Um número pode cobrir só parte de uma palavra.
      const from = first.start + Math.max(0, start - old[inside[0]!]!.start), until = last.end - Math.max(0, old[inside.at(-1)!]!.end - end);
      if (until > from) result[first.verse]!.strong.push({ start: from, end: until, strongId });
    }
    for (const { at, block } of calls) {
      const before = own.filter((i) => old[i]!.end <= at && pairs[i]! >= 0).at(-1);
      const token = before === undefined ? undefined : next[pairs[before]!];
      const target = token ? result[token.verse] : (result.find((item) => item.bcv === bcv) ?? result[0]);
      if (target) target.calls.push({ at: token?.end ?? 0, block });
    }
  }
  return result;
}

/** O mesmo grifo no texto novo; undefined se não há o que mudar ou se as palavras saíram. */
export function followHighlight(item: Highlight, was: readonly VerseText[], now: readonly VerseText[]): Highlight | undefined {
  const lines = item.quote.split("\n");
  if (lines.length !== was.length) return undefined;
  const ranges = lines.map((quote, i) => locateQuote(was[i]!.text, { quote, before: i === 0 ? item.before : "", after: i === lines.length - 1 ? item.after : "" }));
  if (ranges.some((range) => !range)) return undefined;
  const old = tokensOf(was), next = tokensOf(now), pairs = pair(old, next);
  const first = old.findIndex(({ verse, end }) => verse === 0 && end > ranges[0]!.start);
  const last = old.findLastIndex(({ verse, start }) => verse === was.length - 1 && start < ranges.at(-1)!.end);
  // Uma palavra trocada na ponta continua dentro: vai do que vem antes ao que vem depois.
  const start = pairs[first]! >= 0 ? pairs[first]! : (pairs.slice(0, Math.max(0, first)).findLast((at) => at >= 0) ?? -1) + 1;
  const end = pairs[last]! >= 0 ? pairs[last]! : (pairs.slice(last + 1).find((at) => at >= 0) ?? next.length) - 1;
  if (first < 0 || last < 0 || start > end) return undefined;
  const a = next[start]!, b = next[end]!;
  const parts = now.slice(a.verse, b.verse + 1).map(({ text }, i, all) => text.slice(i === 0 ? a.start : 0, i === all.length - 1 ? b.end : undefined));
  const moved = {
    ...item,
    refStart: now[a.verse]!.bcv,
    refEnd: now[b.verse]!.bcv,
    quote: parts.join("\n"),
    before: now[a.verse]!.text.slice(Math.max(0, a.start - CONTEXT), a.start),
    after: now[b.verse]!.text.slice(b.end, b.end + CONTEXT),
  };
  return moved.quote === item.quote && moved.refStart === item.refStart && moved.refEnd === item.refEnd ? undefined : moved;
}

/** Os versículos que uma mudança toca, no banco ou no que acabou de ser lido. */
interface Shelf {
  get(bcv: Bcv): Verse | undefined;
  replace(was: readonly Verse[], now: readonly Verse[]): void;
}

/** Faz a mudança. "done": a leitura já traz o texto como a pessoa o deixou. Undefined: o texto dali é outro. */
function apply(shelf: Shelf, { was, now }: VerseCorrection): { was: Verse[]; now: Verse[] } | "done" | undefined {
  const here = was.map(({ bcv }) => shelf.get(bcv));
  const free = now.every(({ bcv }) => was.some((verse) => verse.bcv === bcv) || !shelf.get(bcv));
  if (free && here.every((verse, i) => verse?.text === was[i]!.text)) {
    const found = here as Verse[], next = carry(found, now);
    shelf.replace(found, next);
    return { was: found, now: next };
  }
  const done = now.length > 0 && now.every(({ bcv, text }) => shelf.get(bcv)?.text === text) && was.every(({ bcv }) => now.some((verse) => verse.bcv === bcv) || !shelf.get(bcv));
  return done ? "done" : undefined;
}

/** Para onde foi cada nota chamada de um versículo que mudou de número. */
const movedNotes = (was: readonly Verse[], now: readonly Verse[]) =>
  was.flatMap(({ bcv, calls }) => calls.flatMap(({ block }) => {
    const to = now.find((verse) => verse.calls.some((call) => call.block === block))?.bcv;
    return to === undefined || to === bcv ? [] : [{ block, from: bcv, to }];
  }));

function shelfOf(library: Db, id: number): Shelf {
  const verse = library.prepare("SELECT id, bcv, text FROM verses WHERE resource_id = ? AND bcv = ?");
  const strong = library.prepare("SELECT start_offset AS start, end_offset AS end, strong_id AS strongId FROM verse_strong WHERE verse_id = ? ORDER BY 1, 3");
  const calls = library.prepare("SELECT at, block FROM note_calls WHERE resource_id = ? AND bcv = ? ORDER BY at, block");
  const answers = library.prepare("SELECT canonical_bcv FROM verse_map WHERE resource_id = ? AND source_bcv = ? ORDER BY 1").pluck();
  return {
    get(bcv) {
      const row = verse.get(id, bcv) as { id: number; bcv: Bcv; text: string } | undefined;
      return row && { bcv, text: row.text, strong: strong.all(row.id) as StrongMark[], calls: calls.all(id, bcv) as Verse["calls"], answers: answers.all(id, bcv) as Bcv[] };
    },
    replace(was, now) {
      for (const { bcv } of was) {
        library.prepare("DELETE FROM verses WHERE resource_id = ? AND bcv = ?").run(id, bcv);
        library.prepare("DELETE FROM verse_map WHERE resource_id = ? AND source_bcv = ?").run(id, bcv);
        library.prepare("DELETE FROM note_calls WHERE resource_id = ? AND bcv = ?").run(id, bcv);
      }
      insertVerses(library, id, now);
      insertVerseMap(library, id, now.flatMap(({ bcv, answers }) => answers.map((answer) => [bcv, answer] as const)));
      insertNoteCalls(library, id, callsOf(now));
      const move = library.prepare(
        `UPDATE links SET ref_start = @to, ref_end = @to WHERE kind = 'anchor' AND ref_start = @from AND ref_end = @from AND block_id =
         (SELECT b.id FROM blocks b JOIN resources n ON n.id = b.resource_id JOIN resources r ON n.key = @prefix || r.key WHERE r.id = @id AND b.sort_order = @block)`,
      );
      for (const item of movedNotes(was, now)) move.run({ ...item, id, prefix: notesKey("") });
    },
  };
}

/** Duas chamadas da mesma nota podem ter caído no mesmo ponto. */
const callsOf = (verses: readonly Verse[]): NoteCallInput[] =>
  verses.flatMap(({ bcv, calls }) => calls.filter(({ at, block }, i) => calls.findIndex((call) => call.at === at && call.block === block) === i).map(({ at, block }) => ({ bcv, at, block })));

export interface SavedVerseCorrection extends VerseCorrection {
  /** O texto dali mudou: a correção fica guardada, sem efeito. */
  missed: boolean;
}

export function listVerseCorrections(user: Db, work?: string): SavedVerseCorrection[] {
  const rows = user.prepare("SELECT body, missed FROM verse_corrections WHERE @work IS NULL OR work = @work ORDER BY position").all({ work: work ?? null }) as { body: string; missed: number }[];
  return rows.map(({ body, missed }) => ({ ...(JSON.parse(body) as VerseCorrection), missed: missed === 1 }));
}

function store(user: Db, item: VerseCorrection, missed: boolean): void {
  user.prepare("INSERT INTO verse_corrections (id, work, missed, body) VALUES (?, ?, ?, ?)").run(item.id, item.work, Number(missed), JSON.stringify(item));
}

const keyOf = (library: Db, id: number) => {
  const key = library.prepare("SELECT key FROM resources WHERE id = ? AND kind = 'bible'").pluck().get(id) as string | undefined;
  if (key === undefined) throw new Error("A Bíblia não está mais na biblioteca.");
  return key;
};

/** O endereço comum de um versículo. */
const commonOf = ({ bcv, text, answers }: Verse): VerseText => ({ bcv: answers[0] ?? bcv, text });

/** Troca os versículos e leva os grifos junto. */
function change(library: Db, user: Db, id: number, was: readonly Verse[], swap: () => readonly Verse[]): void {
  const work = keyOf(library, id);
  const touched = new Set(was.map((verse) => commonOf(verse).bcv));
  const read = library.prepare("SELECT v.bcv, v.text FROM verses v WHERE v.resource_id = ? AND v.bcv BETWEEN ? AND ? ORDER BY v.bcv");
  const items = listHighlights(user).filter((item) => item.work === work && [...touched].some((bcv) => bcv >= item.refStart && bcv <= item.refEnd));
  // Os vizinhos que não mudaram completam um grifo de vários versículos.
  const spans = items.map((item) => (read.all(id, item.refStart, item.refEnd) as VerseText[]).filter(({ bcv }) => !was.some((verse) => verse.bcv === bcv)));
  const now = swap().map(commonOf), old = was.map(commonOf);
  const order = (verses: VerseText[]) => verses.sort((a, b) => a.bcv - b.bcv);
  const moved = items.flatMap((item, i) => {
    const before = order([...old.filter(({ bcv }) => bcv >= item.refStart && bcv <= item.refEnd), ...spans[i]!]);
    // Fora do grifo, as palavras que passaram de um versículo a outro também contam.
    const after = order([...now, ...spans[i]!]);
    const rest = old.filter(({ bcv }) => bcv < item.refStart || bcv > item.refEnd);
    const usable = rest.length === 0 ? after : after.filter(({ text }) => !rest.some((verse) => verse.text === text));
    return followHighlight(item, before, usable) ?? [];
  });
  if (moved.length > 0) moveHighlights(user, moved);
}

const tidy = (text: string) => text.replace(/\s+/g, " ").trim();

/** Troca versículos de uma Bíblia por outros e guarda a mudança, para refazê-la quando o arquivo for lido de novo. Um texto vazio tira o versículo. */
export function correctVerses(library: Db, user: Db, id: number, from: readonly Bcv[], to: readonly VerseText[]): void {
  const work = keyOf(library, id);
  const now = to.map(({ bcv, text }) => ({ bcv, text: tidy(text) })).filter(({ text }) => text !== "").sort((a, b) => a.bcv - b.bcv);
  user.transaction(() => {
    library.transaction(() => {
      const shelf = shelfOf(library, id);
      const was = [...from].sort((a, b) => a - b).map((bcv) => {
        const verse = shelf.get(bcv);
        if (!verse) throw new Error("O versículo não existe.");
        return verse;
      });
      const taken = now.find(({ bcv }, i) => (!from.includes(bcv) && shelf.get(bcv)) || now[i + 1]?.bcv === bcv);
      if (taken) throw new TakenError(taken.bcv);
      const next = carry(was, now);
      change(library, user, id, was, () => {
        shelf.replace(was, next);
        return next;
      });
      store(user, { id: crypto.randomUUID(), work, was, now, time: Date.now() }, false);
    }).immediate();
  }).immediate();
}

/** Desfaz a última correção ou, com um endereço, todas as que mexeram naquele versículo. */
export function undoVerses(library: Db, user: Db, id: number, bcv?: Bcv): void {
  const all = listVerseCorrections(user, keyOf(library, id));
  let chosen = all.slice(-1);
  if (bcv !== undefined) {
    // Uma divisão liga dois versículos: voltar um sem o outro repetiria o texto.
    const places = new Set([bcv]);
    const linked = new Set<VerseCorrection>();
    for (let grew = true; grew;) {
      grew = false;
      for (const item of all) {
        const own = [...item.was, ...item.now].map((verse) => verse.bcv);
        if (item.missed || linked.has(item) || !own.some((place) => places.has(place))) continue;
        linked.add(item);
        for (const place of own) places.add(place);
        grew = true;
      }
    }
    chosen = all.filter((item) => linked.has(item));
  }
  user.transaction(() => {
    library.transaction(() => {
      const shelf = shelfOf(library, id);
      for (const { id: correction, was, now, missed } of chosen.reverse()) {
        user.prepare("DELETE FROM verse_corrections WHERE id = ?").run(correction);
        const here = now.map((verse) => shelf.get(verse.bcv));
        if (missed || !here.every((verse, i) => verse?.text === now[i]!.text)) continue;
        change(library, user, id, here as Verse[], () => {
          shelf.replace(here as Verse[], was);
          return was;
        });
      }
    }).immediate();
  }).immediate();
}

/** Os versículos que a pessoa mudou, nos endereços de agora. */
export function correctedVerses(corrections: readonly SavedVerseCorrection[]): Bcv[] {
  const places = new Set<Bcv>();
  for (const { was, now, missed } of corrections) {
    if (missed) continue;
    for (const { bcv } of was) places.delete(bcv);
    for (const { bcv } of now) places.add(bcv);
  }
  return [...places].sort((a, b) => a - b);
}

/** Uma Bíblia acabada de ler, antes de entrar na biblioteca. */
export interface BibleReading {
  verses: readonly (VerseText & { strong?: readonly StrongMark[] })[];
  pairs: readonly (readonly [source: Bcv, canonical: Bcv])[];
  calls: readonly NoteCallInput[];
  notes: readonly BlockInput[];
}
/** Refaz, sobre uma leitura nova, o que a pessoa já tinha corrigido naquela Bíblia. */
export type VerseCorrector = (work: string, reading: BibleReading) => BibleReading & { settle(): void };

export const verseCorrectorOf = (user: Db): VerseCorrector => (work, reading) => {
  const items = listVerseCorrections(user, work);
  if (items.length === 0) return { ...reading, settle: () => {} };
  const calls = Map.groupBy(reading.calls, ({ bcv }) => bcv), pairs = Map.groupBy(reading.pairs, ([source]) => source);
  const verses = new Map<Bcv, Verse>(reading.verses.map(({ bcv, text, strong = [] }) =>
    [bcv, { bcv, text, strong: [...strong], calls: (calls.get(bcv) ?? []).map(({ at, block }) => ({ at, block })), answers: (pairs.get(bcv) ?? []).map(([, canonical]) => canonical) }]));
  const notes = [...reading.notes];
  const shelf: Shelf = {
    get: (bcv) => verses.get(bcv),
    replace(was, now) {
      for (const { bcv } of was) verses.delete(bcv);
      for (const verse of now) verses.set(verse.bcv, verse);
      for (const { block, from, to } of movedNotes(was, now)) {
        const note = notes[block];
        if (note?.anchor?.refStart === from && note.anchor.refEnd === from) notes[block] = { ...note, anchor: { refStart: to, refEnd: to } };
      }
    },
  };
  const results = items.map((item) => ({ item, result: apply(shelf, item) }));
  const sorted = [...verses.values()].sort((a, b) => a.bcv - b.bcv);
  return {
    verses: sorted,
    pairs: sorted.flatMap(({ bcv, answers }) => answers.map((answer) => [bcv, answer] as const)),
    calls: callsOf(sorted),
    notes,
    settle: () => user.transaction(() => {
      for (const { item: { missed: _, ...item }, result } of results) {
        user.prepare("UPDATE verse_corrections SET missed = ?, body = ? WHERE id = ?").run(Number(!result), JSON.stringify(typeof result === "object" ? { ...item, was: result.was } : item), item.id);
      }
    }).immediate(),
  };
};

/** Junta as correções de uma cópia às daqui e as faz nas Bíblias que já estão na biblioteca. */
export function restoreVerseCorrections(library: Db, user: Db, corrections: readonly VerseCorrection[]): void {
  const here = new Set(user.prepare("SELECT id FROM verse_corrections").pluck().all());
  const resource = library.prepare("SELECT id FROM resources WHERE key = ? AND kind = 'bible'").pluck();
  user.transaction(() => {
    library.transaction(() => {
      for (const item of corrections) {
        if (here.has(item.id)) continue;
        const id = resource.get(item.work) as number | undefined;
        if (id === undefined) {
          store(user, item, true);
          continue;
        }
        const shelf = shelfOf(library, id);
        const was = item.was.flatMap(({ bcv }) => shelf.get(bcv) ?? []);
        let result: ReturnType<typeof apply>;
        change(library, user, id, was, () => {
          result = apply(shelf, item);
          return typeof result === "object" ? result.now : was;
        });
        store(user, typeof result! === "object" ? { ...item, was: result.was } : item, !result!);
      }
    }).immediate();
  }).immediate();
}

const isText = (value: unknown): value is VerseText => {
  const verse = value as VerseText | null;
  return typeof verse === "object" && verse !== null && Number.isSafeInteger(verse.bcv) && verse.bcv > 0 && typeof verse.text === "string" && verse.text !== "";
};
const isVerse = (value: unknown): value is Verse => {
  if (!isText(value)) return false;
  const { strong, calls, answers } = value as Verse;
  return Array.isArray(strong) && strong.every((mark) => Number.isSafeInteger(mark?.start) && Number.isSafeInteger(mark.end) && typeof mark.strongId === "string")
    && Array.isArray(calls) && calls.every((call) => Number.isSafeInteger(call?.at) && Number.isSafeInteger(call.block))
    && Array.isArray(answers) && answers.every(Number.isSafeInteger);
};

export function isVerseCorrection(value: unknown): value is VerseCorrection {
  const item = value as VerseCorrection | null;
  return typeof item === "object" && item !== null && typeof item.id === "string" && item.id !== "" && typeof item.work === "string" && item.work !== "" && Number.isSafeInteger(item.time)
    && Array.isArray(item.was) && item.was.length > 0 && item.was.every(isVerse) && Array.isArray(item.now) && item.now.every(isText);
}
