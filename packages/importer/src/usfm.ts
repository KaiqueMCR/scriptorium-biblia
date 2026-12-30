import { normalizeText } from "@scriptorium/core";
import { pointIn, solid, solidPlaces } from "./align.ts";
import type { StrongMark } from "@scriptorium/db";
import { parse, type UsjContentNode } from "usfm3";

export interface UsfmNote {
  /** 0 antes do primeiro capítulo. */
  chapter: number;
  /** 0 quando a chamada está num título. */
  verse: number;
  text: string;
  /** O lugar da chamada no texto do versículo. Só fica pronto no fim da leitura. */
  at?: number;
}

/** O endereço que a nota repete no começo. */
const ORIGIN = new Set(["fr", "xo"]);

export interface UsfmVerse {
  chapter: number;
  /** 0 é o título do capítulo, como o de um salmo. */
  verse: number;
  text: string;
  /** Último versículo, quando a edição une vários num texto só: \v 2-3. */
  end?: number;
  /** Os números Strong, com o lugar de cada palavra em text. */
  strong?: StrongMark[];
}

/** Parágrafos com texto bíblico. */
const SCRIPTURE = /^(?:p|m|po|mi|nb|b|pc|pr|ph\d?|pi\d?|pm|pmo|pmc|pmr|cls|q\d?|qr|qc|qm\d?|qd|li\d?|lim\d?|lh|lf)$/;
/** Identificação, introduções, títulos editoriais e notas de tradução: ficam de fora. */
const EDITORIAL = /^(?:id|ide|usfm|h\d?|toc\d|toca\d|mt\d?|mte\d?|ms\d?|mr|s\d?|sr|r|rem|sts|cl|cp|cd|sp|sd\d?|qa|lit|pb|restore|i(?:mt|mte|s|p|pi|m|mi|pq|mq|pr|q|b|li|ot|o|ex|e)\d?)$/;
/** Remissões, pronúncia e numeração alternativa no meio do versículo. */
const ASIDE = new Set(["rq", "pro", "va", "vp", "ca"]);

/**
 * Lê os versículos de um livro em USFM. A biblioteca entende o formato; aqui se decide o que é texto bíblico.
 * Um marcador fora do padrão é erro: melhor parar do que gravar texto bíblico adulterado.
 */
export function parseUsfm(source: string, onNote?: (note: UsfmNote) => void): UsfmVerse[] {
  const document = parse(source.replace(/^\uFEFF/, ""), { diagnostics: true });
  try {
    const unknown = document.diagnostics().find(({ code }) => code === "UnknownMarker");
    if (unknown) throw new Error(`Marcador USFM desconhecido: ${source.replace(/^\uFEFF/, "").slice(unknown.start, unknown.end).trim()}`);
    return finish(collect(document.toUsj().content, onNote));
  } finally {
    document.free();
  }
}

interface Raw {
  chapter: number;
  /** Null é o título do salmo. */
  number: string | null;
  text: string;
  /** Lugares no texto ainda sem limpeza. */
  marks: StrongMark[];
  calls: { note: UsfmNote; start: number }[];
}

const textOf = (node: UsjContentNode): string => {
  if (typeof node === "string") return node;
  if ("marker" in node && ORIGIN.has(node.marker ?? "")) return "";
  return "content" in node ? (node.content?.map(textOf).join("") ?? "") : "";
};

function collect(content: readonly UsjContentNode[], onNote: (note: UsfmNote) => void = () => {}): Raw[] {
  const found: Raw[] = [];
  let chapter = 0;
  let current: Raw | undefined;

  /** O título fica de fora; a nota dele, não. */
  const aside = (node: UsjContentNode) => {
    if (typeof node === "string" || !("content" in node)) return;
    if (node.type === "note") onNote({ chapter, verse: 0, text: clean(textOf(node)) });
    else node.content?.forEach(aside);
  };

  const visit = (node: UsjContentNode) => {
    if (typeof node === "string") {
      if (current) current.text += node;
      else if (node.trim()) throw new Error(`Texto fora de versículo ${chapter ? `no capítulo ${chapter}` : "antes do primeiro capítulo"}: ${node.trim().slice(0, 40)}`);
      return;
    }
    switch (node.type) {
      case "chapter":
        chapter = Number(node.number);
        if (!Number.isInteger(chapter) || chapter < 1) throw new Error(`Capítulo não reconhecido: ${node.number}`);
        current = undefined;
        return;
      case "verse":
        found.push((current = { chapter, number: node.number, text: "", marks: [], calls: [] }));
        return;
      case "note":
        // Uma nota sem fim engoliria os versículos seguintes.
        if (JSON.stringify(node).includes('"type":"verse"')) throw new Error(`Nota sem fim no capítulo ${chapter}, versículo ${current?.number ?? "?"}`);
        {
          const note: UsfmNote = { chapter, verse: Number.parseInt(current?.number ?? "0", 10) || 0, text: clean(textOf(node)) };
          current?.calls.push({ note, start: current.text.length });
          onNote(note);
        }
        return;
      case "book":
      case "figure":
      case "sidebar":
      case "periph":
      case "ms":
        return;
      case "optbreak":
        if (current) current.text += " ";
        return;
      case "unknown":
        throw new Error(`Marcador USFM desconhecido: \\${node.marker}`);
      case "char":
        if (ASIDE.has(node.marker)) return;
        // Os marcadores com "z" são de cada editora: não há como saber se trazem texto bíblico.
        if (/^z/.test(node.marker)) throw new Error(`Marcador USFM desconhecido: \\${node.marker}`);
        break;
      case "para":
        if (EDITORIAL.test(node.marker)) {
          aside(node);
          return;
        }
        if (node.marker === "d") {
          // Antes do primeiro versículo é o título do salmo; depois, só uma divisão editorial.
          const title = found.find((item) => item.chapter === chapter && item.number === null);
          if (current) {
            // Com divisões no meio (as letras do Salmo 119), a primeira também é uma delas.
            if (title) title.text = "";
            return;
          }
          found.push((current = { chapter, number: null, text: "", marks: [], calls: [] }));
          node.content?.forEach(visit);
          return;
        }
        if (!SCRIPTURE.test(node.marker)) throw new Error(`Marcador USFM desconhecido: \\${node.marker}`);
        if (current) current.text += " ";
        break;
      case "table:row":
        if (current) current.text += " ";
        break;
    }
    const start = current?.text.length ?? 0;
    if ("content" in node) node.content?.forEach(visit);
    if (current && node.type === "char" && "strong" in node) {
      for (const strongId of strongIds(String(node.strong))) current.marks.push({ start, end: current.text.length, strongId });
    }
    if (node.type === "table:cell" && current) current.text += " ";
  };
  content.forEach(visit);
  return found;
}

