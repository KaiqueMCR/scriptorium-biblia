import { closeSync, openSync, readdirSync, readSync } from "node:fs";
import { join } from "node:path";
import { Arch } from "electron-builder";

const EXPECTED = ["node_modules", "out", "package.json", "resources"];

/** O que está na raiz do app empacotado, lido do índice do asar. */
function packedNames(file) {
  const handle = openSync(file, "r");
  try {
    const head = Buffer.alloc(16);
    readSync(handle, head, 0, 16, 0);
    const index = Buffer.alloc(head.readUInt32LE(12));
    readSync(handle, index, 0, index.length, 16);
    return Object.keys(JSON.parse(index.toString()).files);
  } finally {
    closeSync(handle);
  }
}

/** Com o motor do banco de outro sistema, o app instalaria e não abriria. */
export default function checkPackage({ packager, arch, appOutDir, electronPlatformName }) {
  const folder = join(packager.getResourcesDir(appOutDir), "app.asar.unpacked/node_modules/better-sqlite3/prebuilds");
  const expected = `${electronPlatformName}-${Arch[arch]}.node`;
  const found = readdirSync(folder);
  if (found.length !== 1 || found[0] !== expected) throw new Error(`Motor do banco errado no pacote: esperado ${expected}, veio ${found.join(", ") || "nenhum"}.`);
  const extra = packedNames(join(packager.getResourcesDir(appOutDir), "app.asar")).filter((name) => !EXPECTED.includes(name));
  if (extra.length) throw new Error(`Entrou no pacote o que não é do app: ${extra.join(", ")}.`);
}
