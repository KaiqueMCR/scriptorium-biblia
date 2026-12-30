import { readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { type Corrector, correctorOf, listHighlights, listSources, moveHighlights, openLibrary, openUser, verseCorrectorOf } from "@scriptorium/db";
import { addBible, addDictionary, type BibleCheck, type BibleChoice, checkBible, checkDictionary, decodeText, type DictionaryCheck, getCatalogItem, importCommentary, ImportError, type ImportSummary, installItem, looksLikeBible, NotBibleError, openFile, type Reread, rereadWork, type SourceFile, updateItem } from "@scriptorium/importer";
import { download, DownloadError } from "./download.ts";
import { keepOriginal, readOriginal } from "./originals.ts";

export type Job = { library: string } & (
  /** sure: a pessoa já disse que é um material. */
  | { file: string; sure: boolean }
  | { check: string[] }
  | { bible: string[]; choice: BibleChoice }
  | { work: string; mirror?: string | undefined }
  /** A chave de uma obra da pessoa. */
  | { reread: string }
  /** A chave de uma obra que vem com o app. */
  | { update: string }
);
export type ImportResult = { summary: ImportSummary } | { looksLike: "bible" | "dictionary" } | { message: string };
export type CheckResult = { check: BibleCheck } | { dictionary: DictionaryCheck } | { looksLike: "material" } | { message: string };
export type BibleResult = { added: { title: string; replaced: boolean } } | { message: string };
export type UpdateResult = { updated: boolean } | { message: string };
export type RereadResult = { reread: Reread } | { message: string };
export type JobMessage<T> = { fraction: number } | { result: T | { message: string } };

const send = <T>(message: JobMessage<T>) => process.parentPort.postMessage(message);

let shown = 0;
/** Só quando a barra anda: mais que isso ocuparia a janela à toa. */
function report(fraction: number): void {
  if (fraction - shown < 0.01) return;
  shown = fraction;
  send({ fraction });
}

function open(file: string) {
  const library = openLibrary(file);
  // Um download e uma importação podem terminar juntos: o segundo espera a vez.
  library.pragma("busy_timeout = 60000");
  return library;
}

/** Lê os arquivos e faz o trabalho; o que der errado vira uma mensagem para a pessoa. */
async function withFiles<T>(paths: readonly string[], work: (files: SourceFile[]) => T | Promise<T>, onProgress?: (fraction: number) => void): Promise<T | { message: string }> {
  let files: SourceFile[];
  try {
    files = paths.map((path) => ({ name: basename(path), bytes: readFileSync(path) }));
  } catch {
    return { message: "Não foi possível abrir o arquivo. Confira se ele ainda está no mesmo lugar." };
  }
  try {
    return await work(await Promise.all(files.map((file) => openFile(file, onProgress))));
  } catch (error) {
    if (error instanceof ImportError) return { message: error.message };
    console.error(error);
    return { message: "Não foi possível importar este arquivo. Sua biblioteca continua como estava." };
  }
}

function withLibrary<T>(file: string, work: (library: ReturnType<typeof open>) => T): T {
  const library = open(file);
  try {
    return work(library);
  } finally {
    library.close();
  }
}

/** As anotações da pessoa, onde estão também as correções dela. */
async function withUser<T>(libraryFile: string, work: (user: ReturnType<typeof openUser>) => T | Promise<T>): Promise<T> {
  const user = openUser(join(dirname(libraryFile), "user.db"));
  user.pragma("busy_timeout = 60000");
  try {
    return await work(user);
  } finally {
    user.close();
  }
}

const OPENING = 0.7;
/** Bíblias em PDF esperam um teste com arquivos reais: um número trocado estragaria o texto. */
const PDF_BIBLE = "uma Bíblia em PDF ainda não é aceita. Se tiver a mesma em EPUB ou Word, use-a.";

const importFile = (libraryFile: string, path: string, sure: boolean, corrector: Corrector): Promise<ImportResult> =>
  withFiles<ImportResult>([path], ([file]) => {
    const pdf = /\.pdf$/i.test(path);
    if (!sure && file!.document?.strong) return { looksLike: "dictionary" };
    if (!sure && looksLikeBible(file!.document ?? decodeText(file!.bytes))) {
      return pdf ? { message: `Isto parece uma Bíblia, e ${PDF_BIBLE}` } : { looksLike: "bible" };
    }
    // Num PDF, abrir as páginas é a parte demorada.
    const start = pdf ? OPENING : 0;
    const summary = withLibrary(libraryFile, (library) => importCommentary(library, file!.bytes, file!.name, (fraction) => report(start + fraction * (1 - start)), file!.document, corrector));
    keepOriginal(libraryFile, path, file!.bytes);
    return { summary };
  }, (fraction) => report(fraction * OPENING));

const check = (libraryFile: string, paths: readonly string[]): Promise<CheckResult> =>
  withFiles<CheckResult>(paths, (files) => {
    const [file] = files;
    const strong = files.find(({ document }) => document?.strong);
    if (strong && files.length > 1) return { message: `“${strong.name}” é um dicionário. Adicione-o sozinho.` };
    if (strong) return { dictionary: withLibrary(libraryFile, (library) => checkDictionary(library, file!, strong.document!.strong!)) };
    if (paths.some((path) => /\.pdf$/i.test(path))) return { message: `Em PDF, o app só reconhece aqui um dicionário Strong, com os verbetes numerados, e não encontrou um neste arquivo; ${PDF_BIBLE}` };
    try {
      return { check: checkBible(files) };
    } catch (error) {
      if (error instanceof NotBibleError) return { looksLike: "material" };
      throw error;
    }
  });

const saveBible = (libraryFile: string, paths: readonly string[], choice: BibleChoice): Promise<BibleResult> =>
  withFiles<BibleResult>(paths, async (files) => {
    const [file] = files;
    const strong = file!.document?.strong;
    const added = await withUser(libraryFile, (user) => withLibrary(libraryFile, (library) => (strong ? addDictionary(library, file!, strong, choice) : addBible(library, files, choice, verseCorrectorOf(user)))));
    for (const [i, { bytes }] of files.entries()) keepOriginal(libraryFile, paths[i]!, bytes);
    return { added };
  });

async function reread(libraryFile: string, key: string): Promise<RereadResult> {
  const files = withLibrary(libraryFile, (library) => listSources(library, key)).map(({ name, hash }) => ({ name, bytes: readOriginal(libraryFile, hash) }));
  try {
    const opened = await Promise.all(files.map(({ name, bytes }) => {
      if (!bytes) throw new ImportError(`O original de “${name}” não está mais na pasta.`);
      return openFile({ name, bytes });
    }));
    return await withUser(libraryFile, (user) => {
      const highlights = listHighlights(user).filter(({ work }) => work === key);
      return { reread: withLibrary(libraryFile, (library) => rereadWork(library, key, opened, highlights, correctorOf(user), verseCorrectorOf(user))) };
    });
  } catch (error) {
    console.error(error);
    return { message: "Não foi possível ler o arquivo de novo." };
  }
}

const readBundled = (file: string) => readFileSync(join(import.meta.dirname, "../../resources", file));

async function update(libraryFile: string, key: string): Promise<UpdateResult> {
  const item = getCatalogItem(key);
  try {
    return await withUser(libraryFile, (user) => ({
      updated: withLibrary(libraryFile, (library) => updateItem(library, item, [readBundled(item.bundled!.file)], listHighlights(user), (moved) => moveHighlights(user, moved), verseCorrectorOf(user))),
    }));
  } catch (error) {
    console.error(error);
    return { message: "Não foi possível atualizar este texto." };
  }
}

/** Parte da barra que cabe ao download; o resto é preparar o texto. */
const DOWNLOAD = 0.85;

async function install(libraryFile: string, key: string, mirror?: string): Promise<"installed" | { message: string }> {
  const item = getCatalogItem(key);
  try {
    const files = item.bundled
      ? [readBundled(item.bundled.file)]
      : await download(item.files, (fraction) => report(fraction * DOWNLOAD), mirror);
    report(DOWNLOAD);
    const library = open(libraryFile);
    try {
      await withUser(libraryFile, (user) => installItem(library, item, files, verseCorrectorOf(user)));
    } finally {
      library.close();
    }
    return "installed";
  } catch (error) {
    if (error instanceof DownloadError) return { message: error.message };
    console.error(error);
    if (item.bundled) return { message: "Não foi possível preparar este texto. Tente de novo." };
    return { message: "O arquivo chegou diferente do esperado, então nada foi gravado. Tente de novo mais tarde." };
  }
}

const job = JSON.parse(process.argv[2]!) as Job;
const result =
  "file" in job ? await withUser(job.library, (user) => importFile(job.library, job.file, job.sure, correctorOf(user)))
  : "check" in job ? await check(job.library, job.check)
  : "bible" in job ? await saveBible(job.library, job.bible, job.choice)
  : "reread" in job ? await reread(job.library, job.reread)
  : "update" in job ? await update(job.library, job.update)
  : await install(job.library, job.work, job.mirror);
send({ result });
// O canal com o app manteria o processo vivo; a espera deixa a mensagem sair.
setTimeout(() => process.exit(0), 100);
