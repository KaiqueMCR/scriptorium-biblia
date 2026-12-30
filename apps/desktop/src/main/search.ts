import { chapterRange, decodeBcv, excerpt, findMatches, formatReference, parseQuery, parseReference, type SearchQuery, toMatchExpression } from "@scriptorium/core";
import { type BookCount, countComments, countVerses, type Db, getChapter, getWorkBlocks, listAnnotations, listHighlights, listResources, listWorkPlaces, searchComments, searchVerses } from "@scriptorium/db";
import type { AnnotatedPassage, AnnotatedVerse, SearchHit, SearchOptions, SearchResults, SearchScope, SearchSection } from "../shared/api.ts";

const labelOf = (bcv: number) => formatReference({ refStart: bcv, refEnd: bcv });

function cut(text: string, query: SearchQuery): Pick<SearchHit, "text" | "ranges"> {
  return excerpt(text, findMatches(text, query) ?? []);
}

const booksOf = (scope: SearchScope) => (scope === null ? { first: 0, last: 66 } : scope === "old" ? { first: 1, last: 39 } : scope === "new" ? { first: 40, last: 66 } : { first: scope, last: scope });
const sum = (books: readonly BookCount[]) => books.reduce((total, book) => total + book.total, 0);

/** hidden: comentários que a pessoa desligou do estudo. */
export function search(library: Db, user: Db, text: string, hidden: readonly number[], { section: wanted, scope, exact, limit, bibles: reading }: SearchOptions): SearchResults {
  const works = new Map(listResources(library).map((work) => [work.id, work]));
  const source = (id: number) => ({ source: works.get(id)!.title, language: works.get(id)!.language });

  const passage = parseReference(text);
  let reference: SearchResults["reference"] = null;
  if (passage) {
    const { book, chapter, verse } = decodeBcv(passage.refStart);
    const bibles = [...works.values()].flatMap(({ id, kind }) => (kind === "bible" ? [id] : []));
    const start = chapterRange(book, chapter || 1).start + verse;
    const verses = getChapter(library, bibles, book, chapter || 1).map(({ bcv }) => bcv);
    // Um capítulo abre no começo; um versículo precisa existir.
    const bcv = verse ? verses.find((item) => item === start) : verses.length > 0 ? Math.min(...verses) : undefined;
    reference = { label: formatReference(passage), bcv: bcv ?? null };
  }

  const query = parseQuery(text, exact);
  if (!query) return { reference, found: null };
  const match = toMatchExpression(query);
  const written = [
    ...listAnnotations(user).map(({ bcv, note }) => ({ refStart: bcv, refEnd: bcv, note })),
    ...listHighlights(user),
  ].filter(({ note }) => note && findMatches(note, query)).sort((a, b) => a.refStart - b.refStart);
  const bookOf = (bcv: number) => decodeBcv(bcv).book;
  const counts: Record<SearchSection, BookCount[]> = {
    verses: countVerses(library, match),
    comments: countComments(library, match, hidden),
    notes: [...Map.groupBy(written, ({ refStart }) => bookOf(refStart))].map(([book, { length }]) => ({ book, total: length })),
  };
  const totals = { verses: sum(counts.verses), comments: sum(counts.comments), notes: sum(counts.notes) };
  const section = totals[wanted] > 0 ? wanted : ((["verses", "comments", "notes"] as const).find((item) => totals[item] > 0) ?? wanted);
  const { first, last } = booksOf(scope);
  const inside = (book: number) => book >= first && book <= last;
  const total = sum(counts[section].filter(({ book }) => inside(book)));

  const listed = {
    verses: () => {
      const rank = (id: number) => (reading.includes(id) ? reading.indexOf(id) : reading.length);
      return [...Map.groupBy(searchVerses(library, match, { first, last, limit }), ({ bcv }) => bcv)].map(([bcv, items]): SearchHit => {
        const [main, ...others] = items.toSorted((a, b) => rank(a.resourceId) - rank(b.resourceId)).map((item) => ({ ...source(item.resourceId), ...cut(item.text, query) }));
        return { bcv, label: labelOf(bcv), ...main!, others };
      });
    },
    comments: () => {
      const near = passage && decodeBcv(passage.refStart).chapter > 0 ? passage : undefined;
      // Buscar "Mateus 1" leva primeiro aonde cada material fala dele, mesmo que ali não esteja escrito "Mateus".
      const places = near && inside(bookOf(near.refStart)) && total > 0 ? listWorkPlaces(library, near.refStart, hidden).filter(({ speaks }) => speaks === "about") : [];
      const own = places.map(({ resourceId, places: [place] }) => ({ ...place!, resourceId, target: reference?.bcv ?? null, text: getWorkBlocks(library, resourceId, place!.at, 1)[0]!.text }));
      const others = searchComments(library, match, hidden, { first, last, limit }, near)
        .filter(({ resourceId, at }) => !own.some((item) => item.resourceId === resourceId && item.at === at));
      return [...own, ...others].slice(0, limit).map(({ resourceId, at, refStart, refEnd, target, text }): SearchHit => ({
        bcv: target, place: { id: resourceId, at }, label: refStart === null || refEnd === null ? "" : formatReference({ refStart, refEnd }), ...source(resourceId), ...cut(text, query), others: [],
      }));
    },
    notes: () => written.filter(({ refStart }) => inside(bookOf(refStart))).slice(0, limit).map(({ note, ...place }): SearchHit => ({ bcv: place.refStart, label: formatReference(place), source: "", language: "", ...cut(note, query), others: [] })),
  };
  return { reference, found: { totals, section, books: counts[section], total, hits: listed[section]() } };
}

