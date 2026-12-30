import { decodeBcv, encodeBcv } from "@scriptorium/core";
import { countBooks, type Db, findFirstVerse, getChapter, getSetting, hasNumberedBible, listResources, listSources, removeWorks, spansBooks } from "@scriptorium/db";
import { CATALOG, GREEK_LEXICON, OWN_BIBLE, OWN_DICTIONARY } from "@scriptorium/importer/catalog";
import { app } from "electron";
import type { CatalogWork, OwnBible, OwnDictionary, InstallOutcome, InstallProgress } from "../shared/api.ts";
import { dropOriginals } from "./originals.ts";
import { Worker } from "./worker.ts";

const BOOKS = { bible: [1, 66], original: [40, 66] } as const;

export function readCatalog(library: Db): CatalogWork[] {
  const installed = new Map(listResources(library).map(({ key, id }) => [key, id]));
  return CATALOG.map(({ key, kind, title, about, sample = "", language, license, files, bundled }) => {
    const id = installed.get(key);
    const status = id === undefined ? "available" : spansBooks(library, id, BOOKS[kind]) ? "installed" : "partial";
    return { key, kind, title, about, sample, language, license, bytes: files.reduce((sum, { bytes }) => sum + bytes, 0), bundled: bundled !== undefined, status };
  });
}

/** João 1, um começo conhecido, ou o primeiro capítulo de uma Bíblia que não o tem. */
function startOf(library: Db, id: number): OwnBible["start"] {
  if (getChapter(library, [id], 43, 1).length > 0) return { book: 43, chapter: 1 };
  const { book, chapter } = decodeBcv(findFirstVerse(library, id) ?? encodeBcv(43, 1, 1));
  return { book, chapter };
}

/** As Bíblias que a pessoa trouxe de arquivos dela. */
export function readOwnBibles(library: Db): OwnBible[] {
  return listResources(library).flatMap(({ id, key, title, language }) => (key?.startsWith(OWN_BIBLE) ? [{ key, title, language, books: countBooks(library, id), start: startOf(library, id) }] : []));
}

/** O dicionário Strong que a pessoa trouxe. */
export function readDictionary(library: Db): OwnDictionary | null {
  const found = listResources(library).find(({ key }) => key === OWN_DICTIONARY);
  return found ? { key: OWN_DICTIONARY, title: found.title } : null;
}

/** Guardado quando a Bíblia que vem com o app entra na biblioteca: quem a remover não a recebe de volta. */
export const BUNDLED_READY = "bundledReady";

/** A Bíblia que vem com o app, enquanto não entrou. Quem já tem uma com números Strong não precisa de outra. */
export function bundledToInstall(library: Db, user: Db): string | null {
  if (getSetting(user, BUNDLED_READY) === true || hasNumberedBible(library)) return null;
  return CATALOG.find(({ bundled }) => bundled)!.key;
}

export const isBundled = (key: string): boolean => CATALOG.some((item) => item.key === key && item.bundled);

export const installer = new Worker();

export async function installWork(library: Db, key: string, onProgress: (progress: InstallProgress) => void): Promise<InstallOutcome> {
  const mirror = app.isPackaged ? undefined : process.env["SCRIPTORIUM_MIRROR"];
  const result = await installer.run<"installed">({ library: library.name, work: key, mirror }, (fraction) => onProgress({ key, fraction }));
  return result ?? "cancelled";
}

export function removeWork(library: Db, key: string): void {
  const work = CATALOG.find((item) => item.key === key);
  if (key.startsWith(OWN_BIBLE) || key === OWN_DICTIONARY) {
    const files = listSources(library, key);
    removeWorks(library, [key]);
    dropOriginals(library, files.map(({ hash }) => hash));
  } else if (work) removeWorks(library, work.kind === "original" ? [key, GREEK_LEXICON.key] : [key]);
}
