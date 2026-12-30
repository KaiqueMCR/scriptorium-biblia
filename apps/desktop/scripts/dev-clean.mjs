// Abre o app como na primeira vez, com os bancos vazios, e apaga tudo ao sair. Os dados da pessoa não são usados.
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PREFIX = "scriptorium-limpo-";
const remove = (folder) => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
const isRunning = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
};

// Sobras de uma vez em que este processo foi encerrado à força. O número no nome diz de quem é a pasta.
for (const name of readdirSync(tmpdir())) {
  const pid = name.startsWith(PREFIX) && Number.parseInt(name.slice(PREFIX.length), 10);
  if (pid && !isRunning(pid)) remove(join(tmpdir(), name));
}

const folder = mkdtempSync(join(tmpdir(), `${PREFIX}${process.pid}-`));
console.log(`Dados desta vez, apagados ao sair: ${folder}`);
const child = spawn("electron-vite", ["dev"], { stdio: "inherit", shell: process.platform === "win32", env: { ...process.env, SCRIPTORIUM_DATA_DIR: folder } });
// O Ctrl+C chega também ao app: aqui só se espera ele fechar.
process.on("SIGINT", () => {});
for (const signal of ["SIGTERM", "SIGHUP"]) process.on(signal, () => child.kill());
child.on("error", (error) => {
  console.error(error.message);
  remove(folder);
  process.exitCode = 1;
});
child.on("exit", (code) => {
  remove(folder);
  process.exitCode = code ?? 0;
});
