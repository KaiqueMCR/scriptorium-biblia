import { app, Menu, type MenuItemConstructorOptions } from "electron";
import type { ImportKind } from "../shared/api.ts";

/** O menu padrão do Electron vem em inglês e tem um zoom próprio, que não seria lembrado. */
export function installMenu(stepZoom: (direction: 1 | -1 | 0) => void, openSettings: () => void, importFiles: (kind: ImportKind) => void): void {
  const mac = process.platform === "darwin";
  const settings: MenuItemConstructorOptions[] = [
    { type: "separator" },
    { label: "Configurações…", accelerator: "CmdOrCtrl+,", click: openSettings },
  ];
  const template: MenuItemConstructorOptions[] = [
    ...(mac
      ? [{
          label: "Scriptorium",
          submenu: [
            { role: "about", label: "Sobre o Scriptorium" },
            ...settings,
            { type: "separator" },
            { role: "hide", label: "Ocultar Scriptorium" },
            { role: "hideOthers", label: "Ocultar outros" },
            { role: "unhide", label: "Mostrar todos" },
            { type: "separator" },
            { role: "quit", label: "Encerrar Scriptorium" },
          ],
        } satisfies MenuItemConstructorOptions]
      : []),
    {
      label: "Arquivo",
      submenu: [
        { label: "Adicionar materiais…", accelerator: "CmdOrCtrl+O", click: () => importFiles("material") },
        { label: "Adicionar Bíblia ou dicionário…", click: () => importFiles("bible") },
      ],
    },
    {
      label: "Editar",
      submenu: [
        { role: "undo", label: "Desfazer" },
        { role: "redo", label: "Refazer" },
        { type: "separator" },
        { role: "cut", label: "Recortar" },
        { role: "copy", label: "Copiar" },
        { role: "paste", label: "Colar" },
        { role: "selectAll", label: "Selecionar tudo" },
        ...(mac ? [] : settings),
      ],
    },
    {
      label: "Exibir",
      submenu: [
        { label: "Aumentar tudo", accelerator: "CmdOrCtrl+Plus", click: () => stepZoom(1) },
        // Aumentar sem precisar do Shift.
        { label: "Aumentar tudo", accelerator: "CmdOrCtrl+=", visible: false, acceleratorWorksWhenHidden: true, click: () => stepZoom(1) },
        { label: "Diminuir tudo", accelerator: "CmdOrCtrl+-", click: () => stepZoom(-1) },
        { label: "Tamanho normal", accelerator: "CmdOrCtrl+0", click: () => stepZoom(0) },
        { type: "separator" },
        { role: "togglefullscreen", label: "Tela cheia" },
        ...(app.isPackaged
          ? []
          : [
              { type: "separator" } as const,
              { role: "reload", label: "Recarregar" } as const,
              { role: "toggleDevTools", label: "Ferramentas de desenvolvimento" } as const,
            ]),
      ],
    },
    {
      label: "Janela",
      submenu: [
        { role: "minimize", label: "Minimizar" },
        { role: "close", label: "Fechar" },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
