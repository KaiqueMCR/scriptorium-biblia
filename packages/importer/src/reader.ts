import { createHash } from "node:crypto";

/**
 * A versão do leitor de arquivos. Some 1 quando uma mudança na leitura valer também para o que já foi importado:
 * na próxima abertura, o app relê os originais guardados.
 */
export const READER = 14;

/** O nome com que o original fica guardado. */
export const hashFile = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
