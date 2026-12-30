import type { Source } from "@scriptorium/db";
import { strFromU8, unzipSync } from "fflate/browser";
import { parseDocument } from "htmlparser2";
import mammoth from "mammoth";
import { ImportError } from "./error.ts";
import { type HtmlDocument, type HtmlPage, readHtml, tidy } from "./html.ts";
import { decodeText } from "./markdown.ts";
import { openPdf } from "./pdf.ts";
import { isImage } from "./cover.ts";
import { hashFile } from "./reader.ts";

export interface SourceFile {
  name: string;
  bytes: Uint8Array;
  /** Só EPUB, DOCX, HTML e PDF, depois de openFile. */
  document?: HtmlDocument;
}

export const sourcesOf = (files: readonly SourceFile[]): Source[] => files.map(({ name, bytes }) => ({ name, hash: hashFile(bytes) }));

export const coverOf = (files: readonly SourceFile[]) => files.find(({ document }) => document?.cover)?.document?.cover;

/** O texto de uma Bíblia de estudo passa pouco de 20 MB; muito além disso é um arquivo malicioso. */
const MAX_BYTES = 200_000_000;

type Node = ReturnType<typeof parseDocument>["children"][number];
type Element = Extract<Node, { attribs: Record<string, string> }>;

/** Todos os elementos, com o nome sem prefixo: "dc:title" e "title" são o mesmo. */
function elements(xml: string): { name: string; attribs: Record<string, string>; text: string }[] {
  const found: { name: string; attribs: Record<string, string>; text: string }[] = [];
  const textOf = (node: Node): string => ("data" in node ? node.data : "children" in node ? (node.children as Node[]).map(textOf).join("") : "");
  const visit = (nodes: readonly Node[]) => {
    for (const node of nodes) {
      if (!("attribs" in node)) continue;
      const element = node as Element;
      found.push({ name: element.name.replace(/^.*:/, "").toLowerCase(), attribs: element.attribs, text: element.name === "package" ? "" : tidy(textOf(element)) });
      visit(element.children as Node[]);
    }
  };
  visit(parseDocument(xml, { xmlMode: true }).children as Node[]);
  return found;
}

function unzip({ name, bytes }: SourceFile, wanted: (path: string) => boolean): Record<string, Uint8Array> {
  let size = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter: ({ name, originalSize }) => wanted(name) && (size += originalSize) <= MAX_BYTES });
  } catch {
    throw new ImportError(`Não consegui abrir “${name}”. O arquivo pode estar incompleto.`);
  }
  if (size > MAX_BYTES) throw new ImportError(`“${name}” é grande demais.`);
  return files;
}

function openEpub(file: SourceFile): HtmlDocument {
  const files = unzip(file, (path) => !/\.(?:jpe?g|png|gif|webp|svg|ttf|otf|woff2?|css|js|mp[34]|m4a)$/i.test(path));
  const read = (path: string) => files[path] && decodeText(files[path]);
  const root = elements(read("META-INF/container.xml") ?? "").find(({ name }) => name === "rootfile")?.attribs["full-path"] ?? "";
  const book = elements(read(root) ?? "");
  const base = root.replace(/[^/]*$/, "");
  const locate = (href: string) => {
    try {
      return decodeURIComponent(new URL(href, `file:///${base.split("/").map(encodeURIComponent).join("/")}`).pathname.slice(1));
    } catch {
      return "";
    }
  };
  const items = new Map(book.flatMap(({ name, attribs }) => (name === "item" ? [[attribs["id"], attribs]] : [])));
  const paths = book.flatMap(({ name, attribs }) => {
    const item = name === "itemref" ? items.get(attribs["idref"]) : undefined;
    return item && !/\bnav\b/.test(item["properties"] ?? "") ? [locate(item["href"] ?? "")] : [];
  });

  // Fontes cifradas são comuns em livros abertos; texto cifrado é proteção da loja.
  const locked = new Set(elements(read("META-INF/encryption.xml") ?? "").flatMap(({ name, attribs }) => (name === "cipherreference" ? [decodeURI(attribs["URI"] ?? "")] : [])));
  if (paths.some((path) => locked.has(path))) throw new ImportError(`“${file.name}” tem proteção contra cópia (DRM), e o app não consegue ler o texto.`);

  const pages: HtmlPage[] = [...new Set(paths)].flatMap((path) => {
    const html = read(path);
    return html ? [{ path, html }] : [];
  });
  if (pages.length === 0) throw new ImportError(`“${file.name}” não é um EPUB válido.`);
  const field = (field: string) => book.find(({ name, text }) => name === field && text)?.text ?? "";
  const named = book.find(({ name, attribs }) => name === "meta" && attribs["name"] === "cover")?.attribs["content"];
  const image = [...items.values()].find((item) => /\bcover-image\b/.test(item["properties"] ?? "")) ?? items.get(named);
  const path = image && locate(image["href"] ?? "");
  const cover = path ? unzip(file, (name) => name === path)[path] : undefined;
  return { title: field("title"), author: field("creator"), language: field("language"), blocks: readHtml(pages), ...(cover && isImage(cover) && { cover }) };
}

