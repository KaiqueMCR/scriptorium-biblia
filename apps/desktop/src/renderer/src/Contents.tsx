import { chapterRange, getBook } from "@scriptorium/core";
import type { WorkIndex } from "@scriptorium/db";
import { useRef, useState } from "react";
import { Icon } from "./icons.tsx";
import { moveFocus } from "./keyboard.ts";

const list = new Intl.ListFormat("pt-BR");

/** O que o material cobre: "Completo, de Gênesis a Apocalipse", "Novo Testamento", "Romanos e Gálatas". */
export function coverageOf({ books, complete }: WorkIndex): string {
  const first = books[0], last = books.at(-1);
  if (first === undefined || last === undefined) return "";
  const range = `e ${getBook(first).name} a ${getBook(last).name}`;
  if (books.length === 66) return complete ? `Completo, d${range}` : `D${range}`;
  if (books.length === 27 && first === 40) return "Novo Testamento";
  if (books.length === 39 && last === 39) return "Antigo Testamento";
  if (books.length <= 3) return list.format(books.map((book) => getBook(book).name));
  return last - first === books.length - 1 ? `D${range}` : `${books.length} livros, d${range}`;
}

interface Props {
  chapters: WorkIndex["chapters"];
  /** De que o parágrafo na tela fala. */
  here: { book: number; chapter: number };
  /** address: o endereço do capítulo, ou o do livro, na introdução. */
  onJump(at: number, address: number): void;
}

/** Os livros e capítulos do material inteiro. */
export function Contents({ chapters, here, onJump }: Props) {
  const menu = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<number>();
  const { book, items } = chapters.find((item) => item.book === picked) ?? chapters.find((item) => item.book === here.book) ?? chapters[0]!;
  const reading = (chapter: number) => (book === here.book && chapter === here.chapter ? "true" : undefined);
  return (
    <>
      <button type="button" className="open-contents" popoverTarget="contents" title="Sumário" aria-label="Sumário">
        <Icon name="list" />
        <span>Sumário</span>
      </button>
      <div
        ref={menu}
        popover="auto"
        id="contents"
        className="popover contents"
        role="dialog"
        aria-label="Sumário"
        data-books={chapters.length > 1}
        onBeforeToggle={(event) => event.newState === "open" && setPicked(undefined)}
        onToggle={(event) => {
          if (event.newState !== "open") return;
          menu.current!.querySelector('.contents-books [aria-pressed="true"]')?.scrollIntoView({ block: "center" });
          (menu.current!.querySelector<HTMLElement>(".numbers [aria-current]") ?? menu.current!.querySelector<HTMLElement>(".numbers button"))?.focus();
        }}
      >
        {chapters.length > 1 && (
          <div className="contents-books" role="group" aria-label="Livro" onKeyDown={(event) => moveFocus(event)}>
            {chapters.map((item) => (
              <button key={item.book} type="button" data-move tabIndex={item.book === book ? 0 : -1} aria-pressed={item.book === book} onClick={() => setPicked(item.book)}>
                {getBook(item.book).name}
              </button>
            ))}
          </div>
        )}
        <div className="contents-chapters" onKeyDown={(event) => moveFocus(event)}>
          <h3>{getBook(book).name}</h3>
          <div className="numbers">
            {items.map(({ chapter, at }) => (
              <button
                key={chapter}
                type="button"
                data-move
                className={chapter === 0 ? "introduction" : undefined}
                aria-label={chapter === 0 ? undefined : `Capítulo ${chapter}`}
                aria-current={reading(chapter)}
                onClick={() => {
                  menu.current!.hidePopover();
                  onJump(at, chapterRange(book, chapter).start);
                }}
              >
                {chapter || "Introdução"}
              </button>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
