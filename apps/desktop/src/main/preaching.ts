import { app, type BrowserWindow, powerSaveBlocker } from "electron";

/** Os testes não tomam o monitor de quem os roda. */
const windowed = () => !app.isPackaged && process.env["SCRIPTORIUM_WINDOWED"] !== undefined;

let blocker: number | undefined;
/** Só se desfaz a tela cheia que foi aberta aqui. */
let opened = false;

/** Tela cheia, sem o monitor apagar no meio da pregação. */
export function setPreaching(window: BrowserWindow, on: boolean): void {
  if (on === (blocker !== undefined)) return;
  if (!on) {
    powerSaveBlocker.stop(blocker!);
    blocker = undefined;
    if (opened) window.setFullScreen(false);
    opened = false;
    return;
  }
  blocker = powerSaveBlocker.start("prevent-display-sleep");
  if (window.isFullScreen() || windowed()) return;
  opened = true;
  // O macOS ignora um pedido de sair feito durante a entrada.
  window.once("enter-full-screen", () => blocker === undefined && window.setFullScreen(false));
  window.setFullScreen(true);
}
