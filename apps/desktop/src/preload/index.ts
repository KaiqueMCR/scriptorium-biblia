import { contextBridge, ipcRenderer, webUtils } from "electron";
import { CHANNELS, type Commentary, type ImportKind, type ImportProgress, type InstallProgress, type ScriptoriumApi } from "../shared/api.ts";
import type { Appearance } from "../shared/session.ts";

/** O endereço do arquivo no disco só existe deste lado. */
const pathsOf = (source?: File[] | string) => (typeof source === "string" ? source : source?.map((file) => webUtils.getPathForFile(file)));

const api: ScriptoriumApi = {
  open: () => ipcRenderer.invoke(CHANNELS.open),
  getChapter: (bibleIds, book, chapter) => ipcRenderer.invoke(CHANNELS.getChapter, bibleIds, book, chapter),
  getStudy: (bcv, bibleId) => ipcRenderer.invoke(CHANNELS.getStudy, bcv, bibleId),
  getStrong: (strongId, numberedId) => ipcRenderer.invoke(CHANNELS.getStrong, strongId, numberedId),
  getOccurrences: (strongId, book, bibleId, numberedId) => ipcRenderer.invoke(CHANNELS.getOccurrences, strongId, book, bibleId, numberedId),
  listWordUses: (strongId, numberedId) => ipcRenderer.invoke(CHANNELS.listWordUses, strongId, numberedId),
  listPlaces: (address, also) => ipcRenderer.invoke(CHANNELS.listPlaces, address, also),
  listRelated: (bcv, bibleId) => ipcRenderer.invoke(CHANNELS.listRelated, bcv, bibleId),
  getWorkBlocks: (id, from, count) => ipcRenderer.invoke(CHANNELS.getWorkBlocks, id, from, count),
  getWorkContents: (id) => ipcRenderer.invoke(CHANNELS.getWorkContents, id),
  getWorkSample: (id) => ipcRenderer.invoke(CHANNELS.getWorkSample, id),
  listIntroductions: (book) => ipcRenderer.invoke(CHANNELS.listIntroductions, book),
  getWorkIndex: (id) => ipcRenderer.invoke(CHANNELS.getWorkIndex, id),
  getCover: (id, original) => ipcRenderer.invoke(CHANNELS.getCover, id, original),
  setCover: (id, image) => ipcRenderer.invoke(CHANNELS.setCover, id, image),
  getBibleChapter: (id, bcv, common) => ipcRenderer.invoke(CHANNELS.getBibleChapter, id, bcv, common),
  correctVerses: (id, from, to) => ipcRenderer.invoke(CHANNELS.correctVerses, id, from, to),
  undoVerses: (id, bcv) => ipcRenderer.invoke(CHANNELS.undoVerses, id, bcv),
  getCorrections: (id) => ipcRenderer.invoke(CHANNELS.getCorrections, id),
  correctWork: (id, change) => ipcRenderer.invoke(CHANNELS.correctWork, id, change),
  undoCorrection: (id) => ipcRenderer.invoke(CHANNELS.undoCorrection, id),
  getOriginalSize: (id) => ipcRenderer.invoke(CHANNELS.getOriginalSize, id),
  readOriginal: (id, from, to) => ipcRenderer.invoke(CHANNELS.readOriginal, id, from, to),
  readWork: (id) => ipcRenderer.invoke(CHANNELS.readWork, id),
  changeReading: (change) => ipcRenderer.invoke(CHANNELS.changeReading, change),
  search: (text, options) => ipcRenderer.invoke(CHANNELS.search, text, options),
  listAnnotated: (bibleId) => ipcRenderer.invoke(CHANNELS.listAnnotated, bibleId),
  saveNote: (bcv, note) => ipcRenderer.invoke(CHANNELS.saveNote, bcv, note),
  setMarked: (bcv, marked) => ipcRenderer.invoke(CHANNELS.setMarked, bcv, marked),
  saveHighlight: (highlight, covered) => ipcRenderer.invoke(CHANNELS.saveHighlight, highlight, covered),
  removeHighlight: (id) => ipcRenderer.invoke(CHANNELS.removeHighlight, id),
  listSermons: () => ipcRenderer.invoke(CHANNELS.listSermons),
  getSermon: (id) => ipcRenderer.invoke(CHANNELS.getSermon, id),
  saveSermon: (sermon) => ipcRenderer.invoke(CHANNELS.saveSermon, sermon),
  setPreaching: (on) => ipcRenderer.invoke(CHANNELS.setPreaching, on),
  removeSermon: (id) => ipcRenderer.invoke(CHANNELS.removeSermon, id),
  exportSermon: (id, format) => ipcRenderer.invoke(CHANNELS.exportSermon, id, format),
  showExported: () => ipcRenderer.invoke(CHANNELS.showExported),
  getLastBackup: () => ipcRenderer.invoke(CHANNELS.getLastBackup),
  saveBackup: () => ipcRenderer.invoke(CHANNELS.saveBackup),
  reviewBackup: () => ipcRenderer.invoke(CHANNELS.reviewBackup),
  restoreBackup: () => ipcRenderer.invoke(CHANNELS.restoreBackup),
  importCommentaries: (source) => ipcRenderer.invoke(CHANNELS.importCommentaries, pathsOf(source)),
  reviewBible: (source) => ipcRenderer.invoke(CHANNELS.reviewBible, pathsOf(source)),
  addBible: (ref, choice) => ipcRenderer.invoke(CHANNELS.addBible, ref, choice),
  cancelImport: () => ipcRenderer.invoke(CHANNELS.cancelImport),
  onImportProgress: (listener) => {
    const handler = (_event: unknown, progress: ImportProgress) => listener(progress);
    ipcRenderer.on(CHANNELS.importProgress, handler);
    return () => ipcRenderer.off(CHANNELS.importProgress, handler);
  },
  showCommentaries: (ids, visible) => ipcRenderer.invoke(CHANNELS.showCommentaries, ids, visible),
  renameCommentary: (id, title, author) => ipcRenderer.invoke(CHANNELS.renameCommentary, id, title, author),
  removeCommentary: (id) => ipcRenderer.invoke(CHANNELS.removeCommentary, id),
  onReread: (listener) => {
    const handler = (_event: unknown, commentaries: Commentary[]) => listener(commentaries);
    ipcRenderer.on(CHANNELS.reread, handler);
    return () => ipcRenderer.off(CHANNELS.reread, handler);
  },
  onImport: (listener) => {
    const handler = (_event: unknown, kind: ImportKind) => listener(kind);
    ipcRenderer.on(CHANNELS.importRequested, handler);
    return () => ipcRenderer.off(CHANNELS.importRequested, handler);
  },
  installWork: (key) => ipcRenderer.invoke(CHANNELS.installWork, key),
  cancelInstall: () => ipcRenderer.invoke(CHANNELS.cancelInstall),
  onInstallProgress: (listener) => {
    const handler = (_event: unknown, progress: InstallProgress) => listener(progress);
    ipcRenderer.on(CHANNELS.installProgress, handler);
    return () => ipcRenderer.off(CHANNELS.installProgress, handler);
  },
  removeWork: (key) => ipcRenderer.invoke(CHANNELS.removeWork, key),
  saveStudies: (studies) => ipcRenderer.invoke(CHANNELS.saveStudies, studies),
  saveSession: (session) => ipcRenderer.invoke(CHANNELS.saveSession, session),
  setTheme: (theme) => ipcRenderer.invoke(CHANNELS.setTheme, theme),
  setNoteSigns: (shown) => ipcRenderer.invoke(CHANNELS.setNoteSigns, shown),
  getVersion: () => ipcRenderer.invoke(CHANNELS.getVersion),
  openDownloads: () => ipcRenderer.invoke(CHANNELS.openDownloads),
  setColor: (color) => ipcRenderer.invoke(CHANNELS.setColor, color),
  stepText: (text, direction) => ipcRenderer.invoke(CHANNELS.stepText, text, direction),
  stepZoom: (direction) => ipcRenderer.invoke(CHANNELS.stepZoom, direction),
  onOpenSettings: (listener) => {
    const handler = () => listener();
    ipcRenderer.on(CHANNELS.openSettings, handler);
    return () => ipcRenderer.off(CHANNELS.openSettings, handler);
  },
  onAppearance: (listener) => {
    const handler = (_event: unknown, appearance: Appearance) => listener(appearance);
    ipcRenderer.on(CHANNELS.appearance, handler);
    return () => ipcRenderer.off(CHANNELS.appearance, handler);
  },
};

contextBridge.exposeInMainWorld("scriptorium", api);
