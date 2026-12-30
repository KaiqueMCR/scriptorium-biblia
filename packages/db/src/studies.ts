import { type Bcv, decodeBcv } from "@scriptorium/core";
import type { Db } from "./open.ts";
import { getSetting, setSetting } from "./settings.ts";

/** Um ponto de estudo a que a pessoa quer voltar. O nome é único. */
export interface SavedStudy {
  name: string;
  savedAt: number;
  book: number;
  chapter: number;
  verse: Bcv | null;
  /** Primeiro versículo visível na tela. */
  top: Bcv | null;
  /** Chaves das Bíblias abertas, na ordem das colunas. */
  columns: string[];
  /** Se o painel de estudo estava aberto, e em que aba. */
  study: boolean;
  view: string;
  /** O que estava aberto na aba Materiais: a obra pela chave, que sobrevive a uma reimportação, ou as passagens relacionadas de bcv, sem obra. */
  pin: { bcv: Bcv; group: string; work: string | null } | null;
}

const KEY = "studies";

const isPlace = (value: unknown): value is Bcv => {
  try {
    decodeBcv(value as number);
    return true;
  } catch {
    return false;
  }
};
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

export function isStudy(value: unknown): value is SavedStudy {
  if (!isObject(value)) return false;
  const { name, savedAt, book, chapter, verse, top, columns, study, view, pin } = value;
  return (
    typeof name === "string" && name.trim() !== "" && Number.isSafeInteger(savedAt) &&
    Number.isInteger(book) && Number.isInteger(chapter) && isPlace((book as number) * 1_000_000 + (chapter as number) * 1000) &&
    (verse === null || isPlace(verse)) && (top === null || isPlace(top)) &&
    Array.isArray(columns) && columns.every((key) => typeof key === "string") &&
    typeof study === "boolean" && typeof view === "string" &&
    (pin === null || (isObject(pin) && isPlace(pin["bcv"]) && typeof pin["group"] === "string" && (pin["work"] === null || typeof pin["work"] === "string")))
  );
}

/** Do guardado há menos tempo ao mais antigo. */
export function listStudies(user: Db): SavedStudy[] {
  const studies = getSetting(user, KEY);
  return Array.isArray(studies) ? studies.filter(isStudy).sort((a, b) => b.savedAt - a.savedAt) : [];
}

export function saveStudies(user: Db, studies: readonly unknown[]): void {
  setSetting(user, KEY, studies.filter(isStudy));
}

const same = (a: SavedStudy, b: SavedStudy) => {
  const point = ({ book, chapter, verse, columns, study, view, pin }: SavedStudy) => JSON.stringify([book, chapter, verse, columns, study, view, pin && [pin.bcv, pin.group, pin.work]]);
  return point(a) === point(b);
};

/** Junta sem apagar: se o mesmo nome guarda outro ponto aqui, o da cópia entra com outro nome. */
export function mergeStudies(here: readonly SavedStudy[], copy: readonly SavedStudy[]): SavedStudy[] {
  const all = [...here];
  for (const study of copy) {
    const find = (name: string) => all.find((item) => item.name.toLowerCase() === name.toLowerCase());
    let name = study.name;
    for (let n = 1; find(name) && !same(find(name)!, study); n++) name = `${study.name} (cópia${n > 1 ? ` ${n}` : ""})`;
    if (!find(name)) all.push({ ...study, name });
  }
  return all;
}
