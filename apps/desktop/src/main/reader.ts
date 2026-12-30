import { baseStrong, decodeBcv, describeMorph, getBook, needsDetails, readSenses } from "@scriptorium/core";
import { type Db, getChapter, getLexicon, getSetting, getWords, hasNumberedBible, listAnnotations, listChapters, listCommentaries, listHighlights, listRenderings, listResources, listStudies, notesKey, setSetting } from "@scriptorium/db";
import { OWN_BIBLE, OWN_DICTIONARY } from "@scriptorium/importer/catalog";
import { pdfOf } from "./originals.ts";
import { bundledToInstall, isBundled, readCatalog, readDictionary, readOwnBibles } from "./catalog.ts";
import { findOriginal } from "./strong-words.ts";
import type { BookContents, Commentary, Startup, StrongSummary, StudyEntry, StudyText } from "../shared/api.ts";
import { type Appearance, parseColor, parseSession, parseTextSize, parseTheme, parseZoom } from "../shared/session.ts";

export function readAppearance(user: Db): Appearance {
  return {
    theme: parseTheme(getSetting(user, "theme")),
    color: parseColor(getSetting(user, "color")),
    zoom: parseZoom(getSetting(user, "zoom")),
    bibleSize: parseTextSize(getSetting(user, "bibleSize")),
    commentSize: parseTextSize(getSetting(user, "commentSize")),
    preachSize: parseTextSize(getSetting(user, "preachSize")),
    noteSigns: getSetting(user, "noteSigns") !== false,
  };
}

export function readStartup(library: Db, user: Db): Startup {
  const contents: BookContents[] = [];
  for (const { book, chapter } of listChapters(library)) {
    const last = contents.at(-1);
    if (last?.book === book) last.chapters.push(chapter);
    else contents.push({ book, name: getBook(book).name, chapters: [chapter] });
  }
  return {
    catalog: readCatalog(library),
    toInstall: bundledToInstall(library, user),
    ownBibles: readOwnBibles(library),
    dictionary: readDictionary(library),
    numbered: hasNumberedBible(library),
    bibles: listResources(library)
      .filter(({ kind }) => kind === "bible")
      .map(({ id, key, title, language }) => ({ id, key: key ?? `#${id}`, title, language })),
    contents,
    commentaries: readCommentaries(library, user),
    annotations: listAnnotations(user),
    highlights: listHighlights(user),
    studies: listStudies(user),
    // Comentários, Bíblias e o dicionário importados são arquivos da própria pessoa.
    credits: listResources(library).flatMap(({ key, kind, title, license, attribution }) => (kind === "commentary" || key === OWN_DICTIONARY || key?.startsWith(OWN_BIBLE) ? [] : [{ title, license, attribution }])),
    session: parseSession(getSetting(user, "session")),
    appearance: readAppearance(user),
  };
}

/** Guardado pela chave, que sobrevive a uma reimportação. Obra nova aparece sem precisar ligar. */
const HIDDEN = "hiddenCommentaries";

function readHidden(user: Db): string[] {
  const keys = getSetting(user, HIDDEN);
  return Array.isArray(keys) ? keys.filter((key) => typeof key === "string") : [];
}

export function readCommentaries(library: Db, user: Db): Commentary[] {
  const hidden = new Set(readHidden(user));
  const covers = new Set(user.prepare("SELECT work FROM own_covers").pluck().all());
  return listCommentaries(library).map((work) => {
    const pdf = pdfOf(library, work.key);
    return { ...work, visible: !hidden.has(work.key), ownCover: covers.has(work.key), ofBible: work.key.startsWith(notesKey("")), pdf: pdf ? (pdf.kept ? "kept" : "missing") : null };
  });
}

export function showCommentaries(user: Db, keys: readonly string[], visible: boolean): void {
  const others = readHidden(user).filter((key) => !keys.includes(key));
  setSetting(user, HIDDEN, visible ? others : [...others, ...keys]);
}

