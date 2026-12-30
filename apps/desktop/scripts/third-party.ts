import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import type { Plugin } from "vite";

interface Package {
  folder: string;
  info: { name: string; version: string; license?: string; author?: string | { name?: string }; dependencies?: Record<string, string> };
}

const read = (folder: string): Package => ({ folder, info: JSON.parse(readFileSync(join(folder, "package.json"), "utf8")) as Package["info"] });

/** A pasta e o package.json do pacote de um arquivo, se ele vem de fora do projeto. */
function packageOf(file: string): Package | undefined {
  if (!file.includes("/node_modules/")) return undefined;
  for (let folder = dirname(file); folder !== dirname(folder); folder = dirname(folder)) {
    if (!existsSync(join(folder, "package.json"))) continue;
    const item = read(folder);
    // Alguns pacotes têm outro package.json por dentro, só com o tipo de módulo.
    if (item.info.name && item.info.version) return item;
  }
  return undefined;
}

function describe({ folder, info }: Package): string {
  const files = readdirSync(folder).filter((name) => /^(?:licen[cs]e|copying|notice)/i.test(name)).sort();
  const author = typeof info.author === "string" ? info.author : info.author?.name;
  // Alguns pacotes declaram a licença sem trazer o texto dela.
  const text = files.map((name) => readFileSync(join(folder, name), "utf8").trim()).join("\n\n") || [`Licença declarada pelo pacote: ${info.license}`, author && `Autoria: ${author}`].filter(Boolean).join("\n");
  return `${info.name} ${info.version} (${info.license ?? "ver abaixo"})\n\n${text}`;
}

/**
 * Junta as licenças do que a compilação põe no app: o que foi embutido e o que vai em node_modules.
 * As três partes do app são compiladas em sequência e completam a mesma lista.
 */
export function thirdParty(root: string): Plugin {
  const found = new Map<string, Package>();
  const add = (item: Package | undefined): boolean => {
    if (!item || found.has(`${item.info.name}@${item.info.version}`)) return false;
    found.set(`${item.info.name}@${item.info.version}`, item);
    return true;
  };
  const installed = (folder: string) => {
    const { info } = read(folder);
    const require = createRequire(join(folder, "package.json"));
    for (const name of Object.keys(info.dependencies ?? {})) {
      const place = require.resolve.paths(name)?.map((path) => join(path, name)).find((path) => existsSync(join(path, "package.json")));
      if (!place) throw new Error(`Licenças: não encontrei o pacote ${name}`);
      const real = realpathSync(place);
      if (add(read(real))) installed(real);
    }
  };
  return {
    name: "third-party-licenses",
    apply: "build",
    generateBundle() {
      for (const id of this.getModuleIds()) add(packageOf(id.replace(/^\0+/, "").replace(/\?.*$/, "")));
    },
    closeBundle() {
      installed(root);
      const items = [...found].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, item]) => describe(item));
      writeFileSync(resolve(root, "out/licencas-de-terceiros.txt"), `O Scriptorium usa os programas e as fontes abaixo. Cada um mantém a própria licença.\n\n${items.join(`\n\n${"=".repeat(80)}\n\n`)}\n`);
    },
  };
}
