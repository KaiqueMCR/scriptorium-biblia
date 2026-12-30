import type { Db } from "./open.ts";

/** Um arquivo que a pessoa trouxe. O nome conta: às vezes é ele que diz o livro. */
export interface Source {
  name: string;
  /** SHA-256 do conteúdo; o original guardado usa este nome. */
  hash: string;
}

/** De que arquivos a obra foi lida, e por qual versão do leitor. */
export function setSources(library: Db, resourceId: number, reader: number, files: readonly Source[]): void {
  library.prepare("UPDATE resources SET reader = ? WHERE id = ?").run(reader, resourceId);
  const insert = library.prepare("INSERT INTO sources (resource_id, position, name, file_hash) VALUES (?, ?, ?, ?)");
  for (const [position, { name, hash }] of files.entries()) insert.run(resourceId, position, name, hash);
}

export function listSources(library: Db, key: string): Source[] {
  return library
    .prepare("SELECT s.name, s.file_hash AS hash FROM sources s JOIN resources r ON r.id = s.resource_id WHERE r.key = ? ORDER BY s.position")
    .all(key) as Source[];
}

/** Chaves das obras lidas por uma versão anterior do leitor. As que não têm arquivo guardado ficam como estão. */
export function listOutdated(library: Db, reader: number): string[] {
  return library
    .prepare("SELECT key FROM resources r WHERE reader < ? AND EXISTS (SELECT 1 FROM sources WHERE resource_id = r.id) ORDER BY id")
    .pluck()
    .all(reader) as string[];
}

/** A obra já foi conferida por esta versão, mesmo que nada tenha mudado: não se tenta de novo a cada abertura. */
export function markRead(library: Db, key: string, reader: number): void {
  library.prepare("UPDATE resources SET reader = ? WHERE key = ?").run(reader, key);
}

/** Os arquivos de que alguma obra ainda precisa. */
export function listOriginals(library: Db): Set<string> {
  return new Set(library.prepare("SELECT file_hash FROM sources").pluck().all() as string[]);
}

/** Guarda a capa de um material; sem imagem, a que havia sai. */
export function setCover(library: Db, key: string, image: Uint8Array | undefined): void {
  if (image) library.prepare("INSERT OR REPLACE INTO covers (resource_id, image) SELECT id, ? FROM resources WHERE key = ?").run(image, key);
  else library.prepare("DELETE FROM covers WHERE resource_id = (SELECT id FROM resources WHERE key = ?)").run(key);
}

export const getCover = (library: Db, resourceId: number) =>
  library.prepare("SELECT image FROM covers WHERE resource_id = ?").pluck().get(resourceId) as Buffer | undefined;
