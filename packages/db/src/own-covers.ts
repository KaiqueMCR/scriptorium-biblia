import type { Db } from "./open.ts";

/** A capa que a pessoa escolheu para um material, numa cópia de segurança. */
export interface OwnCover {
  work: string;
  /** JPEG, em base64. */
  image: string;
}

/** Vale mais que a do arquivo e fica quando ele é lido de novo. Sem imagem, a do arquivo volta. */
export function setOwnCover(user: Db, work: string, image: Uint8Array | null): void {
  if (image) user.prepare("INSERT OR REPLACE INTO own_covers (work, image) VALUES (?, ?)").run(work, image);
  else user.prepare("DELETE FROM own_covers WHERE work = ?").run(work);
}

export const getOwnCover = (user: Db, work: string) => user.prepare("SELECT image FROM own_covers WHERE work = ?").pluck().get(work) as Buffer | undefined;

export const listOwnCovers = (user: Db): OwnCover[] =>
  (user.prepare("SELECT work, image FROM own_covers ORDER BY work").all() as { work: string; image: Buffer }[]).map(({ work, image }) => ({ work, image: image.toString("base64") }));

/** As de uma cópia entram só onde não há outra escolhida aqui. */
export function restoreOwnCovers(user: Db, covers: readonly OwnCover[]): void {
  const insert = user.prepare("INSERT OR IGNORE INTO own_covers (work, image) VALUES (?, ?)");
  user.transaction(() => covers.forEach(({ work, image }) => insert.run(work, Buffer.from(image, "base64")))).immediate();
}

export function isOwnCover(value: unknown): value is OwnCover {
  const item = value as OwnCover | null;
  return typeof item === "object" && item !== null && typeof item.work === "string" && item.work !== "" && typeof item.image === "string" && /^[A-Za-z0-9+/]+={0,2}$/.test(item.image);
}
