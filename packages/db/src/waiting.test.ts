import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { expect, test } from "vitest";
import { listResources, openLibrary, replaceResource } from "./index.ts";

test("quem grava enquanto outro grava espera a vez, em vez de falhar", async () => {
  const folder = mkdtempSync(join(tmpdir(), "scriptorium-"));
  const file = join(folder, "library.db");
  const library = openLibrary(file);
  library.pragma("busy_timeout = 10000");
  const sqlite = createRequire(import.meta.url).resolve("better-sqlite3");
  // Como a Almeida, que o app instala na primeira abertura.
  const other = new Worker(
    `const { parentPort } = require("node:worker_threads"); const db = new (require(${JSON.stringify(sqlite)}))(${JSON.stringify(file)});
     db.exec("BEGIN IMMEDIATE; CREATE TABLE outra (id INTEGER)"); parentPort.postMessage("gravando");
     setTimeout(() => { db.exec("COMMIT"); db.close(); }, 200);`,
    { eval: true },
  );
  try {
    await new Promise((resolve, reject) => other.once("message", resolve).once("error", reject));
    replaceResource(library, { key: "um", kind: "commentary", title: "Um", language: "pt", license: "", attribution: "", sourceUrl: "", hash: "um" }, () => {});
    expect(listResources(library)).toHaveLength(1);
  } finally {
    await other.terminate();
    library.close();
    rmSync(folder, { recursive: true, force: true });
  }
});
