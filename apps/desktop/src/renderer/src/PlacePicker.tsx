import { decodeBcv, encodeBcv, lastVerse } from "@scriptorium/core";
import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";
import type { BookContents, Commentary } from "../../shared/api.ts";
import { MAC, moveFocus } from "./keyboard.ts";

export interface Place {
  book: number;
  chapter: number;
}

/** Telas que cobrem a leitura, abaixo do header. */
export type ScreenName = "library" | "notes" | "settings" | "search" | "sermon" | "correct" | "correct-bible";


interface PickerProps {
  contents: BookContents[];
  commentaries: Commentary[];
  /** Abre a introdução que um material faz ao livro. */
  onIntroduction(id: number, at: number): void;
  place: Place;
  /** Os versículos do capítulo aberto, como as traduções na tela os trazem. */
  verses: number[] | undefined;
  selected: number | null;
  onGo(place: Place): void;
  onVerse(bcv: number): void;
}

/**
 * Livro, capítulo e versículo lado a lado. O capítulo abre no texto e a lista continua; o versículo fecha.
 * Fica no fim da tela: antes dela, a área de arrastar a janela engoliria os cliques.
 */
export function PlacePicker({ contents, commentaries, onIntroduction, place, verses, selected, onGo, onVerse }: PickerProps) {
  const root = useRef<HTMLDivElement>(null);
  const [book, setBook] = useState(place.book);
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState<{ book: number; items: { resourceId: number; at: number }[] }>();
  useEffect(() => {
    if (!open) return;
    let current = true;
    // Sem elas, a lista continua servindo.
    window.scriptorium.listIntroductions(book).then((items) => current && setFound({ book, items }), () => {});
    return () => {
      current = false;
    };
  }, [open, book, commentaries]);
  const introductions = found?.book === book ? commentaries.flatMap((work) => { const item = found.items.find(({ resourceId }) => resourceId === work.id); return work.visible && item ? [{ ...work, at: item.at }] : []; }) : [];
  const chapters = contents.find((item) => item.book === book)?.chapters ?? [];
  const here = book === place.book;
  // Em um livro de um capítulo só, não há o que escolher antes do versículo.
  const chapter = here ? place.chapter : chapters.length === 1 ? chapters[0]! : undefined;
  const numbers = chapter === undefined ? [] : (here && verses) || Array.from({ length: lastVerse(book, chapter) }, (_, index) => index + 1);
  const verse = here && selected !== null ? decodeBcv(selected).verse : undefined;

  return (
    <div
      ref={root}
      popover="auto"
      id="chapters"
      data-mac={MAC}
      className="popover picker"
      onBeforeToggle={(event) => {
        setOpen(event.newState === "open");
        if (event.newState === "open") setBook(place.book);
      }}
      onToggle={(event) => {
        if (event.newState !== "open") return;
        const books = root.current!.querySelector<HTMLElement>(".books")!;
        const item = books.querySelector<HTMLElement>('[aria-pressed="true"]');
        if (item) books.scrollTop = item.offsetTop - books.clientHeight / 2;
        root.current!.querySelector<HTMLElement>('.chapters [tabindex="0"]')?.focus();
      }}
    >
      <Books contents={contents} book={book} onPick={setBook} />
      <Numbers className="chapters" title="Capítulo" numbers={chapters} range={here ? [place.chapter, place.chapter] : undefined} onPick={(chapter) => onGo({ book, chapter })}>
        {introductions.length > 0 && (
          <div className="introductions">
            <h3>Introdução</h3>
            {introductions.map(({ id, title, author, at }) => (
              <button
                key={id}
                type="button"
                data-move
                tabIndex={-1}
                title={title}
                aria-label={`Introdução de ${author || title}`}
                onClick={() => {
                  root.current!.hidePopover();
                  onIntroduction(id, at);
                }}
              >
                {author && introductions.filter((item) => item.author === author).length === 1 ? author : title}
              </button>
            ))}
          </div>
        )}
      </Numbers>
      <Numbers
        className="verse-list"
        title="Versículo"
        numbers={numbers}
        range={verse === undefined ? undefined : [verse, verse]}
        onPick={(verse) => {
          root.current!.hidePopover();
          onVerse(encodeBcv(book, chapter!, verse));
        }}
      />
    </div>
  );
}

const TESTAMENTS = [
  { name: "Antigo Testamento", has: (book: number) => book < 40 },
  { name: "Novo Testamento", has: (book: number) => book >= 40 },
];

export function Books({ contents, book, onPick }: { contents: BookContents[]; book: number; onPick(book: number): void }) {
  return (
    <div className="books" role="group" aria-label="Livro" onKeyDown={(event) => moveFocus(event)?.click()}>
      {TESTAMENTS.map(({ name, has }) => {
        const books = contents.filter((item) => has(item.book));
        return (
          books.length > 0 && (
            <Fragment key={name}>
              <h3>{name}</h3>
              {books.map((item) => (
                <button key={item.book} type="button" data-move tabIndex={item.book === book ? 0 : -1} aria-pressed={item.book === book} onClick={() => onPick(item.book)}>
                  {item.name}
                </button>
              ))}
            </Fragment>
          )
        );
      })}
    </div>
  );
}

/** range: do primeiro ao último marcado; um só, na leitura. */
export function Numbers({ className, title, numbers, range, onPick, children }: { children?: ReactNode; className: string; title: string; numbers: number[]; range: readonly [number, number] | undefined; onPick(number: number): void }) {
  const first = range && numbers.includes(range[0]) ? range[0] : numbers[0];
  return (
    <div className={className} role="group" aria-label={title} onKeyDown={(event) => moveFocus(event)}>
      <h3>{title}</h3>
      {numbers.length === 0 && <p>Escolha antes o capítulo.</p>}
      <div className="numbers">
        {numbers.map((number) => (
          <button key={number} type="button" data-move tabIndex={number === first ? 0 : -1} aria-current={range && number >= range[0] && number <= range[1] ? "true" : undefined} aria-label={`${title} ${number}`} onClick={() => onPick(number)}>
            {number}
          </button>
        ))}
      </div>
      {children}
    </div>
  );
}