/** As palavras de um versículo, com o verbete de cada uma: as de uma Bíblia com números Strong, se houver, e as do texto original. */
export function readStudy(library: Db, bcv: number, bibleId = 0): StudyText[] {
  const resources = new Map(listResources(library).map((resource) => [resource.id, resource]));
  const dictionary = [...resources.values()].find(({ key }) => key === OWN_DICTIONARY);
  const texts = new Map<number, StudyText>();
  let position = -1;
  for (const word of getWords(library, bcv)) {
    let text = texts.get(word.resourceId);
    if (!text) {
      const { title, language } = resources.get(word.resourceId)!;
      text = { title, language, words: [] };
      texts.set(word.resourceId, text);
      position = -1;
    }
    if (word.position !== position) text.words.push({ word: word.word, translit: word.translit, entries: [] });
    position = word.position;
    if (!word.strongId) continue;
    const own = dictionary && getLexicon(library, baseStrong(word.strongId)).find(({ resourceId }) => resourceId === dictionary.id);
    const translation = own ? { source: dictionary!.title, language: dictionary!.language, senses: readSenses(own.fullDef) } : null;
    const analysis = describeMorph(word.morph);
    const { entries } = text.words.at(-1)!;
    for (const entry of getLexicon(library, word.strongId)) {
      if (entry.resourceId === dictionary?.id) continue;
      const source = resources.get(entry.resourceId)!;
      entries.push({
        strongId: entry.strongId,
        lemma: entry.lemma,
        translit: entry.translit,
        analysis,
        definition: entry.shortDef,
        source: source.title,
        language: source.language,
        translation,
      });
    }
    if (own && !entries.some(({ strongId }) => strongId === word.strongId)) {
      entries.push({ strongId: word.strongId, lemma: word.lemma, translit: own.translit, analysis, definition: "", source: "", language: "", translation });
    }
  }
  const originals = [...texts.values()];
  const numbered = readNumbered(library, bcv, bibleId, originals);
  return numbered ? [numbered, ...originals] : originals;
}

const languageOf = (strongId: string) => (strongId.startsWith("H") ? "hbo" : "grc");

/** O verbete da pessoa e, sem ele, o do léxico instalado. */
function explain(library: Db, strongId: string) {
  const resources = new Map(listResources(library).map((resource) => [resource.id, resource]));
  const rows = getLexicon(library, strongId).map((row) => ({ ...row, work: resources.get(row.resourceId)! }));
  const own = rows.find(({ work }) => work.key === OWN_DICTIONARY);
  return { own, other: rows.find((row) => row !== own) };
}

/** A Bíblia em leitura, se traz os números neste versículo; senão, a primeira que os traz. */
function readNumbered(library: Db, bcv: number, bibleId: number, originals: readonly StudyText[]): StudyText | undefined {
  const { book, chapter } = decodeBcv(bcv);
  const bibles = listResources(library).filter(({ kind }) => kind === "bible");
  for (const bible of bibles.sort((a, b) => Number(b.id === bibleId) - Number(a.id === bibleId))) {
    const verses = getChapter(library, [bible.id], book, chapter).filter((verse) => verse.bcv === bcv && verse.words);
    if (verses.length === 0) continue;
    const words = verses.flatMap(({ text, words }) =>
      words!.map(({ start, end, strongIds }) => ({
        word: text.slice(start, end),
        translit: "",
        entries: strongIds.map((strongId): StudyEntry => {
          const { own, other } = explain(library, strongId);
          const original = findOriginal(strongId);
          // O texto grego, se instalado, diz a forma exata: é o mesmo número no mesmo versículo.
          const exact = originals.flatMap(({ words }) => words).flatMap(({ word, entries }) => entries.map((entry) => ({ word, entry }))).find(({ entry }) => baseStrong(entry.strongId) === strongId);
          const source = exact?.entry ?? { definition: other?.shortDef ?? "", source: other?.work.title ?? "", language: other?.work.language ?? "" };
          return {
            strongId,
            lemma: original?.lemma ?? other?.lemma ?? "",
            translit: original?.translit || own?.translit || other?.translit || "",
            analysis: exact?.entry.analysis ?? "",
            ...(exact && { form: exact.word }),
            definition: source.definition,
            source: source.source,
            language: source.language,
            translation: own ? { source: own.work.title, language: own.work.language, senses: readSenses(own.fullDef) } : null,
          };
        }),
      })),
    );
    return { title: bible.title, language: bible.language, numberedId: bible.id, experimental: isBundled(bible.key ?? ""), words };
  }
  return undefined;
}

export function describeStrong(library: Db, strongId: string, numberedId: number): StrongSummary {
  const { own, other } = explain(library, strongId);
  const original = findOriginal(strongId);
  const sense = own && readSenses(own.fullDef)[0];
  // "Com respeito às pessoas" sozinho não explica: vale o primeiro detalhe.
  const meaning = sense && ((needsDetails(sense) && sense.details[0]?.text) || sense.text);
  const renderings = listRenderings(library, strongId, numberedId);
  return {
    lemma: original?.lemma ?? other?.lemma ?? "",
    translit: original?.translit || own?.translit || other?.translit || "",
    language: languageOf(strongId),
    meaning: meaning ? { text: meaning, language: own.work.language } : other?.shortDef ? { text: other.shortDef, language: other.work.language } : null,
    total: renderings.reduce((sum, { total }) => sum + total, 0),
    renderings,
  };
}
