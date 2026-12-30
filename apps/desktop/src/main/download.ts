import { net } from "electron";
import type { CatalogFile } from "@scriptorium/importer";

/** A mensagem explica o que fazer e vai direto para a tela. */
export class DownloadError extends Error {}

/** Sem nenhum dado por este tempo, a conexão caiu. */
const SILENCE = 30_000;

/** Esperas antes de insistir quando o site está ocupado, em milissegundos. */
const RETRIES = [2_000, 8_000, 20_000];
/** Pedidos demais ou site fora do ar por um momento: vale insistir. Os outros erros não mudam sozinhos. */
const isTemporary = (status: number) => status === 429 || status >= 500;

/** mirror: outro endereço para os mesmos arquivos, usado pelos testes. */
export async function download(files: readonly CatalogFile[], onProgress: (fraction: number) => void, mirror?: string): Promise<Uint8Array[]> {
  const total = files.reduce((sum, { bytes }) => sum + bytes, 0);
  const results: Uint8Array[] = [];
  let before = 0;
  for (const { url, bytes } of files) {
    // O tamanho do catálogo é aproximado: um arquivo que cresceu não passa da sua parte da barra.
    results.push(await get(mirror ? `${mirror}/${url.split("/").at(-1)}` : url, (received) => onProgress((before + Math.min(received, bytes)) / total)));
    before += bytes;
  }
  return results;
}

async function get(url: string, onReceived: (bytes: number) => void): Promise<Uint8Array> {
  const abort = new AbortController();
  let timer = setTimeout(() => abort.abort(), SILENCE);
  try {
    // A rede do Chromium respeita o proxy do sistema; a do Node, não.
    let response = await net.fetch(url, { signal: abort.signal, credentials: "omit" });
    for (const delay of RETRIES) {
      if (!isTemporary(response.status)) break;
      clearTimeout(timer);
      await new Promise((resolve) => setTimeout(resolve, delay));
      timer = setTimeout(() => abort.abort(), SILENCE);
      response = await net.fetch(url, { signal: abort.signal, credentials: "omit" });
    }
    if (!response.ok || !response.body) {
      throw new DownloadError(`O site que publica este texto não respondeu como deveria (erro ${response.status}). Tente de novo daqui a pouco.`);
    }
    const chunks: Uint8Array[] = [];
    let received = 0;
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      clearTimeout(timer);
      timer = setTimeout(() => abort.abort(), SILENCE);
      chunks.push(chunk);
      onReceived((received += chunk.length));
    }
    return Buffer.concat(chunks);
  } catch (error) {
    if (error instanceof DownloadError) throw error;
    console.error(error);
    throw new DownloadError("Não foi possível baixar. Confira sua conexão com a internet e tente de novo.");
  } finally {
    clearTimeout(timer);
  }
}
