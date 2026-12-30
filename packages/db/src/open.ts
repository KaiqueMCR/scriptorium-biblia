import Database from "better-sqlite3";
import { LIBRARY_MIGRATIONS } from "./migrations-library.ts";
import { USER_MIGRATIONS } from "./migrations-user.ts";

export type Db = Database.Database;

export function migrate(db: Db, migrations: readonly string[]): void {
  const current = db.pragma("user_version", { simple: true }) as number;
  if (current > migrations.length) {
    throw new Error(
      `O banco está na versão ${current}, mais nova que a deste aplicativo (${migrations.length}).`,
    );
  }
  for (const [index, sql] of migrations.entries()) {
    if (index < current) continue;
    db.transaction(() => {
      db.exec(sql);
      db.pragma(`user_version = ${index + 1}`);
    }).immediate();
  }
}

function open(file: string, migrations: readonly string[]): Db {
  const db = new Database(file);
  try {
    db.pragma("journal_mode = WAL");
    db.pragma("foreign_keys = ON");
    migrate(db, migrations);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

/** Conteúdo importado. Pode ser apagado e regenerado. */
export function openLibrary(file: string): Db {
  return open(file, LIBRARY_MIGRATIONS);
}

/** O que a pessoa criou. Nenhuma importação escreve aqui. */
export function openUser(file: string): Db {
  return open(file, USER_MIGRATIONS);
}
