// Abre o app compilado e o controla pelo protocolo de depuração do Chromium.
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import electron from "electron";

const KEYS = { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Escape: 27, Tab: 9, Enter: 13, Home: 36, End: 35, g: 71, f: 70, d: 68, e: 69, m: 77 };

/** Vários apps abrem ao mesmo tempo, um sobre o outro. O coberto deixaria de desenhar, e com isso o foco e a disposição da tela não mudariam. */
const VISIBLE = ["--disable-backgrounding-occluded-windows", "--disable-features=CalculateNativeWinOcclusion"];

export async function openApp(folder, env = {}) {
  // SCRIPTORIUM_APP: o executável de um app já empacotado, para conferir o que vai no instalador.
  const packaged = process.env.SCRIPTORIUM_APP;
  const child = spawn(packaged ?? electron, ["--remote-debugging-port=0", ...VISIBLE, ...(packaged ? [] : ["."])], {
    cwd: new URL("..", import.meta.url),
    // Nenhum teste depende da internet nem incomoda quem publica os textos.
    env: { ...process.env, SCRIPTORIUM_DATA_DIR: folder, SCRIPTORIUM_WINDOWED: "1", SCRIPTORIUM_MIRROR: "http://127.0.0.1:9", ...env },
    stdio: ["ignore", "inherit", "pipe"],
  });
  const exited = new Promise((resolve) => child.once("exit", resolve));
  let log = "";
  const port = await new Promise((resolve, reject) => {
    child.stderr.on("data", (chunk) => {
      log += chunk;
      const match = /DevTools listening on ws:\/\/[^:]+:(\d+)/.exec(log);
      if (match) resolve(match[1]);
    });
    child.once("error", reject);
    child.once("exit", (code) => reject(new Error(`O app fechou cedo (código ${code}).\n${log}`)));
  });

  let page;
  while (!page) {
    page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(({ type }) => type === "page");
    if (!page) await wait(50);
  }
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  const pending = new Map();
  const problems = [];
  socket.onmessage = ({ data }) => {
    const { id, result, error, method, params } = JSON.parse(data);
    if (method === "Runtime.exceptionThrown") problems.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
    if (method === "Log.entryAdded" && params.entry.level === "error") problems.push(params.entry.text);
    pending.get(id)?.(error ? Promise.reject(new Error(error.message)) : result);
    pending.delete(id);
  };
  // Sem isto, um app que caiu deixaria o teste esperando para sempre.
  socket.onclose = () => {
    for (const settle of pending.values()) settle(Promise.reject(new Error(`O app fechou no meio do teste.\n${problems.join("\n")}\n${log}`)));
    pending.clear();
  };
  let last = 0;
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      pending.set(++last, resolve);
      socket.send(JSON.stringify({ id: last, method, params }));
    });
  await send("Runtime.enable");
  await send("Log.enable");
  // O mesmo tamanho em qualquer monitor: a disposição da tela depende dele.
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 0, mobile: false });
  // Vários apps abrem juntos: sem isto, um tira o foco do outro e fecha o que depende dele, como o menu do "/".
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });

  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  /** Espera a expressão ficar verdadeira. */
  const until = async (expression) => {
    for (const limit = Date.now() + 10_000; Date.now() < limit; await wait(30)) {
      const value = await evaluate(`Boolean(${expression})`).catch(() => false);
      if (value) return;
    }
    const place = await evaluate(`[innerWidth + "x" + innerHeight, document.visibilityState, matchMedia("(min-width: 1040px)").matches ? "larga" : "estreita", document.querySelector(".app")?.dataset.layout].join(", ")`);
    throw new Error(`Não aconteceu em 10 s: ${expression}\nJanela: ${place}\nTela: ${await evaluate("document.body?.innerText.slice(0, 600)")}\n${problems.join("\n")}`);
  };
  /** modifiers: 1 = Alt, 2 = Ctrl, 4 = Cmd, 8 = Shift. */
  const press = async (key, modifiers = 0) => {
    const event = { key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, windowsVirtualKeyCode: KEYS[key], modifiers };
    await send("Input.dispatchKeyEvent", { type: key === "Enter" ? "keyDown" : "rawKeyDown", ...event, ...(key === "Enter" && { text: "\r" }) });
    await send("Input.dispatchKeyEvent", { type: "keyUp", ...event });
  };
  const screenshot = async (file) => {
    const { data } = await send("Page.captureScreenshot");
    writeFileSync(file, Buffer.from(data, "base64"));
  };
  const close = async () => {
    child.kill();
    await exited;
  };
  return { send, evaluate, until, press, screenshot, close, problems };
}