async function openDocx(file: SourceFile): Promise<HtmlDocument> {
  // Só os tamanhos: um arquivo malicioso não chega a ser aberto. O Word antigo (.doc) nem é um ZIP.
  const { "word/document.xml": body, "docProps/core.xml": core } = unzip(file, (path) => /\.xml$/i.test(path));
  if (!body) throw new ImportError(`“${file.name}” não é um documento do Word válido.`);
  const { value } = await mammoth.convertToHtml(
    { buffer: Buffer.from(file.bytes) },
    { styleMap: ["p[style-name='Title'] => p.titulo:fresh", "p[style-name='Subtitle'] => p:fresh"], convertImage: mammoth.images.imgElement(async () => ({ src: "" })) },
  );
  const blocks = readHtml([{ path: "documento", html: value }]);
  const [first] = blocks;
  const heading = first?.style === "p.titulo" ? first.pieces.map((piece) => ("text" in piece ? piece.text : " ")).join("") : "";
  const properties = core ? elements(strFromU8(core)) : [];
  // O autor nas propriedades costuma ser só o dono do computador; o título, o de um modelo antigo.
  return { title: tidy(heading), author: "", language: properties.find(({ name, text }) => name === "language" && text)?.text ?? "", blocks };
}

function openHtml(file: SourceFile): HtmlDocument {
  const declared = /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(strFromU8(file.bytes.subarray(0, 4096), true))?.[1];
  let html = decodeText(file.bytes);
  // Sem acentos inválidos em UTF-8, o que o arquivo declara pode estar errado; do contrário, vale.
  if (declared && !/^(?:utf-?8|windows-1252|iso-8859-1)$/i.test(declared) && html.includes("�")) html = new TextDecoder(declared).decode(file.bytes);
  if (html.includes("\0")) throw new ImportError(`“${file.name}” não é uma página HTML.`);
  const tags = elements(html.slice(0, 20_000));
  const meta = (key: string) => tags.find(({ name, attribs }) => name === "meta" && attribs["name"]?.toLowerCase() === key)?.attribs["content"] ?? "";
  return {
    title: tidy(/<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1] ? (tags.find(({ name }) => name === "title")?.text ?? "") : ""),
    author: tidy(meta("author")),
    language: tags.find(({ name }) => name === "html")?.attribs["lang"] ?? "",
    blocks: readHtml([{ path: "pagina", html }]),
  };
}

/** Abre EPUB, DOCX, HTML e PDF; os demais formatos passam como vieram. */
export async function openFile(file: SourceFile, onProgress?: (fraction: number) => void): Promise<SourceFile> {
  const extension = /\.([^.]+)$/.exec(file.name)?.[1]?.toLowerCase();
  const document =
    extension === "epub" ? openEpub(file)
    : extension === "docx" ? await openDocx(file)
    : /^x?html?$/.test(extension ?? "") ? openHtml(file)
    : extension === "pdf" ? await openPdf(file.name, file.bytes, onProgress)
    : undefined;
  if (!document) return file;
  if (document.blocks.length === 0) throw new ImportError(`“${file.name}” não traz texto. Pode ter só imagens das páginas.`);
  return { ...file, document };
}