function finish(raw: readonly Raw[]): UsfmVerse[] {
  const verses: UsfmVerse[] = [];
  const seen = new Set<string>();
  for (const { chapter, number, text: source, marks, calls } of raw) {
    const text = clean(source);
    const strong = place(marks, source, text);
    const settle = (shift = 0) => {
      for (const { note, start } of calls) {
        const at = pointIn(source, start, text);
        if (at !== undefined) note.at = at + shift;
      }
    };
    if (number === null) {
      settle();
      if (text) verses.push({ chapter, verse: 0, text, ...(strong.length > 0 && { strong }) });
      continue;
    }
    const match = /^(\d+)([a-d]?)(?:[-–](\d+)[a-d]?)?$/.exec(number.trim());
    const verse = Number(match?.[1]);
    const end = Number(match?.[3] ?? verse);
    if (!match || chapter === 0 || end < verse) throw new Error(`Número não reconhecido no capítulo ${chapter}: ${number}`);
    // \v 1a e \v 1b são partes do mesmo versículo.
    const previous = verses.at(-1);
    if (match[2] && match[2] !== "a" && previous?.chapter === chapter && (previous.end ?? previous.verse) === verse) {
      const shift = previous.text.length + 1;
      previous.text = `${previous.text} ${text}`.trim();
      settle(shift);
      if (strong.length > 0) previous.strong = [...(previous.strong ?? []), ...strong.map((mark) => ({ ...mark, start: mark.start + shift, end: mark.end + shift }))];
      continue;
    }
    for (let item = verse; item <= end; item++) {
      if (seen.has(`${chapter}:${item}`)) throw new Error(`Versículo repetido: ${chapter}:${item}`);
      seen.add(`${chapter}:${item}`);
    }
    settle();
    // Fica vazio quando a edição só traz uma nota naquele número.
    if (text) verses.push({ chapter, verse, text, ...(end > verse && { end }), ...(strong.length > 0 && { strong }) });
  }
  return verses;
}

/** "H430", "h0430" e "strong:H00430" são o mesmo número; um atributo pode trazer vários. Sem a letra, não se sabe o idioma. */
function strongIds(value: string): string[] {
  const found = [...value.matchAll(/(?<![\p{L}\d])([GH])0*([1-9]\d{0,4})([a-z]?)(?![\p{L}\d])/giu)];
  return [...new Set(found.map(([, letter, number, sense]) => `${letter!.toUpperCase()}${number!.padStart(4, "0")}${sense!.toUpperCase()}`))];
}

/** Leva cada marca ao texto limpo. A que não cair exatamente na sua palavra fica de fora. */
function place(marks: readonly StrongMark[], source: string, text: string): StrongMark[] {
  if (marks.length === 0) return [];
  const at = solidPlaces(text);
  return marks.flatMap(({ start, end, strongId }) => {
    const word = solid(source.slice(start, end));
    const first = solid(source.slice(0, start)).length;
    const from = at[first];
    const last = at[first + word.length - 1];
    if (!word || from === undefined || last === undefined || solid(text.slice(from, last + 1)) !== word) return [];
    return [{ start: from, end: last + 1, strongId }];
  });
}

function clean(text: string): string {
  return normalizeText(text)
    // Sinal de parágrafo da King James.
    .replace(/¶/g, "")
    .replace(/\s+/g, " ")
    .replace(/ (?=[,.;:!?])/g, "")
    .trim();
}
