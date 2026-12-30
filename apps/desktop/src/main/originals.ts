import { constants, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type Db, listOriginals, listSources } from "@scriptorium/db";
import { hashFile } from "@scriptorium/importer/reader";

/** Os arquivos que a pessoa trouxe, ao lado da biblioteca. O nome de cada um é o SHA-256 do conteúdo. */
const folderOf = (libraryFile: string) => join(dirname(libraryFile), "originais");

/** Guarda uma cópia do arquivo lido. Sem espaço no disco, a obra fica na biblioteca mesmo assim, só sem releitura. */
export function keepOriginal(libraryFile: string, path: string, bytes: Uint8Array): void {
  const folder = folderOf(libraryFile);
  const target = join(folder, hashFile(bytes));
  const partial = `${target}.parcial`;
  try {
    if (existsSync(target)) return;
    mkdirSync(folder, { recursive: true });
    // Onde o sistema permite, a cópia divide o espaço com o original em vez de ocupar o dobro.
    copyFileSync(path, partial, constants.COPYFILE_FICLONE);
    // O arquivo pode ter mudado depois de lido.
    if (hashFile(readFileSync(partial)) !== hashFile(bytes)) writeFileSync(partial, bytes);
    renameSync(partial, target);
  } catch (error) {
    console.error(error);
    rmSync(partial, { force: true });
  }
}

/** Null se o arquivo sumiu ou foi alterado. */
export function readOriginal(libraryFile: string, hash: string): Uint8Array | null {
  try {
    const bytes = readFileSync(join(folderOf(libraryFile), hash));
    return hashFile(bytes) === hash ? bytes : null;
  } catch {
    return null;
  }
}

/** O PDF de um material: onde ele está e se continua guardado. Undefined se o material veio de outro formato. */
export function pdfOf(library: Db, key: string): { file: string; kept: boolean } | undefined {
  const [source] = listSources(library, key);
  if (!source || !/\.pdf$/i.test(source.name)) return undefined;
  const file = join(folderOf(library.name), source.hash);
  return { file, kept: existsSync(file) };
}

/** Apaga os arquivos de que nenhuma obra precisa mais; sem uma lista, confere a pasta inteira. */
export function dropOriginals(library: Db, hashes?: Iterable<string>): void {
  const folder = folderOf(library.name);
  if (!existsSync(folder)) return;
  const needed = listOriginals(library);
  for (const name of hashes ?? readdirSync(folder)) {
    if (needed.has(name) || !/^[0-9a-f]{64}(?:\.parcial)?$/.test(name)) continue;
    try {
      rmSync(join(folder, name), { force: true });
    } catch (error) {
      // Em uso: a próxima abertura tenta de novo.
      console.error(error);
    }
  }
}
