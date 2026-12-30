import { randomUUID } from "node:crypto";
import { basename, delimiter, extname } from "node:path";
import type { BibleChoice } from "@scriptorium/importer";
import { app, type BrowserWindow, dialog, type OpenDialogOptions } from "electron";
import type { BibleAdded, BibleReview, ImportKind, ImportOutcome, ImportProgress, ImportReport } from "../shared/api.ts";
import { Worker } from "./worker.ts";
import type { BibleResult, CheckResult, ImportResult } from "./worker-process.ts";

const TEXT = ["epub", "docx", "html", "htm", "xhtml", "md", "markdown", "txt"];
const MATERIAL = [...TEXT, "pdf"];
/** Formatos que só existem para Bíblias. O ZIP traz os livros em USFM. */
const BIBLE_ONLY = ["usfm", "sfm", "zip"];

const DIALOGS: Record<ImportKind, OpenDialogOptions & { forced: string }> = {
  material: {
    forced: "SCRIPTORIUM_IMPORT_FILE",
    title: "Adicionar materiais",
    filters: [{ name: "PDF, EPUB, Word, HTML, Markdown e texto", extensions: MATERIAL }],
  },
  bible: {
    forced: "SCRIPTORIUM_BIBLE_FILE",
    title: "Adicionar uma Bíblia ou um dicionário Strong",
    filters: [{ name: "Bíblias em EPUB, Word, HTML, texto ou USFM, e dicionário em PDF", extensions: [...BIBLE_ONLY, ...MATERIAL] }],
  },
};

export async function chooseFiles(window: BrowserWindow | null, kind: ImportKind): Promise<string[]> {
  const { forced, ...choice } = DIALOGS[kind];
  // A janela do sistema não aceita comandos dos testes, que indicam os arquivos por aqui.
  const files = process.env[forced];
  if (!app.isPackaged && files) return files.split(delimiter);
  const options: OpenDialogOptions = { ...choice, buttonLabel: "Adicionar", properties: ["openFile", "multiSelections"] };
  const { canceled, filePaths } = await (window ? dialog.showOpenDialog(window, options) : dialog.showOpenDialog(options));
  return canceled ? [] : filePaths;
}

const importer = new Worker();
export const stopImport = () => importer.stop();

/** Por que um formato não serve, e o que fazer. */
function refuse(path: string, accepted: string): string {
  const extension = extensionOf(path);
  if (extension === "doc") return "Este é o formato antigo do Word. Abra o arquivo no Word e salve como .docx.";
  if (/^(?:mobi|azw3?|kfx)$/.test(extension)) return "Este é um formato do Kindle, que o app não lê. Use a versão em EPUB, se houver.";
  return `Este formato não é aceito. Use ${accepted}.`;
}

/** Arquivos à espera de uma resposta da pessoa. A interface só conhece o nome e este código. */
const waiting = new Map<string, readonly string[]>();
/** Os que só falharam: ao tentar de novo, o app ainda pergunta o que eles são. */
const unsure = new Set<string>();
export const isSure = (ref: string): boolean => !unsure.has(ref);
function keep(paths: readonly string[], sure = true): string {
  const ref = randomUUID();
  if (!sure) unsure.add(ref);
  waiting.set(ref, paths);
  return ref;
}
export const filesOf = (ref: string): readonly string[] => waiting.get(ref) ?? [];

const extensionOf = (path: string) => extname(path).slice(1).toLowerCase();

/** sure: a pessoa já disse que são materiais, mesmo parecendo uma Bíblia. */
export async function importFiles(
  libraryFile: string,
  files: readonly string[],
  sure: boolean,
  onProgress: (progress: ImportProgress) => void,
): Promise<Omit<ImportReport, "commentaries">> {
  const outcomes: ImportOutcome[] = [];
  const failed: string[] = [];
  const report = (cancelled: boolean) => ({ outcomes, cancelled, ...(failed.length > 0 && { retry: { ref: keep(failed, sure), count: failed.length } }) });
  for (const [i, path] of files.entries()) {
    const file = basename(path);
    if (BIBLE_ONLY.includes(extensionOf(path))) {
      outcomes.push({ file, message: "Este formato é de Bíblia. Use “Adicionar Bíblia”, em Bíblias." });
      continue;
    }
    if (!MATERIAL.includes(extensionOf(path))) {
      outcomes.push({ file, message: refuse(path, "PDF, EPUB, Word (.docx), HTML, Markdown (.md) ou TXT") });
      continue;
    }
    const show = (fraction: number) => onProgress({ file, index: i + 1, total: files.length, fraction });
    show(0);
    const result = await importer.run<ImportResult>({ library: libraryFile, file: path, sure }, show);
    if (!result) return report(true);
    if ("message" in result) failed.push(path);
    outcomes.push("looksLike" in result ? { file, ref: keep([path]), looksLike: result.looksLike } : { file, ...result });
  }
  return report(false);
}

/** Lê uma Bíblia, de um ou mais arquivos, ou um dicionário Strong, sem gravar nada. Null se a pessoa cancelou. */
export async function reviewBible(libraryFile: string, files: readonly string[], onProgress: (progress: ImportProgress) => void): Promise<BibleReview | null> {
  if (files.length === 0) return null;
  const file = files.length === 1 ? basename(files[0]!) : `${files.length} arquivos`;
  const other = files.find((path) => ![...BIBLE_ONLY, ...MATERIAL].includes(extensionOf(path)));
  if (other) return { file, message: refuse(other, "EPUB, Word (.docx), HTML, Markdown (.md), TXT ou USFM (.usfm, .sfm ou .zip)") };
  onProgress({ file, index: 1, total: 1, fraction: 0 });
  const result = await importer.run<CheckResult>({ library: libraryFile, check: [...files] }, () => {});
  if (!result) return null;
  if ("message" in result) return { file, message: result.message };
  const ref = keep(files);
  if ("dictionary" in result) return { file, ref, dictionary: result.dictionary };
  return "check" in result ? { file, ref, check: result.check } : { file, ref };
}

export async function saveBible(libraryFile: string, ref: string, choice: BibleChoice, onProgress: (progress: ImportProgress) => void): Promise<BibleAdded | null> {
  const files = filesOf(ref);
  onProgress({ file: choice.title, index: 1, total: 1, fraction: 0.5 });
  const result = await importer.run<BibleResult>({ library: libraryFile, bible: [...files], choice }, () => {});
  if (!result) return null;
  if ("added" in result) waiting.delete(ref);
  return "added" in result ? result.added : result;
}
