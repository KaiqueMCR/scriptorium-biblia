import { foldText } from "@scriptorium/core";
import { type Corrector, type Db, insertBlocks, replaceResource, setCover, setSources } from "@scriptorium/db";
import { linkBlocks } from "./commentary.ts";
import { ImportError } from "./error.ts";
import { type HtmlDocument, toMaterial } from "./html.ts";
import { decodeText, parseMarkdown } from "./markdown.ts";
import { hashFile, READER } from "./reader.ts";

export interface ImportSummary {
  /** Identidade da obra, a mesma ao reimportar. */
  key: string;
  title: string;
  /** Vazio se nem o arquivo nem a pessoa o disseram. */
  author: string;
  /** Trechos bíblicos diferentes que o arquivo comenta. */
  passages: number;
  /** Citações de versículos no meio do texto. */
  citations: number;
  /** Blocos que não comentam nem citam um versículo: ficam guardados, mas não aparecem no estudo. */
  unlinked: number;
  /** O arquivo já estava na biblioteca e foi trocado pelo novo. */
  replaced: boolean;
  /** Já havia outro material com este nome, de conteúdo diferente: os dois ficam. */
  sameName: boolean;
}

const sentences = (texts: readonly string[]) => new Set(texts.flatMap((text) => foldText(text).split(/[.!?;:]+\s+|\n+/).map((part) => part.replace(/\W+$/, "").trim()).filter(Boolean)));

/** Uma versão nova mantém boa parte das frases; outra obra, quase nenhuma. */
function sameWork(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  const [small, large] = a.size < b.size ? [a, b] : [b, a];
  let shared = 0;
  for (const sentence of small) if (large.has(sentence)) shared++;
  return shared >= small.size * 0.3;
}

interface Previous {
  id: number;
  key: string;
  hash: string;
  title: string;
  author: string;
}

/** A chave guarda o título e o autor que vieram no arquivo; se os de agora são outros, foi a pessoa que os corrigiu. */
function corrected({ key, title, author }: Previous): boolean {
  const number = key.match(/#(\d+)$/)?.[1];
  const name = number && title.endsWith(` (${number})`) ? title.slice(0, -number.length - 3) : title;
  return !(number ? key.slice(0, -number.length - 1) : key).endsWith(`|${foldText(name)}|${foldText(author)}`);
}

/** O lugar da obra: o da versão anterior dela, ou um novo, numerado se o nome já for de outra. */
function placeFor(library: Db, base: string, hash: string, texts: readonly string[]): { key: string; number: number; previous?: Previous } {
  const numberOf = (key: string) => (key === base ? 1 : Number(key.slice(base.length + 1)));
  const taken = library.prepare("SELECT id, key, hash, title, author FROM resources WHERE kind = 'commentary' AND (key = @base OR substr(key, 1, length(@base) + 1) = @base || '#' OR hash = @hash)").all({ base, hash }) as Previous[];
  const named = taken.filter(({ key }) => key === base || key.startsWith(`${base}#`));
  const equal = taken.find((item) => item.hash === hash);
  if (equal) return named.includes(equal) ? { key: equal.key, number: numberOf(equal.key), previous: equal } : { ...free(), previous: equal };
  if (named.length > 0) {
    const own = sentences(texts);
    const read = library.prepare("SELECT text FROM blocks WHERE resource_id = ? AND kind <> 'heading'").pluck();
    const previous = named.find(({ id }) => sameWork(own, sentences(read.all(id) as string[])));
    if (previous) return { key: previous.key, number: numberOf(previous.key), previous };
  }
  return free();

  function free() {
    const used = new Set(named.map(({ key }) => numberOf(key)));
    let number = 1;
    while (used.has(number)) number++;
    return { key: number === 1 ? base : `${base}#${number}`, number };
  }
}

/** Partes do tempo medidas em arquivos grandes: ler o texto é quase tudo. */
const READING = 0.85;

function readText(bytes: Uint8Array, onProgress: (fraction: number) => void) {
  const text = decodeText(bytes);
  if (text.includes("\0")) throw new ImportError("Este arquivo não é de texto. Escolha EPUB, DOCX, HTML, Markdown ou TXT.");
  if (!text.trim()) throw new ImportError("Este arquivo está vazio.");
  return parseMarkdown(text, (fraction) => onProgress(fraction * 0.9));
}

/** O texto e os endereços de um material, sem gravar nada. */
export function readMaterial(bytes: Uint8Array, fileName: string, document?: HtmlDocument, onProgress: (fraction: number) => void = () => {}) {
  return linkBlocks(document ? toMaterial(document) : readText(bytes, onProgress), fileName, onProgress);
}

/** Grava o comentário inteiro ou não muda nada. */
export function importCommentary(library: Db, bytes: Uint8Array, fileName: string, onProgress?: (fraction: number) => void, document?: HtmlDocument, corrector?: Corrector): ImportSummary {
  const { title: name, author: writer, language, blocks: read } = readMaterial(bytes, fileName, document, (fraction) => onProgress?.(fraction * READING));
  if (!read.some(({ anchor, mentions }) => anchor || mentions.length > 0)) {
    throw new ImportError("Não encontrei nenhum versículo neste texto. Diga o livro no nome do arquivo ou num título, como “Romanos 8:28”.");
  }

  const hash = hashFile(bytes);
  const texts = read.flatMap(({ kind, text }) => (kind === "heading" ? [] : [text]));
  const { key, number, previous } = placeFor(library, `comentario:${[fileName, name, writer].map(foldText).join("|")}`, hash, texts);
  const { blocks, settle } = corrector?.(key, read) ?? { blocks: read, settle: () => {} };
  const passages = new Set(blocks.flatMap(({ anchor }) => (anchor ? [`${anchor.refStart}-${anchor.refEnd}`] : [])));
  const citations = blocks.reduce((sum, { mentions }) => sum + mentions.length, 0);
  const { title, author } = previous && corrected(previous) ? previous : { title: number === 1 ? name : `${name} (${number})`, author: writer };
  replaceResource(library, { key, kind: "commentary", title, author, language, license: "", attribution: "", sourceUrl: "", hash }, (id) => {
    insertBlocks(library, id, blocks, (fraction) => onProgress?.(READING + fraction * (1 - READING)));
    setSources(library, id, READER, [{ name: fileName, hash }]);
    setCover(library, key, document?.cover);
  });
  settle();
  return { key, title, author, passages: passages.size, citations, unlinked: blocks.filter(({ anchor, mentions }) => !anchor && mentions.length === 0).length, replaced: previous !== undefined, sameName: number > 1 && !previous };
}
