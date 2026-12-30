import type { Db } from "@scriptorium/db";
/** Textos livres que o app oferece para baixar, direto de quem os publica. */
export interface CatalogItem {
  /** Também é a chave da obra na biblioteca; notas e grifos dependem dela. */
  key: string;
  kind: "bible" | "original";
  title: string;
  author?: string;
  language: string;
  /** Uma frase para quem está escolhendo. */
  about: string;
  /** João 3:16, para comparar o jeito de cada tradução. */
  sample?: string;
  license: string;
  attribution: string;
  sourceUrl: string;
  files: readonly CatalogFile[];
  /** O arquivo que já vem com o app, em resources. Trocado o arquivo, o resumo muda e o app atualiza quem já o instalou. */
  bundled?: { file: string; sha256: string };
  /** Trechos que a obra numera de outro jeito: [livro, capítulo, versículo] impresso e canônico. */
  moved?: readonly (readonly [printed: Address, canonical: Address])[];
}

/** Começo da chave das Bíblias que a pessoa trouxe. */
export const OWN_BIBLE = "biblia:";
/** O dicionário Strong que a pessoa trouxe: um só, para não explicar cada palavra em dobro. */
export const OWN_DICTIONARY = "dicionario:strong";

type Address = readonly [book: number, chapter: number, verse: number];

export interface CatalogFile {
  url: string;
  /** Tamanho aproximado do que é baixado, para a barra de andamento. */
  bytes: number;
  /** Só em endereços fixos. As Bíblias do eBible recebem correções, e aí o que se confere é o conteúdo. */
  sha256?: string;
}

const ebible = (id: string, bytes: number): CatalogFile[] => [{ url: `https://ebible.org/Scriptures/${id}_usfm.zip`, bytes }];
const STEP = "https://raw.githubusercontent.com/STEPBible/STEPBible-Data/5de0a47f35f0fc13dfe1430d104e5db8a4285f9c";
const OMITTED = "Notas e remissões omitidas nesta apresentação.";

