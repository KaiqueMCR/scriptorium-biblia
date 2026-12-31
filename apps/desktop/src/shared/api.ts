import type { Sense, TextRange } from "@scriptorium/core";
import type { Annotation, AnnotationCount, BookCount, ChapterVerse, CommentaryInfo, Highlight, Occurrence, ReadingChange, Rendering, SavedStudy, Sermon, SermonInfo, WorkBlock, WorkIndex, WorkPlaces, WorkReading, WorkSample, WordUse, VerseText } from "@scriptorium/db";
import type { BibleCheck, BibleChoice, DictionaryCheck, ImportSummary } from "@scriptorium/importer";
import type { Appearance, Color, Session, Theme } from "./session.ts";

/** Contrato entre a interface e o processo principal. */
export interface Bible {
  id: number;
  /** Estável entre reimportações, ao contrário do id. */
  key: string;
  title: string;
  language: string;
}

export interface BookContents {
  book: number;
  name: string;
  chapters: number[];
}

/** Crédito de uma obra que acompanha o app. */
export interface Credit {
  title: string;
  license: string;
  attribution: string;
}

/** Uma Bíblia que a pessoa trouxe. */
export interface OwnBible {
  key: string;
  title: string;
  language: string;
  books: number;
  /** Onde começar a ler nela. */
  start: { book: number; chapter: number };
}

/** O dicionário Strong que a pessoa trouxe; só existe um. */
export interface OwnDictionary {
  key: string;
  title: string;
}

/** Um texto do catálogo: já instalado ou a um clique. */
export interface CatalogWork {
  key: string;
  kind: "bible" | "original";
  title: string;
  about: string;
  /** João 3:16 nesta tradução; vazio nos originais. */
  sample: string;
  language: string;
  license: string;
  /** Zero no que já vem com o app. */
  bytes: number;
  bundled: boolean;
  /** partial: a biblioteca tem só alguns livros. */
  status: "available" | "partial" | "installed";
}

export type InstallOutcome = "installed" | "cancelled" | { message: string };

export interface InstallProgress {
  key: string;
  /** De 0 a 1, do primeiro byte ao texto pronto para ler. */
  fraction: number;
}

export interface Startup {
  catalog: CatalogWork[];
  /** A Bíblia que vem com o app, se ainda falta pô-la na biblioteca. */
  toInstall: string | null;
  ownBibles: OwnBible[];
  dictionary: OwnDictionary | null;
  /** Se alguma Bíblia traz números Strong: com eles, o dicionário não depende do texto grego. */
  numbered: boolean;
  bibles: Bible[];
  contents: BookContents[];
  commentaries: Commentary[];
  annotations: Annotation[];
  highlights: Highlight[];
  studies: SavedStudy[];
  credits: Credit[];
  session: Session | null;
  appearance: Appearance;
}

export interface StudyEntry {
  strongId: string;
  lemma: string;
  translit: string;
  /** "substantivo feminino, acusativo singular"; vazio se o texto não diz. */
  analysis: string;
  /** A forma exata no versículo, quando a palavra veio de uma Bíblia com números e o texto grego também está instalado. */
  form?: string;
  definition: string;
  source: string;
  language: string;
  /** O verbete no dicionário que a pessoa trouxe. */
  translation: { source: string; language: string; senses: Sense[] } | null;
}

export interface StudyWord {
  word: string;
  /** Como se lê, na forma deste versículo; vazio se o texto não diz. */
  translit: string;
  /** Uma palavra pode juntar mais de um código Strong. */
  entries: StudyEntry[];
}

/** O que se sabe de um número Strong a partir de uma Bíblia que os traz. */
export interface StrongSummary {
  lemma: string;
  translit: string;
  language: string;
  /** Curto, do dicionário da pessoa ou do léxico instalado; null se nenhum explica. */
  meaning: { text: string; language: string } | null;
  total: number;
  renderings: Rendering[];
}

export interface StudyText {
  title: string;
  language: string;
  /** A Bíblia de onde vêm as palavras, se não é o texto original. */
  numberedId?: number;
  /** Os números foram postos com ajuda de IA e ainda não foram revisados por pessoas. */
  experimental?: boolean;
  words: StudyWord[];
}

