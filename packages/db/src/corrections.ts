import type { Bcv } from "@scriptorium/core";
import type { Db } from "./open.ts";
import { type BlockInput, insertBlock } from "./write.ts";

/** Uma mudança da pessoa num material: estes parágrafos seguidos deram lugar a estes. */
export interface Correction {
  id: string;
  /** A chave do material. */
  work: string;
  /** Onde o trecho começa, no texto já com as correções anteriores. */
  at: number;
  old: BlockInput[];
  now: BlockInput[];
  /** O que vem antes e depois, para reencontrar o lugar quando o arquivo é lido de outro jeito. */
  before: string;
  after: string;
  time: number;
}

export interface SavedCorrection extends Correction {
  /** O trecho não está mais no material: a correção fica guardada, sem efeito. */
  missed: boolean;
}

const near = (text = "") => text.replace(/\s+/g, " ").trim();
const beforeOf = (text?: string) => near(text).slice(-60);
const afterOf = (text?: string) => near(text).slice(0, 60);

/** Onde o trecho está agora: o de vizinhos iguais e, entre esses, o mais próximo. */
function locate(texts: readonly string[], run: readonly string[], { at, before, after }: Pick<Correction, "at" | "before" | "after">): number | undefined {
  const fits = (from: number) => from >= 0 && from + run.length <= texts.length && run.every((text, i) => texts[from + i] === text);
  const score = (from: number) => Number(beforeOf(texts[from - 1]) === before) + Number(afterOf(texts[from + run.length]) === after);
  if (fits(at) && score(at) === 2) return at;
  let best: { from: number; score: number } | undefined;
  for (let from = 0; from <= texts.length - run.length; from++) {
    if (!fits(from)) continue;
    const found = score(from);
    // Um trecho vazio cabe em qualquer lugar: só os vizinhos dizem qual é o dele.
    if (run.length === 0 && found === 0) continue;
    if (!best || found > best.score || (found === best.score && Math.abs(from - at) < Math.abs(best.from - at))) best = { from, score: found };
  }
  return best?.from;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Só o que a pessoa mudou vale; no resto, fica o que a leitura de agora diz. */
function merge(here: readonly BlockInput[], old: readonly BlockInput[], now: readonly BlockInput[]): BlockInput[] {
  if (here.length === 0) return [...now];
  return now.map((block, i) => {
    const k = Math.min(i, old.length - 1), was = old[k]!, is = here[k]!;
    return {
      ...block,
      ...(block.kind === was.kind && { kind: is.kind, level: is.level }),
      ...(same(block.anchor, was.anchor) && { anchor: is.anchor }),
      ...(block.text === was.text && same(block.anchor, was.anchor) && { mentions: is.mentions }),
      page: is.page ?? null,
    };
  });
}

/** Refaz as correções, na ordem, sobre uma leitura nova. Diz onde cada uma ficou; at é null para a que perdeu o lugar. */
export function applyCorrections(read: readonly BlockInput[], corrections: readonly Correction[]): { blocks: BlockInput[]; places: { id: string; at: number | null }[] } {
  const blocks = [...read];
  const texts = blocks.map(({ text }) => text);
  const places = corrections.map((item) => {
    const { id, old, now } = item;
    const at = locate(texts, old.map(({ text }) => text), item);
    if (at === undefined) {
      // A leitura nova pode já trazer o texto como a pessoa o deixou.
      const done = now.length > 0 ? locate(texts, now.map(({ text }) => text), item) : undefined;
      return { id, at: done ?? null };
    }
    const next = merge(blocks.slice(at, at + old.length), old, now);
    blocks.splice(at, old.length, ...next);
    texts.splice(at, old.length, ...next.map(({ text }) => text));
    return { id, at };
  });
  return { blocks, places };
}

/** Parágrafos seguidos como a importação os gravou. */
export function readBlocks(library: Db, resourceId: number, from: number, count: number): BlockInput[] {
  const rows = library
    .prepare("SELECT id, kind, level, text, page FROM blocks WHERE resource_id = ? AND sort_order >= ? AND sort_order < ? ORDER BY sort_order")
    .all(resourceId, from, from + count) as (Pick<BlockInput, "kind" | "level" | "text"> & { id: number; page: number | null })[];
  const links = library.prepare("SELECT kind, ref_start AS refStart, ref_end AS refEnd, start_offset AS start, end_offset AS end FROM links WHERE block_id = ? ORDER BY start_offset, id");
  return rows.map(({ id, ...block }) => {
    const found = links.all(id) as { kind: string; refStart: Bcv; refEnd: Bcv; start: number; end: number }[];
    const anchor = found.find(({ kind }) => kind === "anchor");
    return {
      ...block,
      anchor: anchor ? { refStart: anchor.refStart, refEnd: anchor.refEnd } : null,
      mentions: found.filter(({ kind }) => kind === "mention").map(({ refStart, refEnd, start, end }) => ({ refStart, refEnd, start, end })),
    };
  });
}

const textsOf = (library: Db, resourceId: number) => library.prepare("SELECT text FROM blocks WHERE resource_id = ? ORDER BY sort_order").pluck().all(resourceId) as string[];

function replaceRun(library: Db, resourceId: number, at: number, count: number, blocks: readonly BlockInput[]): void {
  library.prepare("DELETE FROM blocks WHERE resource_id = ? AND sort_order >= ? AND sort_order < ?").run(resourceId, at, at + count);
  const by = blocks.length - count;
  if (by !== 0) {
    // Em dois passos: num só, uma posição nova encontraria a antiga do vizinho.
    library.prepare("UPDATE blocks SET sort_order = -(sort_order + ?) WHERE resource_id = ? AND sort_order >= ?").run(by, resourceId, at + count);
    library.prepare("UPDATE blocks SET sort_order = -sort_order WHERE resource_id = ? AND sort_order < 0").run(resourceId);
  }
  const insert = insertBlock(library, resourceId);
  for (const [i, block] of blocks.entries()) insert(at + i, block);
}

/** Troca o trecho no material já gravado. Undefined se ele não está lá. */
function applyTo(library: Db, resourceId: number, item: Correction): number | undefined {
  const at = locate(textsOf(library, resourceId), item.old.map(({ text }) => text), item);
  if (at !== undefined) replaceRun(library, resourceId, at, item.old.length, merge(readBlocks(library, resourceId, at, item.old.length), item.old, item.now));
  return at;
}

export function listCorrections(user: Db, work?: string): SavedCorrection[] {
  const rows = user.prepare("SELECT body, at, missed FROM corrections WHERE @work IS NULL OR work = @work ORDER BY position").all({ work: work ?? null }) as { body: string; at: number; missed: number }[];
  return rows.map(({ body, at, missed }) => ({ ...(JSON.parse(body) as Correction), at, missed: missed === 1 }));
}

function store(user: Db, item: Correction, missed: boolean): void {
  user.prepare("INSERT INTO corrections (id, work, at, missed, body) VALUES (?, ?, ?, ?, ?)").run(item.id, item.work, item.at, Number(missed), JSON.stringify(item));
}

function settle(user: Db, places: readonly { id: string; at: number | null }[]): void {
  const found = user.prepare("UPDATE corrections SET at = ?, missed = 0 WHERE id = ?");
  const lost = user.prepare("UPDATE corrections SET missed = 1 WHERE id = ?");
  for (const { id, at } of places) if (at === null) lost.run(id);
    else found.run(at, id);
}

const keyOf = (library: Db, resourceId: number) => library.prepare("SELECT key FROM resources WHERE id = ? AND kind = 'commentary'").pluck().get(resourceId) as string | undefined;

/** Quantos parágrafos, a partir de um, seguem no mesmo trecho. Sem versículo, só até o próximo título: dali em diante o assunto é outro. */
export function sameRun(library: Db, resourceId: number, at: number, most: number): number {
  const rows = library
    .prepare("SELECT b.kind, a.ref_start AS refStart, a.ref_end AS refEnd FROM blocks b LEFT JOIN links a ON a.block_id = b.id AND a.kind = 'anchor' WHERE b.resource_id = ? AND b.sort_order >= ? ORDER BY b.sort_order LIMIT ?")
    .all(resourceId, at, most) as { kind: string; refStart: Bcv | null; refEnd: Bcv | null }[];
  const [first] = rows;
  const end = rows.findIndex(({ kind, refStart, refEnd }, i) => i > 0 && (refStart !== first!.refStart || refEnd !== first!.refEnd || (refStart === null && kind === "heading")));
  return end < 0 ? rows.length : end;
}

/** Muda parágrafos seguidos de um material e guarda a mudança, para refazê-la quando o arquivo for lido de novo. */
export function correct(library: Db, user: Db, resourceId: number, at: number, count: number, now: BlockInput[]): void {
  const work = keyOf(library, resourceId);
  const around = readBlocks(library, resourceId, Math.max(0, at - 1), count + 2);
  const lead = at > 0 ? 1 : 0;
  const old = around.slice(lead, lead + count);
  if (!work || old.length !== count) throw new Error("O trecho não existe.");
  user.transaction(() => {
    store(user, { id: crypto.randomUUID(), work, at, old, now, before: beforeOf(lead ? around[0]!.text : undefined), after: afterOf(around[lead + count]?.text), time: Date.now() }, false);
    library.transaction(() => replaceRun(library, resourceId, at, count, now)).immediate();
  }).immediate();
}

/** Desfaz a última correção do material. Devolve onde ela estava. */
export function undoCorrection(library: Db, user: Db, resourceId: number): number | undefined {
  const work = keyOf(library, resourceId);
  const last = work === undefined ? undefined : listCorrections(user, work).at(-1);
  if (!last) return undefined;
  return user.transaction(() => {
    user.prepare("DELETE FROM corrections WHERE id = ?").run(last.id);
    if (last.missed) return undefined;
    return library.transaction(() => applyTo(library, resourceId, { ...last, old: last.now, now: last.old })).immediate();
  }).immediate();
}

/** Para a importação: refaz, sobre o que acabou de ser lido, o que a pessoa já tinha corrigido naquele material. */
export type Corrector = (work: string, blocks: readonly BlockInput[]) => {
  blocks: readonly BlockInput[];
  /** Guarda onde cada correção ficou, depois que a leitura entrou na biblioteca. */
  settle(): void;
};
export const correctorOf = (user: Db): Corrector => (work, read) => {
  const { blocks, places } = applyCorrections(read, listCorrections(user, work));
  return { blocks, settle: () => user.transaction(() => settle(user, places)).immediate() };
};

/** Junta as correções de uma cópia às daqui e as faz nos materiais que já estão na biblioteca. */
export function restoreCorrections(library: Db, user: Db, corrections: readonly Correction[]): void {
  const here = new Set(user.prepare("SELECT id FROM corrections").pluck().all());
  const resource = library.prepare("SELECT id FROM resources WHERE key = ? AND kind = 'commentary'").pluck();
  user.transaction(() => {
    library.transaction(() => {
      for (const item of corrections) {
        if (here.has(item.id)) continue;
        const id = resource.get(item.work) as number | undefined;
        const at = id === undefined ? undefined : applyTo(library, id, item);
        store(user, { ...item, at: at ?? item.at }, at === undefined);
      }
    }).immediate();
  }).immediate();
}

/** Os parágrafos que a pessoa mudou, nos lugares de agora. */
export function correctedPlaces(corrections: readonly SavedCorrection[]): number[] {
  let places: number[] = [];
  for (const { at, old, now, missed } of corrections) {
    if (missed) continue;
    const by = now.length - old.length;
    places = places.flatMap((place) => (place < at ? place : place < at + old.length ? [] : place + by));
    places.push(...now.map((_, i) => at + i));
  }
  return places.sort((a, b) => a - b);
}

const isRange = (value: unknown) => {
  const { refStart, refEnd } = (value ?? {}) as { refStart?: unknown; refEnd?: unknown };
  return Number.isSafeInteger(refStart) && Number.isSafeInteger(refEnd) && (refStart as number) <= (refEnd as number);
};
const isBlock = (value: unknown): value is BlockInput => {
  const block = value as BlockInput | null;
  return typeof block === "object" && block !== null && ["heading", "paragraph", "quote", "list-item"].includes(block.kind) && typeof block.text === "string"
    && (block.level === null || Number.isSafeInteger(block.level)) && (block.anchor === null || isRange(block.anchor))
    && (block.page === undefined || block.page === null || Number.isSafeInteger(block.page))
    && Array.isArray(block.mentions) && block.mentions.every((item) => isRange(item) && Number.isSafeInteger(item.start) && Number.isSafeInteger(item.end));
};

export function isCorrection(value: unknown): value is Correction {
  const item = value as Correction | null;
  return typeof item === "object" && item !== null && [item.id, item.work, item.before, item.after].every((text) => typeof text === "string") && item.id !== "" && item.work !== ""
    && Number.isSafeInteger(item.at) && item.at >= 0 && Number.isSafeInteger(item.time)
    && Array.isArray(item.old) && item.old.length > 0 && item.old.every(isBlock) && Array.isArray(item.now) && item.now.every(isBlock);
}