export const CATALOG: readonly CatalogItem[] = [
  {
    key: "almeida1911",
    kind: "bible",
    title: "Almeida 1911",
    language: "pt",
    about: "A Almeida clássica em grafia atual. Versão experimental: a ligação de cada palavra com o grego ou o hebraico foi feita com ajuda de IA e pode ter erros.",
    sample: "Porque Deus amou o mundo de tal maneira, que deu o seu Filho unigênito, para que todo aquele que nele crê não pereça, mas tenha a vida eterna.",
    license: "Domínio público",
    attribution:
      "Almeida de 1911 com grafia atualizada por bibliaalmeida.com, domínio público. " +
      "Versão experimental: os números Strong foram postos por programa, com ajuda de IA, a partir dos dados de www.STEPBible.org, com base no trabalho da Tyndale House Cambridge (CC BY 4.0), e podem ter erros.",
    sourceUrl: "https://bibliaalmeida.com",
    files: [],
    bundled: { file: "almeida-1911.zip", sha256: "27ddfd1e02807c61254d0ec6f2070bccc9ffdcbdb9d5699b8a5994d9b3f64e7f" },
  },
  {
    key: "blivre",
    kind: "bible",
    title: "Bíblia Livre",
    author: "Diego Santos, Mario Sérgio e Marco Teles",
    language: "pt",
    about: "Fiel às palavras do original, na tradição de Almeida. Boa para estudar.",
    sample: "Porque Deus amou o mundo de tal maneira, que deu o seu Filho unigênito, para que todo aquele que nele crê não pereça, mas tenha a vida eterna.",
    license: "CC BY 3.0 BR",
    attribution:
      "Bíblia Livre (BLIVRE), © Diego Santos, Mario Sérgio e Marco Teles, fevereiro de 2018. " +
      `Licença Creative Commons Atribuição 3.0 Brasil (http://creativecommons.org/licenses/by/3.0/br/). ${OMITTED}`,
    sourceUrl: "http://sites.google.com/site/biblialivre/",
    files: ebible("porbr2018", 1_474_611),
  },
  {
    key: "nbv",
    kind: "bible",
    title: "Nova Bíblia Viva",
    author: "Biblica",
    language: "pt",
    about: "Português do dia a dia, que leva o sentido antes da palavra. Fácil de ler.",
    sample: "Porque Deus amou tanto o mundo que deu o seu Filho único para que todo aquele que crer nele não pereça, mas tenha a vida eterna.",
    license: "CC BY-SA 4.0",
    attribution:
      "Biblica® Open Nova Bíblia Viva™, © 2007, 2010 Biblica, Inc. " +
      "Licença Creative Commons Atribuição-CompartilhaIgual 4.0 (https://creativecommons.org/licenses/by-sa/4.0/). " +
      `“Biblica” é marca registrada de Biblica, Inc. ${OMITTED} A Biblica não participa deste app.`,
    sourceUrl: "https://ebible.org/poronbv/",
    files: ebible("poronbv", 1_717_145),
    moved: [
      [[7, 5, 32], [7, 5, 31]],
      [[9, 20, 43], [9, 20, 42]],
      [[64, 1, 15], [64, 1, 14]],
    ],
  },
  {
    key: "bpm",
    kind: "bible",
    title: "Bíblia Portuguesa Mundial",
    language: "pt",
    about: "Linguagem atual e domínio público. A tradução ainda está em revisão.",
    sample: "Porque Deus amou o mundo de tal maneira que deu o seu Filho unigênito, para que todo aquele que nele crê não pereça, mas tenha a vida eterna.",
    license: "Domínio público",
    attribution: `Bíblia Portuguesa Mundial, domínio público. Rascunho ainda em revisão pelos tradutores. ${OMITTED}`,
    sourceUrl: "https://ebible.org/porbrbsl/",
    files: ebible("porbrbsl", 1_870_511),
  },
  {
    key: "web",
    kind: "bible",
    title: "World English Bible",
    language: "en",
    about: "Inglês atual, em domínio público.",
    sample: "For God so loved the world, that he gave his only born Son, that whoever believes in him should not perish, but have eternal life.",
    license: "Domínio público",
    attribution: `World English Bible, domínio público. ${OMITTED}`,
    sourceUrl: "https://worldenglish.bible",
    files: ebible("engwebp", 2_908_397),
    // A WEB traz a doxologia final de Romanos no fim do capítulo 14.
    moved: [
      [[45, 14, 24], [45, 16, 25]],
      [[45, 14, 25], [45, 16, 26]],
      [[45, 14, 26], [45, 16, 27]],
    ],
  },
  {
    key: "kjv",
    kind: "bible",
    title: "King James Version",
    language: "en",
    about: "O inglês clássico, no texto de 1769.",
    sample: "For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life.",
    license: "Domínio público",
    attribution: `King James Version (1769), domínio público; no Reino Unido, a impressão depende de autorização da Coroa. Texto da CrossWire Bible Society e do eBible.org. ${OMITTED}`,
    sourceUrl: "https://ebible.org/eng-kjv2006/",
    files: ebible("eng-kjv2006", 2_466_573),
  },
  {
    key: "step-tr",
    kind: "original",
    title: "Novo Testamento grego (Textus Receptus)",
    language: "grc",
    about: "Para se aprofundar: o versículo inteiro em grego, com a análise de cada palavra. O dicionário que vem junto é em inglês.",
    license: "CC BY 4.0",
    attribution:
      "Dados criados por www.STEPBible.org com base no trabalho da Tyndale House Cambridge (CC BY 4.0). " +
      "Fonte: https://STEPBible.github.io/STEPBible-Data. " +
      "Adaptado: só as leituras do Textus Receptus (Scrivener, 1894) foram extraídas do TAGNT.",
    sourceUrl: "https://github.com/STEPBible/STEPBible-Data",
    files: [
      {
        url: `${STEP}/Lexicons/TBESG%20-%20Translators%20Brief%20lexicon%20of%20Extended%20Strongs%20for%20Greek%20-%20STEPBible.org%20CC%20BY.txt`,
        bytes: 4_736_983,
        sha256: "734a5b64a1152f67604bf09d32f15c0ba537151961752fcf168087b41b4d93ea",
      },
      {
        url: `${STEP}/Translators%20Amalgamated%20OT%2BNT/TAGNT%20Mat-Jhn%20-%20Translators%20Amalgamated%20Greek%20NT%20-%20STEPBible.org%20CC-BY.txt`,
        bytes: 14_188_364,
        sha256: "d4c0c820fdf9f2b450c9f96ce6103d6875028affd2e44094d753f1329ca1fd85",
      },
      {
        url: `${STEP}/Translators%20Amalgamated%20OT%2BNT/TAGNT%20Act-Rev%20-%20Translators%20Amalgamated%20Greek%20NT%20-%20STEPBible.org%20CC-BY.txt`,
        bytes: 15_938_967,
        sha256: "122040eeeaeba50d6abbf67b39cacaff687211bda69b080e5d53927c830d9968",
      },
    ],
  },
];

/** O dicionário vem junto com o texto grego: um não serve sem o outro. */
export const GREEK_LEXICON = {
  key: "step-tbesg",
  title: "Léxico grego breve (TBESG)",
  author: "Abbott-Smith, editado pelo STEPBible",
} as const;

export function getCatalogItem(key: string): CatalogItem {
  const item = CATALOG.find((item) => item.key === key);
  if (!item) throw new RangeError(`Obra fora do catálogo: ${key}`);
  return item;
}

/** Se a obra que vem com o app foi instalada de um arquivo anterior. */
export function isOutdated(library: Db, { key, bundled }: CatalogItem): boolean {
  if (!bundled) return false;
  const hash = library.prepare("SELECT hash FROM resources WHERE key = ?").pluck().get(key);
  return hash !== undefined && hash !== bundled.sha256;
}