export interface Commentary extends CommentaryInfo {
  /** Se aparece no estudo. */
  visible: boolean;
  /** As notas de uma Bíblia da pessoa: entram e saem com ela. */
  ofBible: boolean;
  /** Se a capa é uma imagem que a pessoa escolheu. */
  ownCover: boolean;
  /** O PDF de onde ele veio, para pôr ao lado da correção: guardado, ou não. Null se veio de outro formato. */
  pdf: "kept" | "missing" | null;
}

/** O que a pessoa muda na leitura: parágrafos seguidos que dão lugar a outros, ou o trecho de que um deles fala. */
export type CorrectionChange =
  | { at: number; count: number; blocks: CorrectedBlock[] }
  /** follow: os parágrafos seguintes do mesmo trecho vão junto. */
  | { at: number; passage: { refStart: number; refEnd: number } | null; follow: boolean };
export type CorrectedBlock = Pick<WorkBlock, "text" | "refStart" | "refEnd" | "kind" | "level">;

export interface Corrections {
  count: number;
  /** As que não acharam mais o trecho, porque o arquivo mudou. */
  missed: number;
  /** Os parágrafos corrigidos, nas posições de agora. */
  places: number[];
  /** Onde estava a correção desfeita. */
  undone?: number;
}

/** Um capítulo de uma Bíblia, para corrigir. Os endereços são os da própria Bíblia. */
export interface BibleChapter {
  /** O versículo pedido, no endereço dela. */
  at: number;
  /** answers: por quantos versículos o texto responde; 0 ou 1 quando é só pelo dele. */
  verses: { bcv: number; text: string; answers: number }[];
  corrected: number[];
  count: number;
  /** As que não acharam mais o versículo, porque o arquivo mudou. */
  missed: number;
}

export type ImportKind = "material" | "bible";

/** A mensagem de falha explica o que fazer e vai direto para a tela. Com ref, o arquivo parece outra coisa e espera a resposta da pessoa. */
export type ImportOutcome = { file: string } & ({ summary: ImportSummary } | { ref: string; looksLike: "bible" | "dictionary" } | { message: string });

/** O que foi lido de uma Bíblia ou de um dicionário, ainda sem gravar. Só com ref, o arquivo não traz versículos numerados e talvez seja um material. */
export type BibleReview = { file: string } & ({ ref: string; check?: BibleCheck; dictionary?: DictionaryCheck } | { message: string });

/** notes conta as notas da Bíblia, que ficam em Materiais; um dicionário não as tem. */
export type BibleAdded = { title: string; replaced: boolean; notes?: number } | { message: string };

export type SermonFormat = "docx" | "pdf";
/** A mensagem de falha vai direto para a tela. */
export type SermonExported = { file: string } | { message: string };

/** A mensagem de falha vai direto para a tela. */
export type BackupSaved = { at: number; count: AnnotationCount } | { message: string };

/** O que há na cópia escolhida e o que há aqui, ainda sem mudar nada. */
export type BackupReview = { at: number; copy: AnnotationCount; here: AnnotationCount } | { message: string };

export interface Restored {
  annotations: Annotation[];
  highlights: Highlight[];
  studies: SavedStudy[];
  /** Grifos da cópia em Bíblias que não estão na biblioteca. */
  away: number;
}

export interface ImportReport {
  outcomes: ImportOutcome[];
  cancelled: boolean;
  /** Os arquivos que não puderam ser lidos, para tentar de novo só eles. */
  retry?: { ref: string; count: number };
  commentaries: Commentary[];
}

/** O que está sendo importado agora. */
export interface ImportProgress {
  file: string;
  /** Posição do arquivo entre os escolhidos, a partir de 1. */
  index: number;
  total: number;
  /** De 0 a 1, neste arquivo. */
  fraction: number;
}

export interface WorkBook {
  book: number;
  chapters: number[];
}

export type { WorkPlaces };

/** Um texto e onde a busca aparece nele. */
export interface FoundText {
  /** Obra de onde vem; vazio nas notas. */
  source: string;
  language: string;
  text: string;
  ranges: TextRange[];
}

export interface SearchHit extends FoundText {
  /** Versículo que o resultado abre; null se um material não diz de que texto fala. */
  bcv: number | null;
  /** O parágrafo do material em que a busca aparece. */
  place?: { id: number; at: number };
  /** Ex.: "Romanos 8:28". */
  label: string;
  /** O mesmo versículo nas outras traduções em que a busca aparece. */
  others: FoundText[];
}