/** bibleId: onde ler os versículos sem grifo. */
export function listAnnotated(library: Db, user: Db, bibleId: number): AnnotatedVerse[] {
  const works = listResources(library);
  const chapters = new Map<string, { bcv: number; sourceBcv: number; text: string }[]>();
  const versesOf = (id: number, from: number, to: number) => {
    const { book, chapter } = decodeBcv(from);
    const key = `${id} ${book} ${chapter}`;
    if (!chapters.has(key)) chapters.set(key, getChapter(library, [id], book, chapter).map(({ bcv, sourceBcv, text }) => ({ bcv, sourceBcv, text })));
    const found = chapters.get(key)!.filter(({ bcv }) => bcv >= from && bcv <= to);
    // Um texto que une versículos vem uma vez para cada um.
    return found.filter(({ sourceBcv }, i) => found.findIndex((item) => item.sourceBcv === sourceBcv) === i).map(({ bcv, text }) => ({ bcv, text }));
  };
  const annotations = new Map(listAnnotations(user).map((item) => [item.bcv, item]));
  const highlights = Map.groupBy(listHighlights(user), ({ refStart }) => refStart);
  return [...new Set([...annotations.keys(), ...highlights.keys()])]
    .sort((a, b) => a - b)
    .map((bcv) => {
      const { marked = false, note = "" } = annotations.get(bcv) ?? {};
      const byWork = Map.groupBy(highlights.get(bcv) ?? [], ({ work }) => work);
      const reading = works.find(({ id }) => id === bibleId)?.key;
      const keys = byWork.size > 0 ? [...byWork.keys()] : reading ? [reading] : [];
      let last = bcv;
      const passages = keys.map((key): AnnotatedPassage => {
        const own = byWork.get(key) ?? [];
        const end = Math.max(bcv, ...own.map(({ refEnd }) => refEnd));
        last = Math.max(last, end);
        const work = works.find((item) => item.key === key);
        return { work: key, title: work?.title ?? "", language: work?.language ?? "", verses: work ? versesOf(work.id, bcv, end) : [], ids: own.map(({ id }) => id) };
      });
      return { bcv, label: formatReference({ refStart: bcv, refEnd: last }), marked, note, passages };
    });
}
