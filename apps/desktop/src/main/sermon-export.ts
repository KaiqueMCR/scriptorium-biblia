import { mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import greek from "@fontsource-variable/piazzolla/files/piazzolla-greek-wght-normal.woff2?inline";
import greekItalic from "@fontsource-variable/piazzolla/files/piazzolla-greek-wght-italic.woff2?inline";
import greekExt from "@fontsource-variable/piazzolla/files/piazzolla-greek-ext-wght-normal.woff2?inline";
import greekExtItalic from "@fontsource-variable/piazzolla/files/piazzolla-greek-ext-wght-italic.woff2?inline";
import latin from "@fontsource-variable/piazzolla/files/piazzolla-latin-wght-normal.woff2?inline";
import latinItalic from "@fontsource-variable/piazzolla/files/piazzolla-latin-wght-italic.woff2?inline";
import latinExt from "@fontsource-variable/piazzolla/files/piazzolla-latin-ext-wght-normal.woff2?inline";
import latinExtItalic from "@fontsource-variable/piazzolla/files/piazzolla-latin-ext-wght-italic.woff2?inline";
import type { Sermon } from "@scriptorium/db";
import { app, BrowserWindow, dialog, type SaveDialogOptions, shell } from "electron";
import type { SermonExported, SermonFormat } from "../shared/api.ts";
import { fileNameFor, toDocx, toPrintHtml } from "./sermon-files.ts";

/** Cada parte do alfabeto é uma família: o que falta em uma vem da seguinte. */
const FONTS = [["a", latin, latinItalic], ["b", latinExt, latinExtItalic], ["c", greek, greekItalic], ["d", greekExt, greekExtItalic]] as const;
const FACES = FONTS.flatMap(([name, normal, italic]) =>
  ([[normal, "normal"], [italic, "italic"]] as const).map(([url, style]) => `@font-face { font-family: ${name}; font-style: ${style}; font-weight: 100 900; src: url(${url}) format("woff2"); }`),
).join("\n");
const FAMILY = [...FONTS.map(([name]) => name), "Georgia", "serif"].join(", ");

/** Imprime numa janela que ninguém vê, sem scripts nem acesso à rede. */
async function toPdf(sermon: Sermon): Promise<Buffer> {
  const folder = mkdtempSync(join(app.getPath("temp"), "scriptorium-"));
  const window = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
  try {
    const page = join(folder, "sermao.html");
    writeFileSync(page, toPrintHtml(sermon, FACES, FAMILY));
    await window.loadFile(page);
    return await window.webContents.printToPDF({
      pageSize: "A4",
      printBackground: true,
      margins: { top: 0.87, bottom: 0.87, left: 0.87, right: 0.87 },
      displayHeaderFooter: true,
      headerTemplate: "<span></span>",
      footerTemplate: '<div style="width:100%;text-align:center;font:12px Georgia,serif;color:#444"><span class="pageNumber"></span></div>',
    });
  } finally {
    window.destroy();
    rmSync(folder, { recursive: true, force: true });
  }
}

const NAMES: Record<SermonFormat, string> = { docx: "Documento do Word", pdf: "PDF" };
let last: string | undefined;

/** Null se a pessoa desistiu. */
export async function exportSermon(sermon: Sermon, format: SermonFormat, window: BrowserWindow | null): Promise<SermonExported | null> {
  const options: SaveDialogOptions = {
    title: "Exportar sermão",
    buttonLabel: "Exportar",
    defaultPath: join(app.getPath("documents"), `${fileNameFor(sermon.title)}.${format}`),
    filters: [{ name: NAMES[format], extensions: [format] }],
  };
  // A janela do sistema não aceita comandos dos testes, que indicam a pasta por aqui.
  const folder = app.isPackaged ? undefined : process.env["SCRIPTORIUM_EXPORT_DIR"];
  const file = folder ? join(folder, basename(options.defaultPath!)) : (await (window ? dialog.showSaveDialog(window, options) : dialog.showSaveDialog(options))).filePath;
  if (!file) return null;
  const draft = `${file}.parte`;
  try {
    writeFileSync(draft, format === "pdf" ? await toPdf(sermon) : await toDocx(sermon));
    renameSync(draft, file);
  } catch (error) {
    console.error(error);
    rmSync(draft, { force: true });
    return { message: `Não foi possível exportar. Se “${basename(file)}” estiver aberto em outro programa, feche-o e tente de novo.` };
  }
  last = file;
  return { file: basename(file) };
}

/** Só o que acabou de ser exportado: a interface não escolhe caminhos do disco. */
export function showExported(): void {
  if (last) shell.showItemInFolder(last);
}
