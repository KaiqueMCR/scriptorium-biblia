import { mkdirSync, statSync } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import { decodeBcv } from "@scriptorium/core";
import { changeReading, type Db, getChapter, getCover, getOwnCover, getSermon, getWorkBlocks, getWorkIndex, getWorkSample, type Highlight, listCommentaryChapters, listIntroductions, listOccurrences, listSermons, listSources, listWordUses, listWorkPlaces, notesKey, openLibrary, openUser, type ReadingChange, readWork, removeCommentary, removeHighlight, removeSermon, renameCommentary, saveHighlight, saveNote, saveSermon, saveStudies, type Sermon, setMarked, setSetting, undoCorrection, setOwnCover, type VerseText } from "@scriptorium/db";
import type { BibleChoice } from "@scriptorium/importer";
import { app, BrowserWindow, dialog, ipcMain, nativeImage, nativeTheme, shell, type WebContents } from "electron";
import { type BibleAdded, type BibleReview, CHANNELS, type CorrectionChange, DOWNLOADS, type ImportProgress, type ImportReport, type SearchOptions } from "../shared/api.ts";
import { buttonsPosition } from "../shared/layout.ts";
import { type Appearance, nextTextSize, nextZoom, parseColor, parseSession, parseTheme } from "../shared/session.ts";
import { lastBackup, restorePending, reviewBackup, saveBackup } from "./backup.ts";
import { exportSermon, showExported } from "./sermon-export.ts";
import { BUNDLED_READY, installer, installWork, isBundled, removeWork } from "./catalog.ts";
import { chooseFiles, filesOf, isSure, importFiles, reviewBible, saveBible, stopImport } from "./import.ts";
import { changeVerses, readBibleChapter, undoBible } from "./bible-corrections.ts";
import { correctWork, readCorrections } from "./corrections.ts";
import { listRelated } from "./cross-references.ts";
import { installMenu } from "./menu.ts";
import { dropOriginals, pdfOf } from "./originals.ts";
import { setPreaching } from "./preaching.ts";
import { readAppearance, readCommentaries, readStartup, describeStrong, readStudy, showCommentaries } from "./reader.ts";
import { rereadOutdated, stopReread } from "./reread.ts";
import { listAnnotated, search } from "./search.ts";

// Pasta própria: nunca compartilhar dados com o Scriptorium original.
app.setPath("userData", process.env["SCRIPTORIUM_DATA_DIR"] ?? join(app.getPath("appData"), "scriptorium-v2"));

// O Windows agrupa a janela e o atalho da barra de tarefas por este nome; é o mesmo do instalador.
app.setAppUserModelId("com.scriptorium.v2");

const ICON = join(import.meta.dirname, "../../resources/icon.png");


/** Em ms. */
const REREAD_AFTER = 3000;

let library: Db | undefined;
let user: Db | undefined;

function openDatabases(): { library: Db; user: Db } {
  const folder = join(app.getPath("userData"), "data");
  mkdirSync(folder, { recursive: true });
  library = openLibrary(join(folder, "library.db"));
  user = openUser(join(folder, "user.db"));
  return { library, user };
}

/** O macOS desenha os botões da janela por cima do header, sem acompanhar o zoom. */
function placeButtons(window: BrowserWindow, zoom: number): void {
  if (process.platform === "darwin") window.setWindowButtonPosition(buttonsPosition(zoom));
}

function applyAppearance(appearance: Appearance): void {
  const { theme, zoom } = appearance;
  nativeTheme.themeSource = theme;
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.setZoomFactor(zoom);
    placeButtons(window, zoom);
    window.webContents.send(CHANNELS.appearance, appearance);
  }
}

function changeAppearance(user: Db, change: Partial<Appearance>): Appearance {
  for (const [key, value] of Object.entries(change)) setSetting(user, key, value);
  const appearance = readAppearance(user);
  applyAppearance(appearance);
  return appearance;
}

/** Altura em que se guarda uma capa escolhida, em px. */
const COVER = 600;

