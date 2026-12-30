import { useCallback, useEffect, useRef, useState } from "react";

export interface Installer {
  /** Chaves na fila; a primeira está sendo baixada. */
  queue: readonly string[];
  /** De 0 a 1, na obra que está sendo baixada. */
  fraction: number;
  /** O que não deu certo, por obra. */
  failures: Readonly<Record<string, string>>;
  install(keys: readonly string[]): void;
  /** Tira a obra da fila; se já começou, para e não grava nada. */
  cancel(key: string): void;
}

/** Baixa uma obra por vez. Vive acima das telas: o download continua quando a pessoa passa para a leitura. */
export function useInstaller(onInstalled: () => Promise<void>): Installer {
  const [queue, setQueue] = useState<readonly string[]>([]);
  const [fraction, setFraction] = useState(0);
  const [failures, setFailures] = useState<Readonly<Record<string, string>>>({});
  const current = queue[0];
  const installed = useRef(onInstalled);
  installed.current = onInstalled;

  useEffect(() => window.scriptorium.onInstallProgress((progress) => setFraction(progress.fraction)), []);

  useEffect(() => {
    if (!current) return;
    setFraction(0);
    const finish = (message?: string) => {
      if (message) setFailures((items) => ({ ...items, [current]: message }));
      setQueue((items) => items.filter((key) => key !== current));
    };
    window.scriptorium.installWork(current).then(
      async (outcome) => {
        if (outcome === "installed") await installed.current();
        finish(typeof outcome === "object" ? outcome.message : undefined);
      },
      () => finish("Não foi possível baixar. Tente de novo."),
    );
  }, [current]);

  return {
    queue,
    fraction,
    failures,
    install: useCallback((keys) => {
      setFailures((items) => Object.fromEntries(Object.entries(items).filter(([key]) => !keys.includes(key))));
      setQueue((items) => [...new Set([...items, ...keys])]);
    }, []),
    cancel: (key) => {
      if (key === current) void window.scriptorium.cancelInstall();
      else setQueue((items) => items.filter((item) => item !== key));
    },
  };
}

export function formatSize(bytes: number): string {
  return `${(bytes / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: bytes < 10_000_000 ? 1 : 0 })} MB`;
}