export type SearchSection = "verses" | "comments" | "notes";
/** Um livro, um testamento ou, com null, tudo. O livro 0 junta o que não fala de um texto da Bíblia. */
export type SearchScope = number | "old" | "new" | null;

export interface SearchOptions {
  /** O que listar. Se não há nada ali, vem a primeira que tiver. */
  section: SearchSection;
  scope: SearchScope;
  /** Só a palavra inteira: "graça" sem "graças". */
  exact: boolean;
  limit: number;
  /** Bíblias em leitura: o texto delas vem antes do das outras. */
  bibles: number[];
}

export interface SearchResults {
  /** A busca era um endereço, como "rm 8 28". bcv é null se a biblioteca não o tem. */
  reference: { label: string; bcv: number | null } | null;
  /** Null quando o texto é curto demais para buscar. */
  found: {
    /** De toda a Bíblia, sem o filtro de livro. */
    totals: Record<SearchSection, number>;
    /** A seção que veio em books e hits. */
    section: SearchSection;
    books: BookCount[];
    /** Quantos há no livro ou testamento pedido; hits traz só os primeiros. */
    total: number;
    hits: SearchHit[];
  } | null;
}

/** Um versículo com algo da pessoa: marca, nota ou grifos que começam nele. */
export interface AnnotatedVerse {
  bcv: number;
  label: string;
  marked: boolean;
  /** Nota do versículo. */
  note: string;
  /** Um por tradução grifada; sem grifos, só a tradução em leitura. */
  passages: AnnotatedPassage[];
}

export interface AnnotatedPassage {
  /** Chave da tradução. */
  work: string;
  /** Vazio se a tradução saiu da biblioteca. */
  title: string;
  language: string;
  /** Do primeiro ao último versículo grifado. */
  verses: { bcv: number; text: string }[];
  /** Grifos que começam aqui. */
  ids: string[];
}

export interface RelatedPassage {
  refStart: number;
  refEnd: number;
  text: string;
}

