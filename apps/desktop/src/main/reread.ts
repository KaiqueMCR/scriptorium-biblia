import { type Db, listOutdated, markRead } from "@scriptorium/db";
import { CATALOG, isOutdated } from "@scriptorium/importer/catalog";
import { READER } from "@scriptorium/importer/reader";
import type { RereadResult, UpdateResult } from "./worker-process.ts";
import { Worker } from "./worker.ts";

const rereader = new Worker();
/** Gravar uma obra grande trava o banco por alguns segundos: o que a pessoa faz passa na frente, e o resto fica para a próxima abertura. */
export const stopReread = () => rereader.stop();

/** Troca as obras que vêm com o app, se esta versão traz um arquivo novo, e lê de novo as gravadas por uma versão anterior do leitor. */
export async function rereadOutdated(library: Db, onChange: () => void): Promise<void> {
  for (const { key } of CATALOG.filter((item) => isOutdated(library, item))) {
    const result = await rereader.run<UpdateResult>({ library: library.name, update: key }, () => {});
    if (!result || !library.open) return;
    if ("updated" in result && result.updated) onChange();
  }
  for (const key of listOutdated(library, READER)) {
    const result = await rereader.run<RereadResult>({ library: library.name, reread: key }, () => {});
    // Interrompido, continua na próxima abertura.
    if (!result || !library.open) return;
    // Uma falha não se repete a cada abertura; a leitura anterior continua valendo.
    if ("message" in result) markRead(library, key, READER);
    else if (result.reread === "updated") onChange();
  }
}