function registerIpc({ library, user }: { library: Db; user: Db }): void {
  const stepZoom = (direction: number) => changeAppearance(user, { zoom: nextZoom(readAppearance(user).zoom, direction) });

  ipcMain.handle(CHANNELS.open, () => readStartup(library, user));
  ipcMain.handle(CHANNELS.getChapter, (_event, ids: number[], book: number, chapter: number) =>
    getChapter(library, ids, book, chapter),
  );
  ipcMain.handle(CHANNELS.getStudy, (_event, bcv: number, bibleId: number) => readStudy(library, bcv, bibleId));
  ipcMain.handle(CHANNELS.getStrong, (_event, strongId: string, numberedId: number) => describeStrong(library, strongId, numberedId));
  ipcMain.handle(CHANNELS.getOccurrences, (_event, strongId: string, book: number, bibleId: number, numberedId?: number) =>
    listOccurrences(library, strongId, book, bibleId, numberedId),
  );
  ipcMain.handle(CHANNELS.listWordUses, (_event, strongId: string, numberedId?: number) => listWordUses(library, strongId, numberedId));
  const commentaries = () => readCommentaries(library, user);
  const keysOf = (ids: number[]) => commentaries().flatMap(({ id, key }) => (ids.includes(id) ? [key] : []));
  const hidden = () => commentaries().flatMap(({ id, visible }) => (visible ? [] : [id]));
  ipcMain.handle(CHANNELS.listPlaces, (_event, address: number, also?: number) => listWorkPlaces(library, address, hidden().filter((id) => id !== also)));
  ipcMain.handle(CHANNELS.getWorkBlocks, (_event, id: number, from: number, count: number) => getWorkBlocks(library, id, from, count));
  ipcMain.handle(CHANNELS.listRelated, (_event, bcv: number, bibleId: number) => listRelated(library, bcv, bibleId));
  ipcMain.handle(CHANNELS.getWorkContents, (_event, id: number) => listCommentaryChapters(library, id));
  ipcMain.handle(CHANNELS.getWorkSample, (_event, id: number) => getWorkSample(library, id));
  ipcMain.handle(CHANNELS.listIntroductions, (_event, book: number) => listIntroductions(library, book));
  ipcMain.handle(CHANNELS.getWorkIndex, (_event, id: number) => getWorkIndex(library, id));
  ipcMain.handle(CHANNELS.getCover, (_event, id: number, original = false) => {
    const [key] = keysOf([id]);
    const own = original || !key ? undefined : getOwnCover(user, key);
    const image = nativeImage.createFromBuffer(own ?? getCover(library, id) ?? Buffer.alloc(0));
    // O dobro do maior tamanho em que ela aparece, para telas de alta definição.
    return image.isEmpty() ? null : `data:image/jpeg;base64,${image.resize({ height: 252, quality: "best" }).toJPEG(88).toString("base64")}`;
  });
  ipcMain.handle(CHANNELS.setCover, (_event, id: number, bytes: Uint8Array | null) => {
    const [key] = keysOf([id]);
    if (!key) throw new Error("O material não está mais na biblioteca.");
    const image = bytes && nativeImage.createFromBuffer(Buffer.from(bytes));
    if (image?.isEmpty()) throw new Error("O arquivo não é uma imagem.");
    // Guardada pequena: ela também vai na cópia de segurança.
    setOwnCover(user, key, image && (image.getSize().height > COVER ? image.resize({ height: COVER, quality: "best" }) : image).toJPEG(88));
    return commentaries();
  });
  ipcMain.handle(CHANNELS.getBibleChapter, (_event, id: number, bcv: number, common: boolean) => readBibleChapter(library, user, id, bcv, common));
  ipcMain.handle(CHANNELS.correctVerses, (_event, id: number, from: number[], to: VerseText[]) => {
    stopReread();
    return changeVerses(library, user, id, from, to);
  });
  ipcMain.handle(CHANNELS.undoVerses, (_event, id: number, bcv?: number) => {
    stopReread();
    return undoBible(library, user, id, bcv);
  });
  const pdfAt = (id: number) => {
    const pdf = keysOf([id]).map((key) => pdfOf(library, key))[0];
    if (!pdf?.kept) throw new Error("O original não está guardado.");
    return pdf.file;
  };
  ipcMain.handle(CHANNELS.getCorrections, (_event, id: number) => readCorrections(library, user, id));
  ipcMain.handle(CHANNELS.correctWork, (_event, id: number, change: CorrectionChange) => {
    stopReread();
    return correctWork(library, user, id, change);
  });
  ipcMain.handle(CHANNELS.undoCorrection, (_event, id: number) => {
    stopReread();
    const undone = undoCorrection(library, user, id);
    return { ...readCorrections(library, user, id), ...(undone !== undefined && { undone }) };
  });
  ipcMain.handle(CHANNELS.getOriginalSize, (_event, id: number) => {
    try {
      return statSync(pdfAt(id)).size;
    } catch {
      return null;
    }
  });
  ipcMain.handle(CHANNELS.readOriginal, async (_event, id: number, from: number, to: number) => {
    const file = await open(pdfAt(id));
    try {
      const { buffer, bytesRead } = await file.read(new Uint8Array(Math.max(0, to - from)), 0, to - from, from);
      return buffer.subarray(0, bytesRead);
    } finally {
      await file.close();
    }
  });
  ipcMain.handle(CHANNELS.readWork, (_event, id: number) => readWork(library, user, id));
  ipcMain.handle(CHANNELS.changeReading, (_event, change: ReadingChange) => changeReading(library, user, change));
  ipcMain.handle(CHANNELS.search, (_event, text: string, options: SearchOptions) => search(library, user, text, hidden(), options));
  ipcMain.handle(CHANNELS.listAnnotated, (_event, bibleId: number) => listAnnotated(library, user, bibleId));
  ipcMain.handle(CHANNELS.saveNote, (_event, bcv: number, note: string) => saveNote(user, bcv, note));
  ipcMain.handle(CHANNELS.setMarked, (_event, bcv: number, marked: boolean) => setMarked(user, bcv, marked));
  ipcMain.handle(CHANNELS.saveHighlight, (_event, highlight: Highlight, covered: string[]) => saveHighlight(user, highlight, covered));
  ipcMain.handle(CHANNELS.removeHighlight, (_event, id: string) => removeHighlight(user, id));
  ipcMain.handle(CHANNELS.listSermons, () => listSermons(user));
  ipcMain.handle(CHANNELS.getSermon, (_event, id: string) => getSermon(user, id));
  ipcMain.handle(CHANNELS.saveSermon, (_event, sermon: Sermon) => saveSermon(user, sermon));
  ipcMain.handle(CHANNELS.setPreaching, (event, on: boolean) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (window) setPreaching(window, on === true);
  });
  ipcMain.handle(CHANNELS.removeSermon, (_event, id: string) => removeSermon(user, id));
  ipcMain.handle(CHANNELS.exportSermon, (event, id: string, format: unknown) => {
    const sermon = getSermon(user, id);
    return sermon && exportSermon(sermon, format === "pdf" ? "pdf" : "docx", BrowserWindow.fromWebContents(event.sender));
  });
  ipcMain.handle(CHANNELS.showExported, showExported);
  ipcMain.handle(CHANNELS.getLastBackup, () => lastBackup(user));
  ipcMain.handle(CHANNELS.saveBackup, (event) => saveBackup(user, BrowserWindow.fromWebContents(event.sender)));
  ipcMain.handle(CHANNELS.reviewBackup, (event) => reviewBackup(user, BrowserWindow.fromWebContents(event.sender)));
  ipcMain.handle(CHANNELS.restoreBackup, () => {
    stopReread();
    return restorePending(library, user);
  });
  ipcMain.handle(CHANNELS.showCommentaries, (_event, ids: number[], visible: boolean) => {
    showCommentaries(user, keysOf(ids), visible);
    return commentaries();
  });
  ipcMain.handle(CHANNELS.renameCommentary, (_event, id: number, title: string, author: string) => {
    const [name, writer] = [title, author].map((text) => text.replace(/\s+/g, " ").trim().slice(0, 200)) as [string, string];
    if (name) {
      stopReread();
      renameCommentary(library, id, name, writer);
    }
    return commentaries();
  });
  ipcMain.handle(CHANNELS.removeCommentary, (_event, id: number) => {
    const keys = keysOf([id]);
    const files = keys.flatMap((key) => listSources(library, key));
    showCommentaries(user, keys, true);
    stopReread();
    removeCommentary(library, id);
    dropOriginals(library, files.map(({ hash }) => hash));
    return commentaries();
  });
  const progressTo = (sender: WebContents) => (progress: ImportProgress) => {
    if (!sender.isDestroyed()) sender.send(CHANNELS.importProgress, progress);
  };
  ipcMain.handle(CHANNELS.importCommentaries, async (event, source?: string[] | string): Promise<ImportReport> => {
    const answered = typeof source === "string";
    const files = answered ? filesOf(source) : (source ?? (await chooseFiles(BrowserWindow.fromWebContents(event.sender), "material")));
    const { outcomes, cancelled, retry } = await importFiles(library.name, files, answered && isSure(source), progressTo(event.sender));
    // Quem importa quer ver: uma obra desligada volta a aparecer.
    showCommentaries(user, outcomes.flatMap((outcome) => ("summary" in outcome ? [outcome.summary.key] : [])), true);
    return { outcomes, cancelled, ...(retry && { retry }), commentaries: commentaries() };
  });
  ipcMain.handle(CHANNELS.reviewBible, async (event, source?: string[] | string): Promise<BibleReview | null> => {
    const files = typeof source === "string" ? filesOf(source) : (source ?? (await chooseFiles(BrowserWindow.fromWebContents(event.sender), "bible")));
    return reviewBible(library.name, files, progressTo(event.sender));
  });
  ipcMain.handle(CHANNELS.addBible, (event, ref: string, choice: BibleChoice): Promise<BibleAdded | null> => saveBible(library.name, ref, choice, progressTo(event.sender)));
  ipcMain.handle(CHANNELS.cancelImport, stopImport);
  ipcMain.handle(CHANNELS.installWork, async (event, key: string) => {
    const outcome = await installWork(library, key, (progress) => {
      if (!event.sender.isDestroyed()) event.sender.send(CHANNELS.installProgress, progress);
    });
    if (outcome === "installed" && isBundled(key)) setSetting(user, BUNDLED_READY, true);
    return outcome;
  });
  ipcMain.handle(CHANNELS.cancelInstall, () => installer.stop());
  ipcMain.handle(CHANNELS.removeWork, (_event, key: string) => {
    stopReread();
    showCommentaries(user, [notesKey(key)], true);
    removeWork(library, key);
  });
  ipcMain.handle(CHANNELS.saveStudies, (_event, studies: unknown) => {
    if (Array.isArray(studies)) saveStudies(user, studies);
  });
  ipcMain.handle(CHANNELS.saveSession, (_event, value: unknown) => {
    const session = parseSession(value);
    if (session) setSetting(user, "session", session);
  });
  ipcMain.handle(CHANNELS.setTheme, (_event, theme: unknown) => changeAppearance(user, { theme: parseTheme(theme) }));
  ipcMain.handle(CHANNELS.setColor, (_event, color: unknown) => changeAppearance(user, { color: parseColor(color) }));
  ipcMain.handle(CHANNELS.getVersion, () => app.getVersion());
  // Só este endereço, escrito aqui: a tela não escolhe o que o navegador abre.
  ipcMain.handle(CHANNELS.openDownloads, () => shell.openExternal(DOWNLOADS));
  ipcMain.handle(CHANNELS.setNoteSigns, (_event, shown: unknown) => changeAppearance(user, { noteSigns: shown !== false }));
  ipcMain.handle(CHANNELS.stepText, (_event, text: unknown, direction: number) => {
    if (text !== "bibleSize" && text !== "commentSize" && text !== "preachSize") return readAppearance(user);
    return changeAppearance(user, { [text]: nextTextSize(readAppearance(user)[text], direction) });
  });
  ipcMain.handle(CHANNELS.stepZoom, (_event, direction: number) => stepZoom(direction));
  const send = (channel: string) => () => BrowserWindow.getAllWindows()[0]?.webContents.send(channel);
  installMenu(stepZoom, send(CHANNELS.openSettings), (kind) => BrowserWindow.getAllWindows()[0]?.webContents.send(CHANNELS.importRequested, kind));
}