export interface ScriptoriumApi {
  open(): Promise<Startup>;
  getChapter(bibleIds: number[], book: number, chapter: number): Promise<ChapterVerse[]>;
  /** bibleId: a Bíblia em leitura, preferida se traz os números Strong. */
  getStudy(bcv: number, bibleId: number): Promise<StudyText[]>;
  getStrong(strongId: string, numberedId: number): Promise<StrongSummary>;
  /** Versículos do livro com a palavra, no texto de uma das Bíblias. */
  getOccurrences(strongId: string, book: number, bibleId: number, numberedId?: number): Promise<Occurrence[]>;
  /** Cada vez que a palavra aparece na Bíblia inteira: numa que traz os números ou, sem numberedId, no texto original. */
  listWordUses(strongId: string, numberedId?: number): Promise<WordUse[]>;
  /** Onde cada material ligado fala de um versículo ou, com o versículo 0, de um capítulo. also: um desligado que está aberto mesmo assim. */
  listPlaces(address: number, also?: number): Promise<WorkPlaces[]>;
  /** Um pedaço do material, na ordem do autor, a partir de uma posição. */
  getWorkBlocks(id: number, from: number, count: number): Promise<WorkBlock[]>;
  /** Outras passagens da Bíblia ligadas ao versículo, das mais votadas às menos, no texto de uma das Bíblias. */
  listRelated(bcv: number, bibleId: number): Promise<RelatedPassage[]>;
  /** Livros e capítulos de que um material trata; o capítulo 0 é a introdução. */
  getWorkContents(id: number): Promise<WorkBook[]>;
  /** Um pedaço do material, para conferir a importação. */
  getWorkSample(id: number): Promise<WorkSample | undefined>;
  /** Os materiais que têm uma introdução ao livro, e onde. */
  listIntroductions(book: number): Promise<{ resourceId: number; at: number }[]>;
  /** Os livros de que um material fala e, quando a leitura é segura, onde começa cada capítulo. */
  getWorkIndex(id: number): Promise<WorkIndex>;
  /** A capa que a pessoa escolheu ou a que veio no arquivo, como endereço de imagem; null se não há nenhuma. original: só a do arquivo. */
  getCover(id: number, original?: boolean): Promise<string | null>;
  /** Null volta à capa do arquivo. */
  setCover(id: number, image: Uint8Array | null): Promise<Commentary[]>;
  /** common: o endereço é o da leitura, igual em todas as traduções. */
  getBibleChapter(id: number, bcv: number, common: boolean): Promise<BibleChapter>;
  /** Troca estes versículos por aqueles. Se um endereço já está ocupado, nada muda, e ele é devolvido. */
  correctVerses(id: number, from: number[], to: VerseText[]): Promise<{ taken: number } | null>;
  /** Desfaz a última correção ou, com um endereço, as que mexeram naquele versículo. Devolve onde foi. */
  undoVerses(id: number, bcv?: number): Promise<number | null>;
  getCorrections(id: number): Promise<Corrections>;
  correctWork(id: number, change: CorrectionChange): Promise<Corrections>;
  /** Desfaz a última correção do material. */
  undoCorrection(id: number): Promise<Corrections>;
  /** O tamanho do PDF original, em bytes; null se ele não está mais guardado. */
  getOriginalSize(id: number): Promise<number | null>;
  /** Um pedaço do PDF original: um arquivo de centenas de MB não precisa vir inteiro. */
  readOriginal(id: number, from: number, to: number): Promise<Uint8Array>;
  /** As marcas e os últimos pontos de leitura de um material. */
  readWork(id: number): Promise<WorkReading>;
  /** Devolve a hora do ponto guardado. */
  changeReading(change: ReadingChange): Promise<number | undefined>;
  search(text: string, options: SearchOptions): Promise<SearchResults>;
  /** Tudo que a pessoa anotou, grifou ou marcou, com o texto em uma das Bíblias. */
  listAnnotated(bibleId: number): Promise<AnnotatedVerse[]>;
  /** Uma nota por versículo; vazia, é apagada. */
  saveNote(bcv: number, note: string): Promise<void>;
  setMarked(bcv: number, marked: boolean): Promise<void>;
  /** Cria ou muda um grifo, no lugar dos que ele cobriu. */
  saveHighlight(highlight: Highlight, covered: string[]): Promise<void>;
  removeHighlight(id: string): Promise<void>;
  /** Os sermões, do mudado há menos tempo ao mais antigo. */
  listSermons(): Promise<SermonInfo[]>;
  /** Null se ainda não foi guardado. */
  getSermon(id: string): Promise<Sermon | null>;
  /** Cria ou muda. */
  saveSermon(sermon: Sermon): Promise<void>;
  /** Tela cheia e monitor sempre aceso enquanto se prega; depois, a janela volta a ser como era. */
  setPreaching(on: boolean): Promise<void>;
  removeSermon(id: string): Promise<void>;
  /** Pergunta onde guardar. Null se a pessoa desistiu. */
  exportSermon(id: string, format: SermonFormat): Promise<SermonExported | null>;
  /** Mostra na pasta o último sermão exportado. */
  showExported(): Promise<void>;
  /** Quando a última cópia de segurança foi guardada. */
  getLastBackup(): Promise<number | null>;
  /** Pergunta onde guardar. Null se a pessoa desistiu. */
  saveBackup(): Promise<BackupSaved | null>;
  /** Pergunta qual cópia abrir e a lê, sem mudar nada. */
  reviewBackup(): Promise<BackupReview | null>;
  /** Junta a cópia lida ao que já está aqui. */
  restoreBackup(): Promise<Restored>;
  /** Sem arquivos (os que a pessoa soltou na janela), pergunta quais. Um que falha não impede os outros. Com um ref, importa sem perguntar de novo. */
  importCommentaries(source?: File[] | string): Promise<ImportReport>;
  /** Lê uma Bíblia ou um dicionário para a pessoa conferir. Todos os arquivos formam uma Bíblia só. Null se ela desistiu. */
  reviewBible(source?: File[] | string): Promise<BibleReview | null>;
  /** Grava a Bíblia ou o dicionário conferido. Null se foi cancelada. */
  addBible(ref: string, choice: BibleChoice): Promise<BibleAdded | null>;
  /** Para no arquivo atual; os que já terminaram ficam. */
  cancelImport(): Promise<void>;
  onImportProgress(listener: (progress: ImportProgress) => void): () => void;
  removeCommentary(id: number): Promise<Commentary[]>;
  /** Corrige o título e o autor; importar de novo o arquivo os mantém. */
  renameCommentary(id: number, title: string, author: string): Promise<Commentary[]>;
  showCommentaries(ids: number[], visible: boolean): Promise<Commentary[]>;
  /** O leitor melhorou, e uma obra da pessoa foi lida de novo a partir do arquivo guardado. */
  onReread(listener: (commentaries: Commentary[]) => void): () => void;
  /** O menu do sistema pediu uma importação. */
  onImport(listener: (kind: ImportKind) => void): () => void;
  /** Baixa uma obra do catálogo e a grava inteira; uma falha não muda a biblioteca. */
  installWork(key: string): Promise<InstallOutcome>;
  cancelInstall(): Promise<void>;
  onInstallProgress(listener: (progress: InstallProgress) => void): () => void;
  removeWork(key: string): Promise<void>;
  saveSession(session: Session): Promise<void>;
  /** A lista inteira de estudos guardados. */
  saveStudies(studies: SavedStudy[]): Promise<void>;
  setTheme(theme: Theme): Promise<Appearance>;
  setColor(color: Color): Promise<Appearance>;
  setNoteSigns(shown: boolean): Promise<Appearance>;
  getVersion(): Promise<string>;
  /** Abre no navegador a página de downloads: o app em si não acessa a internet para isso. */
  openDownloads(): Promise<void>;
  /** 1 aumenta, -1 diminui, 0 volta ao normal. */
  stepZoom(direction: 1 | -1 | 0): Promise<Appearance>;
  stepText(text: "bibleSize" | "commentSize" | "preachSize", direction: 1 | -1): Promise<Appearance>;
  /** O menu do sistema pediu as configurações. */
  onOpenSettings(listener: () => void): () => void;
  onAppearance(listener: (appearance: Appearance) => void): () => void;
}

