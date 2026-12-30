import { type Bcv, encodeBcv, normalizeText } from "@scriptorium/core";

export interface LexiconEntry {
  strongId: string;
  lemma: string;
  translit: string;
  shortDef: string;
  /** Marcação original do STEPBible. Nunca inserir na tela como HTML. */
  fullDef: string;
}

export interface Token {
  bcv: Bcv;
  position: number;
  part: number;
  word: string;
  lemma: string;
  strongId: string;
  morph: string;
  translit: string;
  gloss: string;
}

function rows(source: string, start: RegExp): string[][] {
  return source
    .split(/\r?\n/)
    .filter((line) => start.test(line))
    .map((line) => line.split("\t"));
}

/** Léxico breve grego do STEPBible (TBESG). */
export function parseTbesg(source: string): LexiconEntry[] {
  return rows(source, /^G\d/).map(([, disambiguated = "", , lemma = "", translit = "", , gloss = "", full = ""]) => ({
    strongId: disambiguated.split(" ")[0]!,
    lemma: normalizeText(lemma.trim()),
    translit: normalizeText(translit.trim()),
    shortDef: normalizeText(gloss.trim()),
    fullDef: normalizeText(full.trim()),
  }));
}

/**
 * Encontra o verbete de um código Strong. O texto e o léxico nem sempre
 * concordam sobre a letra que separa os sentidos (G4160 e G4160G).
 */
function resolveStrong(id: string, lexicon: ReadonlyMap<string, LexiconEntry>): LexiconEntry {
  // "G0846|G3165«G3450": o primeiro código basta.
  const [code = ""] = id.split("|");
  const base = code.replace(/[A-Z]$/, "");
  const entry = lexicon.get(code) ?? lexicon.get(base) ?? lexicon.get(`${base}G`);
  if (!entry) throw new Error(`Código Strong sem verbete: ${id}`);
  return entry;
}

/** Posição de uma edição numa lista como "NA28+TR»2": undefined se ausente. */
function shiftIn(editions: string, edition: string): number | undefined {
  for (const item of editions.trim().split("+")) {
    const match = /^([^»«]+)(?:([»«])(\d+))?$/.exec(item.trim());
    if (match?.[1] !== edition) continue;
    return match[2] ? Number(match[3]) * (match[2] === "»" ? 1 : -1) : 0;
  }
  return undefined;
}

interface Reading {
  word: string;
  translit: string;
  gloss: string;
  grammar: string;
  shift: number;
}

function readingOf(row: string[], edition: string): Reading | undefined {
  const [, greek = "", gloss = "", grammar = "", , editions = "", variants = "", spellings = ""] = row;
  const shift = shiftIn(editions, edition);

  if (shift !== undefined) {
    const match = /^(.*?) \((.*)\)$/.exec(greek.trim());
    if (!match) throw new Error(`Palavra não reconhecida: ${row[0]} ${greek}`);
    const reading = { word: match[1]!, translit: match[2]!, gloss: gloss.trim(), grammar, shift };
    for (const spelling of spellings.split(";")) {
      const [where = "", word = ""] = spelling.split(":");
      // A transliteração do arquivo é a da outra grafia, então não vale para esta.
      if (word.trim() && shiftIn(where.trim().replace(/^\+/, ""), edition) !== undefined) {
        return { ...reading, word: word.trim(), translit: "" };
      }
    }
    return reading;
  }

  for (const variant of variants.split("¦")) {
    const match = /^(.*?) \((?:\w=)?(.*?)\) (.*) - (G\d.*?) in: (.*)$/.exec(variant.trim());
    if (!match) {
      if (variant.trim()) throw new Error(`Variante não reconhecida: ${row[0]} ${variant}`);
      continue;
    }
    const variantShift = shiftIn(match[5]!, edition);
    if (variantShift !== undefined) {
      return { word: match[1]!, translit: match[2]!, gloss: match[3]!.trim(), grammar: match[4]!, shift: variantShift };
    }
  }
  return undefined;
}

/**
 * Extrai uma única edição do Novo Testamento combinado do STEPBible (TAGNT),
 * que mistura no mesmo versículo palavras de várias edições.
 */
export function parseTagnt(
  source: string,
  options: {
    book: number;
    code: string;
    edition: string;
    lexicon: ReadonlyMap<string, LexiconEntry>;
    /** Versículos em que a fonte não marca bem a ordem da edição: a posição de cada palavra, na ordem certa. */
    order?: Readonly<Record<Bcv, readonly number[]>>;
  },
): Token[] {
  const { book, code, edition, lexicon, order: fixes = {} } = options;
  const words = rows(source, new RegExp(`^${code}\\.\\d`)).flatMap((row, index) => {
    const reading = readingOf(row, edition);
    if (!reading) return [];
    // Rom.7.10[7.9]: entre colchetes está a numeração tradicional, usada como canônica.
    const match = /^\w+\.(\d+)\.(\d+)(?:\[(\d+)\.(\d+)\])?/.exec(row[0]!);
    if (!match) throw new Error(`Referência não reconhecida: ${row[0]}`);
    const bcv = encodeBcv(book, Number(match[3] ?? match[1]), Number(match[4] ?? match[2]));
    // "«3" e "»1" apontam para a linha 3 atrás ou 1 à frente: a palavra entra logo depois dela.
    const order = index + reading.shift + (reading.shift === 0 ? 0 : 0.5);
    return [{ bcv, order, reading }];
  });
  words.sort((a, b) => a.bcv - b.bcv || a.order - b.order);
  for (let start = 0, end = 0; start < words.length; start = end) {
    while (words[end]?.bcv === words[start]!.bcv) end++;
    const fix = fixes[words[start]!.bcv];
    if (!fix) continue;
    if (fix.length !== end - start) throw new Error(`Ordem corrigida para ${fix.length} palavras em ${words[start]!.bcv}, que tem ${end - start}`);
    words.splice(start, end - start, ...fix.map((position) => words[start + position - 1]!));
  }

  const tokens: Token[] = [];
  let position = 0;
  let previous = 0;
  for (const { bcv, reading } of words) {
    position = bcv === previous ? position + 1 : 1;
    previous = bcv;
    for (const [part, item] of reading.grammar.split(" + ").entries()) {
      const [strong = "", morph = ""] = item.trim().split("=");
      const entry = resolveStrong(strong, lexicon);
      tokens.push({
        bcv,
        position,
        part,
        // Contrações (κἀγώ) têm dois códigos para uma só palavra escrita.
        word: part === 0 ? normalizeText(reading.word.replace(/¶/g, "").trim()) : "",
        translit: part === 0 ? normalizeText(reading.translit) : "",
        gloss: part === 0 ? normalizeText(reading.gloss) : "",
        lemma: entry.lemma,
        strongId: entry.strongId,
        morph,
      });
    }
  }
  return tokens;
}
