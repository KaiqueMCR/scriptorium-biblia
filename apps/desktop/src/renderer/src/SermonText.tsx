import { chapterRange, decodeBcv, encodeBcv, formatReference, getBook, type Passage } from "@scriptorium/core";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Bible } from "../../shared/api.ts";
import type { Citation, OriginalWord } from "./draft.ts";
import { Icon } from "./icons.tsx";
import { PassagePicker } from "./PassagePicker.tsx";
import { type Row, toRows } from "./rows.ts";

/** O que o estudo precisa saber quando está ao lado de um sermão. */
export interface SermonStudy {
  /** A passagem do sermão. */
  base: Passage | null;
  /** A que está na tela: a do sermão ou outra que a pessoa foi consultar. */
  shown: Passage | null;
  /** Null enquanto a pessoa não escolheu um versículo. */
  verse: number | null;
  bible: Bible;
  onBible(bible: Bible): void;
  onShow(passage: Passage): void;
  onVerse(bcv: number): void;
  onCite(source: Citation | OriginalWord): void;
}

/** Além disso, um livro inteiro demoraria a abrir e ninguém o leria aqui. */
const MOST = 5;

function chaptersOf({ refStart, refEnd }: Passage): number[] {
  const from = decodeBcv(refStart), to = decodeBcv(refEnd);
  const first = Math.max(1, from.chapter);
  // O livro inteiro: do capítulo 0 ao último.
  const last = Math.min(to.chapter === 0 ? 1 : to.chapter, getBook(from.book).chapters);
  return Array.from({ length: last - first + 1 }, (_, index) => first + index);
}

/** O primeiro versículo da passagem: é dele que as outras abas falam até a pessoa escolher. */
export function firstVerse({ refStart }: Passage): number {
  const { book, chapter, verse } = decodeBcv(refStart);
  return encodeBcv(book, Math.max(1, chapter), Math.max(1, verse));
}

export const chapterOf = (bcv: number): Passage => {
  const { book, chapter } = decodeBcv(bcv);
  const { start, end } = chapterRange(book, chapter);
  return { refStart: start, refEnd: end };
};

const same = (a: Passage | null, b: Passage | null) => a?.refStart === b?.refStart && a?.refEnd === b?.refEnd;

export function SermonText({ bibles, base, shown, verse, bible, onBible, onShow, onVerse, onCite }: SermonStudy & { bibles: Bible[] }) {
  const root = useRef<HTMLDivElement>(null);
  const [found, setFound] = useState<{ passage: Passage; bible: Bible; rows: Row[] }>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!shown) return;
    let current = true;
    setFailed(false);
    const { book } = decodeBcv(shown.refStart);
    Promise.all(chaptersOf(shown).slice(0, MOST).map((chapter) => window.scriptorium.getChapter([bible.id], book, chapter))).then(
      (chapters) => current && setFound({ passage: shown, bible, rows: toRows(chapters.flat(), [bible.id]).filter(({ bcv }) => bcv >= shown.refStart && bcv <= Math.max(shown.refEnd, firstVerse(shown))) }),
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [shown, bible]);
  // Quem veio de uma citação ou de um link cai no versículo.
  useLayoutEffect(() => {
    root.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest" });
  }, [found, verse]);

  if (!shown) {
    return (
      <div className="sermon-text">
        <p>Escolha a passagem do sermão, embaixo do título, para ler o texto aqui.</p>
      </div>
    );
  }
  const chapters = chaptersOf(shown);
  return (
    <div className="sermon-text" ref={root}>
      <div className="sermon-text-head">
        {bibles.length > 1 ? (
          <span className="select">
            <select aria-label="Tradução" value={bible.key} onChange={(event) => onBible(bibles.find(({ key }) => key === event.target.value)!)}>
              {bibles.map(({ key, title }) => (
                <option key={key} value={key}>
                  {title}
                </option>
              ))}
            </select>
            <Icon name="down" />
          </span>
        ) : (
          <span className="source">{bible.title}</span>
        )}
        <PassagePicker label="Ler outra passagem" className="link" passage={shown} verb="Ler" onPick={onShow}>
          Outra passagem
        </PassagePicker>
        {base && !same(base, shown) && (
          <button type="button" className="link" onClick={() => onShow(base)}>
            Voltar a {formatReference(base)}
          </button>
        )}
      </div>
      {failed && <p role="alert">Não foi possível ler esta passagem. Tente de novo.</p>}
      {found?.rows.length === 0 && <p>{found.bible.title} não tem esta passagem.</p>}
      <ol lang={bible.language}>
        {found?.rows.map(({ bcv, verse: number, cells }, i) => {
          const { chapter } = decodeBcv(bcv);
          const text = cells[0]?.text;
          if (!text) return null;
          const chosen = bcv === verse;
          return (
            <li key={bcv} aria-current={chosen}>
              {chapters.length > 1 && (i === 0 || decodeBcv(found.rows[i - 1]!.bcv).chapter !== chapter) && <h3>Capítulo {chapter}</h3>}
              <div>
                <button type="button" value={bcv} aria-label={number === 0 ? "Título" : `Versículo ${number}`} aria-pressed={chosen} onClick={() => onVerse(bcv)}>
                  {number || ""}
                </button>
                <p data-verse={bcv} onClick={() => getSelection()?.isCollapsed !== false && onVerse(bcv)}>
                  {text}
                </p>
                {chosen && (
                  <button type="button" className="outlined cite" onClick={() => onCite({ kind: "bible", text, work: found.bible.key, title: found.bible.title, author: "", refStart: bcv, refEnd: bcv })}>
                    Citar no sermão
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {chapters.length > MOST && <p className="source">Aqui estão os {MOST} primeiros capítulos. Para os outros, use “Outra passagem”.</p>}
    </div>
  );
}