/** Onde saem as versões novas. */
export const DOWNLOADS = "https://github.com/KaiqueMCR/scriptorium-biblia/releases/latest";

export const CHANNELS = {
  open: "reader:open",
  getChapter: "reader:get-chapter",
  getStudy: "reader:get-study",
  getStrong: "reader:get-strong",
  getOccurrences: "reader:get-occurrences",
  listWordUses: "reader:list-word-uses",
  listPlaces: "reader:list-places",
  getWorkBlocks: "reader:get-work-blocks",
  getWorkSample: "reader:get-work-sample",
  listRelated: "reader:list-related",
  listIntroductions: "reader:list-introductions",
  getWorkIndex: "reader:get-work-index",
  getCover: "reader:get-cover",
  setCover: "library:set-cover",
  getBibleChapter: "corrections:get-bible-chapter",
  correctVerses: "corrections:change-verses",
  undoVerses: "corrections:undo-verses",
  getCorrections: "corrections:get",
  correctWork: "corrections:change",
  undoCorrection: "corrections:undo",
  getOriginalSize: "corrections:original-size",
  readOriginal: "corrections:read-original",
  readWork: "reader:read-work",
  changeReading: "reader:change-reading",
  getWorkContents: "reader:get-work-contents",
  search: "reader:search",
  listAnnotated: "notes:list",
  saveNote: "notes:save",
  setMarked: "notes:mark",
  saveHighlight: "notes:highlight",
  removeHighlight: "notes:remove-highlight",
  listSermons: "sermons:list",
  getSermon: "sermons:get",
  saveSermon: "sermons:save",
  setPreaching: "sermons:preaching",
  removeSermon: "sermons:remove",
  getLastBackup: "backup:last",
  exportSermon: "sermons:export",
  showExported: "sermons:show-exported",
  saveBackup: "backup:save",
  reviewBackup: "backup:review",
  restoreBackup: "backup:restore",
  importCommentaries: "library:import",
  reviewBible: "library:review-bible",
  addBible: "library:add-bible",
  cancelImport: "library:cancel-import",
  importProgress: "library:import-progress",
  showCommentaries: "library:show",
  renameCommentary: "library:rename-commentary",
  removeCommentary: "library:remove-commentary",
  importRequested: "library:import-requested",
  reread: "library:reread",
  installWork: "library:install",
  cancelInstall: "library:cancel-install",
  installProgress: "library:install-progress",
  removeWork: "library:remove-work",
  saveSession: "reader:save-session",
  saveStudies: "reader:save-studies",
  setTheme: "app:set-theme",
  setColor: "app:set-color",
  setNoteSigns: "app:set-note-signs",
  getVersion: "app:get-version",
  openDownloads: "app:open-downloads",
  stepZoom: "app:step-zoom",
  stepText: "app:step-text",
  appearance: "app:appearance",
  openSettings: "app:open-settings",
} as const;
