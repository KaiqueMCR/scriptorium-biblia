import { foldText } from "./text.ts";

/**
 * Como cada livro aparece nos textos. A primeira lista são nomes; a segunda, abreviações.
 * Livros numerados ficam sem o número: "Coríntios" vale para 1 e 2 Coríntios.
 * Acentos e maiúsculas não importam, com uma exceção tratada no parser: Jó e Jo.
 */
type Names = readonly [names: string, abbreviations: string];

export const PLAIN_BOOKS: Readonly<Record<number, Names>> = {
  1: ["Gênesis|Genesis", "Gn|Gên|Ge"],
  2: ["Êxodo|Exodus", "Êx|Exo|Exod"],
  3: ["Levítico|Leviticus", "Lv|Lev"],
  4: ["Números|Numbers", "Nm|Núm|Nu"],
  5: ["Deuteronômio|Deuteronomy", "Dt|Deut|Deu"],
  6: ["Josué|Joshua", "Js|Jos|Josh"],
  7: ["Juízes|Judges", "Jz|Juí|Judg|Jdg"],
  8: ["Rute|Ruth", "Rt|Rut"],
  15: ["Esdras|Ezra", "Ed|Esd|Ezr"],
  16: ["Neemias|Nehemiah", "Ne|Nee|Neh"],
  17: ["Ester|Esther", "Et|Est|Esth"],
  18: ["Jó", "Job"],
  19: ["Salmos|Salmo|Psalms|Psalm", "Sl|Sls|Sal|Ps|Psa"],
  20: ["Provérbios|Proverbs", "Pv|Pr|Prov|Pro"],
  21: ["Eclesiastes|Ecclesiastes", "Ec|Ecl|Eccl|Ecc"],
  22: ["Cânticos dos Cânticos|Cântico dos Cânticos|Cantares de Salomão|Cânticos|Cântico|Cantares|Song of Solomon|Song of Songs", "Ct|Cant|Cân|Song|Sng"],
  23: ["Isaías|Isaiah", "Is|Isa"],
  24: ["Jeremias|Jeremiah", "Jr|Jer"],
  25: ["Lamentações de Jeremias|Lamentações|Lamentations", "Lm|Lam"],
  26: ["Ezequiel|Ezekiel", "Ez|Eze|Ezeq|Ezek|Ezk"],
  27: ["Daniel", "Dn|Dan"],
  28: ["Oseias|Oséias|Hosea", "Os|Ose|Hos"],
  29: ["Joel", "Jl"],
  30: ["Amós|Amos", "Am"],
  31: ["Obadias|Obadiah", "Ob|Oba|Obad"],
  32: ["Jonas|Jonah", "Jn|Jon"],
  33: ["Miqueias|Miquéias|Micah", "Mq|Miq|Mic"],
  34: ["Naum|Nahum", "Na|Nah"],
  35: ["Habacuque|Habakkuk", "Hc|Hab"],
  36: ["Sofonias|Zephaniah", "Sf|Sof|Zeph"],
  37: ["Ageu|Haggai", "Ag|Hag"],
  38: ["Zacarias|Zechariah", "Zc|Zac|Zech"],
  39: ["Malaquias|Malachi", "Ml|Mal"],
  40: ["Mateus|Matthew", "Mt|Mat|Matt"],
  41: ["Marcos|Mark", "Mc|Mar|Mr|Mk"],
  42: ["Lucas|Luke", "Lc|Luc|Lk"],
  43: ["João|John", "Jo|Joh|Jhn"],
  44: ["Atos dos Apóstolos|Atos|Acts", "At|Act"],
  45: ["Romanos|Romans", "Rm|Rom"],
  48: ["Gálatas|Galatians", "Gl|Gál"],
  49: ["Efésios|Ephesians", "Ef|Efé|Eph"],
  50: ["Filipenses|Philippians", "Fp|Fl|Fil|Flp|Phil|Php"],
  51: ["Colossenses|Colossians", "Cl|Col"],
  56: ["Tito|Titus", "Tt|Tit"],
  57: ["Filemom|Filemon|Filemão|Philemon", "Fm|Flm|Phlm|Phm"],
  58: ["Hebreus|Hebrews", "Hb|Heb"],
  59: ["Tiago|James", "Tg|Tia|Jas"],
  65: ["Judas|Jude", "Jd"],
  66: ["Apocalipse|Revelation", "Ap|Apoc|Rev"],
};

/** Chave: o primeiro livro da série. */
export const NUMBERED_BOOKS: Readonly<Record<number, Names>> = {
  9: ["Samuel", "Sm|Sam"],
  11: ["Reis|Kings", "Rs|Re|Kgs|Ki"],
  13: ["Crônicas|Chronicles", "Cr|Crô|Chr"],
  46: ["Coríntios|Corinthians", "Co|Cor"],
  52: ["Tessalonicenses|Thessalonians", "Ts|Tes|Tess|Thess|Th"],
  54: ["Timóteo|Timothy", "Tm|Tim|Ti"],
  60: ["Pedro|Peter", "Pe|Pd|Ped|Pet"],
  62: ["João|John", "Jo|Joh|Jn"],
};

/** Abreviações que também são palavras comuns: "Os 12 discípulos", "Na 3ª hora". */
export const WORDLIKE = new Set(["os", "na", "is", "am", "at", "et", "ed", "ne", "ex", "ag", "re", "mar", "job", "song", "act", "sal", "pro", "ge"]);

const OUTSIDE = /^(?:(?:o\s+)?livro\s+(?:de|da|do)\s+)?(tobias|tobit|judite?h?|(?:[1-4]|i{1,3}|iv)\s?[ºªoa]?\s?mac(?:abeus|cabees)|sabedoria(?:\s+de\s+salomao)?|(?:the\s+)?wisdom(?:\s+of\s+solomon)?|eclesiastico|ecclesiasticus|sira(?:c|ch|cida|cides)|ben\s+sira(?:c)?|baruc(?:h|que)?|(?:carta|epistola)\s+de\s+jeremias|letter\s+of\s+jeremiah|oracao\s+de\s+manasses|prayer\s+of\s+manasseh|susana|bel\s+e\s+o\s+dragao)(?=$|\s+\d{1,3}\s?[:.,]\s?\d)/;

/** Livros de outros cânones, que o app não tem: "Tobias" ou "Tobias 1:1…". Devolve o nome como está no texto. */
export function outsideBook(line: string): string | null {
  const found = OUTSIDE.exec(foldText(line).trim());
  return found ? line.trim().slice(0, found[0].length) : null;
}