function createWindow(user: Db): void {
  const appearance = readAppearance(user);
  nativeTheme.themeSource = appearance.theme;
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 480,
    minHeight: 480,
    show: false,
    // Mesmo fundo da tela (DESIGN.md), para a janela não piscar ao abrir ou redimensionar.
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#1a1b19" : "#faf9f5",
    ...(process.platform === "darwin" ? { titleBarStyle: "hidden" as const } : { icon: ICON }),
    webPreferences: {
      preload: join(import.meta.dirname, "../preload/index.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Fora do macOS, o corretor baixaria dicionários da internet.
      spellcheck: process.platform === "darwin",
      zoomFactor: appearance.zoom,
    },
  });

  placeButtons(window, appearance.zoom);

  // Fechar ou recarregar a página no meio de uma pregação também devolve a janela e o monitor.
  window.webContents.on("did-start-loading", () => setPreaching(window, false));
  window.on("close", () => setPreaching(window, false));

  // O app é offline: nenhuma página externa abre dentro dele.
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());

  // O Chromium guarda um zoom próprio por página; o nosso prevalece.
  window.webContents.on("did-finish-load", () => window.webContents.setZoomFactor(readAppearance(user).zoom));
  window.once("ready-to-show", () => window.show());

  const devServer = process.env["ELECTRON_RENDERER_URL"];
  if (!app.isPackaged && devServer) void window.loadURL(devServer);
  else void window.loadFile(join(import.meta.dirname, "../renderer/index.html"));
}

// Duas instâncias não podem escrever nos mesmos bancos.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    const [window] = BrowserWindow.getAllWindows();
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });

  app.on("will-quit", () => {
    library?.close();
    user?.close();
  });

  app.on("before-quit", () => {
    stopImport();
    stopReread();
    installer.stop();
  });

  void app.whenReady().then(() => {
    // Empacotado, o ícone vem do próprio app.
    if (!app.isPackaged) app.dock?.setIcon(ICON);
    let databases: { library: Db; user: Db };
    try {
      databases = openDatabases();
      registerIpc(databases);
    } catch (error) {
      dialog.showErrorBox("Não foi possível abrir a biblioteca", String(error));
      app.exit(1);
      return;
    }
    createWindow(databases.user);
    const { library, user } = databases;
    dropOriginals(library);
    // Depois que a tela abriu, para não disputar a máquina com ela.
    setTimeout(() => {
      void rereadOutdated(library, () => {
        for (const window of BrowserWindow.getAllWindows()) window.webContents.send(CHANNELS.reread, readCommentaries(library, user));
      }).catch(console.error);
    }, REREAD_AFTER);
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow(databases.user);
    });
  });
}
