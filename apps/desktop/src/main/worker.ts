import { join } from "node:path";
import { utilityProcess } from "electron";
import type { Job, JobMessage } from "./worker-process.ts";

/** Uma tarefa por vez, em outro processo: a janela continua respondendo e parar é só encerrá-lo. */
export class Worker {
  #stop: (() => void) | undefined;

  /** Null se a tarefa foi cancelada. */
  async run<T>(job: Job, onProgress: (fraction: number) => void): Promise<T | { message: string } | null> {
    try {
      return await new Promise((resolve) => {
        const child = utilityProcess.fork(join(import.meta.dirname, "worker-process.js"), [JSON.stringify(job)]);
        this.#stop = () => {
          resolve(null);
          child.kill();
        };
        child.on("message", (message: JobMessage<T>) => {
          if ("fraction" in message) onProgress(message.fraction);
          else resolve(message.result);
        });
        // Depois do resultado, não tem efeito.
        child.once("exit", () => resolve({ message: "A tarefa parou antes do fim. Sua biblioteca continua como estava." }));
      });
    } finally {
      this.#stop = undefined;
    }
  }

  /** O que é gravado entra inteiro ou não entra: parar no meio não deixa restos. */
  stop(): void {
    this.#stop?.();
  }
}
