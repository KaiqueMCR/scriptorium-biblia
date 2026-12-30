import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openLibrary } from "@scriptorium/db";
import { hashFile, importCommentary } from "@scriptorium/importer";
import { afterEach, beforeEach, expect, it } from "vitest";
import { dropOriginals, keepOriginal, readOriginal } from "./originals.ts";

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "scriptorium-"));
});
afterEach(() => rmSync(folder, { recursive: true }));

it("guarda o que foi lido, recusa o que mudou e apaga só o que ninguém usa", () => {
  const file = join(folder, "notas.md");
  const base = join(folder, "library.db");
  const library = openLibrary(base);
  const bytes = new TextEncoder().encode("# Romanos 8:28\n\nTexto.");
  const hash = hashFile(bytes);
  // O arquivo mudou entre a leitura e a cópia.
  writeFileSync(file, "outra coisa");
  importCommentary(library, bytes, "notas.md");
  keepOriginal(base, file, bytes);
  expect(readOriginal(base, hash)).toEqual(Buffer.from(bytes));

  const kept = join(folder, "originais");
  writeFileSync(join(kept, `${"0".repeat(64)}.parcial`), "");
  writeFileSync(join(kept, "da pessoa.txt"), "");
  dropOriginals(library);
  expect(readdirSync(kept).sort()).toEqual([hash, "da pessoa.txt"].sort());

  writeFileSync(join(kept, hash), "estragado");
  expect(readOriginal(base, hash)).toBeNull();
  library.exec("DELETE FROM resources");
  dropOriginals(library, [hash]);
  expect(existsSync(join(kept, hash))).toBe(false);
  library.close();
});
