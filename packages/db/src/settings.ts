import type { Db } from "./open.ts";

/** Valor salvo em JSON, ou undefined. Quem lê confere o formato. */
export function getSetting(user: Db, key: string): unknown {
  const value = user.prepare("SELECT value FROM settings WHERE key = ?").pluck().get(key) as string | undefined;
  return value === undefined ? undefined : JSON.parse(value);
}

export function setSetting(user: Db, key: string, value: unknown): void {
  user
    .prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value")
    .run(key, JSON.stringify(value));
}
