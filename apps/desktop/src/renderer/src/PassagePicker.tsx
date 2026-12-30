import { BOOKS, chapterRange, decodeBcv, encodeBcv, formatReference, getBook, lastVerse, type Passage, parseReference } from "@scriptorium/core";
import { type ReactNode, useId, useLayoutEffect, useRef, useState } from "react";
import { Books, Numbers } from "./PlacePicker.tsx";

interface Props {
  label: string;
  className?: string;
  children: ReactNode;
  /** O que já está escolhido, ao abrir. */
  passage: Passage | null;
  /** "Usar" ou "Ler", antes do endereço no botão que confirma. */
  verb: string;
  onPick(passage: Passage): void;
  /** O que mais dá para escolher, embaixo do campo. */
  more?: (close: () => void) => ReactNode;
}

const LIST = BOOKS.map(({ number, name, chapters }) => ({ book: number, name, chapters: Array.from({ length: chapters }, (_, index) => index + 1) }));

/** Um segundo versículo leva o trecho até ele; com um trecho pronto, começa outro. */
export function extend(passage: Passage | null, bcv: number): Passage {
  const single = passage && passage.refStart === passage.refEnd && Math.floor(passage.refStart / 1000) === Math.floor(bcv / 1000);
  return single ? { refStart: Math.min(passage.refStart, bcv), refEnd: Math.max(passage.refEnd, bcv) } : { refStart: bcv, refEnd: bcv };
}

/** Livro, capítulo e versículo, como na leitura; aqui se escolhe um capítulo inteiro ou um trecho, e só o botão confirma. */
export function PassagePicker({ label, className = "", children, passage: current, verb, onPick, more }: Props) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  /** Quantas vezes já apareceu: só depois de aparecer há o que medir. */
  const [shown, setShown] = useState(0);
  const [place, setPlace] = useState({ left: 0, top: 0 });
  const [text, setText] = useState("");
  const passage = parseReference(text);
  // Enquanto se digita, o último livro que deu para entender continua à vista.
  const [book, setBook] = useState(43);
  const change = (next: string) => {
    setText(next);
    const found = parseReference(next);
    if (found) setBook(decodeBcv(found.refStart).book);
  };
  const pick = (next: Passage) => change(formatReference(next));

  const from = passage && decodeBcv(passage.refStart), to = passage && decodeBcv(passage.refEnd);
  const whole = !from || from.chapter === 0;
  const chapters: [number, number] | undefined = whole ? undefined : [from.chapter, to!.chapter];
  // Os versículos de um capítulo só: um trecho que passa de um para outro se digita.
  const chapter = chapters && chapters[0] === chapters[1] ? chapters[0] : getBook(book).chapters === 1 ? 1 : undefined;
  const last = chapter === undefined ? 0 : lastVerse(book, chapter);
  const verses: [number, number] | undefined = whole || chapter === undefined || from.verse === 0 ? undefined : [from.verse, Math.min(to!.verse, last)];

  useLayoutEffect(() => {
    if (shown === 0) return;
    // Embaixo do botão, sem passar da janela.
    const at = button.current!.getBoundingClientRect(), box = root.current!;
    setPlace({ left: Math.max(8, Math.min(at.left, innerWidth - box.offsetWidth - 8)), top: Math.max(8, Math.min(at.bottom + 6, innerHeight - box.offsetHeight - 8)) });
    const books = box.querySelector<HTMLElement>(".books"), item = books?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (books && item) books.scrollTop = item.offsetTop - books.clientHeight / 2;
    const field = box.querySelector("input");
    field?.focus();
    field?.select();
  }, [shown]);

  return (
    <>
      <button ref={button} type="button" className={`address-button ${className}`} title={label} aria-haspopup="dialog" aria-expanded={open} popoverTarget={id}>
        {children}
      </button>
      <div
        ref={root}
        id={id}
        popover="auto"
        role="dialog"
        aria-label={label}
        className="popover picker passage-picker"
        style={place}
        onBeforeToggle={(event) => {
          setOpen(event.newState === "open");
          if (event.newState !== "open") return;
          change(current ? formatReference(current) : "");
        }}
        onToggle={(event) => event.newState === "open" && setShown((times) => times + 1)}
      >
        {open && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!passage) return;
              root.current!.hidePopover();
              onPick({ refStart: passage.refStart, refEnd: passage.refEnd });
            }}
          >
            <input type="text" aria-label="Passagem" aria-invalid={text.trim() !== "" && !passage} placeholder="Rm 8:26-30" value={text} onChange={(event) => change(event.target.value)} />
            <p role="status">{text.trim() && !passage ? "Não encontrei essa passagem. Escreva como em Rm 8:26-30." : verses && verses[0] === verses[1] ? "Clique em outro versículo para ir até ele." : "Escolha abaixo ou digite."}</p>
            <button type="submit" className="ob-main" aria-disabled={!passage}>
              {passage ? `${verb} ${formatReference(passage)}` : verb}
            </button>
            {more && <div className="more">{more(() => root.current!.hidePopover())}</div>}
          </form>
        )}
        {open && (
          <>
            <Books contents={LIST} book={book} onPick={(next) => change(getBook(next).name)} />
            <Numbers className="chapters" title="Capítulo" numbers={LIST[book - 1]!.chapters} range={chapters} onPick={(next) => {
              const { start, end } = chapterRange(book, next);
              pick({ refStart: start, refEnd: end });
            }} />
            <Numbers className="verse-list" title="Versículo" numbers={Array.from({ length: last }, (_, index) => index + 1)} range={verses} onPick={(verse) => pick(extend(passage, encodeBcv(book, chapter!, verse)))} />
          </>
        )}
      </div>
    </>
  );
}
