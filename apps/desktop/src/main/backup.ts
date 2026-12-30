import { readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Backup, BackupError, countBackup, type Db, getSetting, listAnnotations, listHighlights, listResources, listStudies, parseBackup, readBackup, restoreBackup, restoreCorrections, restoreVerseCorrections, setSetting } from "@scriptorium/db";
import { app, type BrowserWindow, dialog, type OpenDialogOptions, type SaveDialogOptions } from "electron";
import type { BackupReview, BackupSaved, Restored } from "../shared/api.ts";

const LAST = "lastBackup";
const FILTERS = [{ name: "Cópia do Scriptorium", extensions: ["json"] }];
/** Uma vida inteira de notas cabe com folga. */
const MAX_BYTES = 200_000_000;

/** A janela do sistema não aceita comandos dos testes, que indicam o arquivo por aqui. */
const forced = () => (app.isPackaged ? undefined : process.env["SCRIPTORIUM_BACKUP_FILE"]);

export function lastBackup(user: Db): number | null {
  const at = getSetting(user, LAST);
  return typeof at === "number" ? at : null;
}

/** Null se a pessoa desistiu. */
export async function saveBackup(user: Db, window: BrowserWindow | null): Promise<BackupSaved | null> {
  const now = new Date();
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
  const options: SaveDialogOptions = {
    title: "Guardar uma cópia",
    buttonLabel: "Guardar",
    defaultPath: join(app.getPath("documents"), `Anotações do Scriptorium ${day}.json`),
    filters: FILTERS,
  };
  const file = forced() ?? (await (window ? dialog.showSaveDialog(window, options) : dialog.showSaveDialog(options))).filePath;
  if (!file) return null;
  const backup = readBackup(user, now.getTime());
  const text = JSON.stringify(backup, null, 1);
  // Uma cópia anterior só dá lugar à nova depois que ela está inteira no disco.
  const draft = `${file}.parte`;
  try {
    writeFileSync(draft, text);
    if (readFileSync(draft, "utf8") !== text) throw new Error("A cópia não confere.");
    renameSync(draft, file);
  } catch {
    rmSync(draft, { force: true });
    return { message: "Não foi possível guardar a cópia. Confira se há espaço e se o lugar aceita arquivos, e tente de novo." };
  }
  setSetting(user, LAST, backup.createdAt);
  return { at: backup.createdAt, count: countBackup(backup) };
}

/** A cópia lida, à espera da resposta da pessoa. */
let pending: Backup | undefined;

/** Lê uma cópia sem mudar nada. Null se a pessoa desistiu. */
export async function reviewBackup(user: Db, window: BrowserWindow | null): Promise<BackupReview | null> {
  const options: OpenDialogOptions = { title: "Restaurar uma cópia", buttonLabel: "Abrir", properties: ["openFile"], filters: FILTERS };
  const file = forced() ?? (await (window ? dialog.showOpenDialog(window, options) : dialog.showOpenDialog(options))).filePaths[0];
  if (!file) return null;
  try {
    if (statSync(file).size > MAX_BYTES) throw new BackupError("Este arquivo é grande demais para ser uma cópia do Scriptorium.");
    pending = parseBackup(readFileSync(file, "utf8"));
  } catch (error) {
    return { message: error instanceof BackupError ? error.message : "Não foi possível abrir este arquivo." };
  }
  return { at: pending.createdAt, copy: countBackup(pending), here: countBackup(readBackup(user, 0)) };
}

export function restorePending(library: Db, user: Db): Restored {
  if (!pending) throw new Error("Nenhuma cópia à espera.");
  const works = new Set(listResources(library).map(({ key }) => key));
  const away = pending.annotations.filter(({ kind, resource_hash }) => kind === "highlight" && !works.has(resource_hash!)).length;
  restoreBackup(user, pending);
  restoreCorrections(library, user, pending.corrections ?? []);
  restoreVerseCorrections(library, user, pending.verses ?? []);
  pending = undefined;
  return { annotations: listAnnotations(user), highlights: listHighlights(user), studies: listStudies(user), away };
}
