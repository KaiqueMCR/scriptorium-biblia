import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { foldText } from "@scriptorium/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Db, migrate, openLibrary, openUser } from "./index.ts";
import { LIBRARY_MIGRATIONS } from "./migrations-library.ts";
import { USER_MIGRATIONS } from "./migrations-user.ts";

let folder: string;
let library: Db;
let user: Db;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "scriptorium-db-"));
  library = openLibrary(join(folder, "library.db"));
  user = openUser(join(folder, "user.db"));
});

afterEach(() => {
  library.close();
  user.close();
  rmSync(folder, { recursive: true, force: true });
});

function importCommentary(text = "Todas as coisas cooperam para o bem."): void {
  const { lastInsertRowid: resource } = library
    .prepare("INSERT INTO resources (kind, title, language, hash, created_at) VALUES ('commentary', 'Teste', 'pt', 'h1', 0)")
    .run();
  const { lastInsertRowid: block } = library
    .prepare("INSERT INTO blocks (resource_id, sort_order, kind, text, text_fold) VALUES (?, 0, 'paragraph', ?, ?)")
    .run(resource, text, foldText(text));
  library
    .prepare("INSERT INTO links (block_id, kind, ref_start, ref_end) VALUES (?, 'anchor', 45008028, 45008030)")
    .run(block);
}

function searchBlocks(term: string): number {
  return library
    .prepare("SELECT count(*) FROM blocks_fts WHERE blocks_fts MATCH ?")
    .pluck()
    .get(foldText(term)) as number;
}

describe("conexão", () => {
  it("liga WAL e chaves estrangeiras", () => {
    for (const db of [library, user]) {
      expect(db.pragma("journal_mode", { simple: true })).toBe("wal");
      expect(db.pragma("foreign_keys", { simple: true })).toBe(1);
    }
    expect(library.pragma("user_version", { simple: true })).toBe(LIBRARY_MIGRATIONS.length);
    expect(user.pragma("user_version", { simple: true })).toBe(USER_MIGRATIONS.length);
  });

  it("reabre sem repetir migrations nem perder dados", () => {
    importCommentary();
    library.close();
    library = openLibrary(join(folder, "library.db"));
    expect(searchBlocks("cooperam")).toBe(1);
  });
});

describe("migrations", () => {
  it("desfaz por inteiro uma migration que falha", () => {
    const broken = [...LIBRARY_MIGRATIONS, "CREATE TABLE parcial (id INTEGER); CREATE TABLE erro (;"];
    expect(() => migrate(library, broken)).toThrow();
    expect(library.pragma("user_version", { simple: true })).toBe(LIBRARY_MIGRATIONS.length);
    expect(library.prepare("SELECT 1 FROM sqlite_master WHERE name = 'parcial'").get()).toBeUndefined();
  });

  it("recusa um banco criado por uma versão mais nova", () => {
    library.pragma("user_version = 99");
    expect(() => migrate(library, ["SELECT 1;"])).toThrow(/mais nova/);
  });
});

describe("importação e dados do usuário", () => {
  it("mantém a busca igual ao conteúdo", () => {
    importCommentary("Graça e paz");
    expect(searchBlocks("graca")).toBe(1);
    library.prepare("UPDATE blocks SET text = 'Fé', text_fold = 'fe'").run();
    expect(searchBlocks("graça")).toBe(0);
    expect(searchBlocks("fé")).toBe(1);
    library.prepare("DELETE FROM resources").run();
    expect(searchBlocks("fé")).toBe(0);
    expect(library.prepare("SELECT count(*) FROM links").pluck().get()).toBe(0);
  });

  it("encontra hebraico e grego sem sinais", () => {
    importCommentary("בְּרֵאשִׁ֖ית e ἀγάπη");
    expect(searchBlocks("בראשית")).toBe(1);
    expect(searchBlocks("αγαπη")).toBe(1);
  });

  it("preserva notas e correções ao reimportar", () => {
    importCommentary();
    user.prepare("INSERT INTO annotations (id, kind, ref_start, ref_end, body, created_at, updated_at) VALUES ('n', 'note', 45008028, 45008028, 'Minha nota', 0, 0)").run();
    user.prepare("INSERT INTO link_overrides (id, resource_hash, quote, action, ref_start, ref_end, updated_at) VALUES ('o', 'h1', 'Todas as coisas', 'set', 45008028, 45008028, 0)").run();
    library.prepare("DELETE FROM resources").run();
    importCommentary();
    expect(user.prepare("SELECT body FROM annotations").pluck().get()).toBe("Minha nota");
    expect(user.prepare("SELECT count(*) FROM link_overrides").pluck().get()).toBe(1);
  });

  it("recusa anotação sem alvo", () => {
    expect(() =>
      user.prepare("INSERT INTO annotations (id, kind, created_at, updated_at) VALUES ('x', 'note', 0, 0)").run(),
    ).toThrow(/CHECK/);
  });
});
