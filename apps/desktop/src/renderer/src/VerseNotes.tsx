import type { NumberedWord, VerseNote } from "@scriptorium/db";
import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { Painted } from "./HighlightTools.tsx";
import type { Piece } from "./highlights.ts";
import { Icon } from "./icons.tsx";
import type { Row } from "./rows.ts";

/** As notas chamadas de um mesmo ponto do texto, abertas numa janelinha. */
export interface OpenNotes {
  bcv: number;
  column: number;
  at: number;
}

interface VerseTextProps {
  pieces: readonly Piece[];
  notes: readonly VerseNote[];
  words: readonly NumberedWord[];
  /** O número Strong aberto no estudo deste versículo. */
  chosen: string | undefined;
  /** O ponto cuja janelinha está aberta. */
  open: number | undefined;
  /** Só no versículo em que o teclado está: uma parada por nota do capítulo atrapalharia o Tab. */
  focusable: boolean;
  onOpen(at: number): void;
}

/** Sem papel de botão nem parada do Tab: seriam centenas por capítulo, e no teclado as mesmas palavras estão no estudo. */
function markWords(text: string, from: number, words: readonly NumberedWord[], chosen: string | undefined): ReactNode {
  const nodes: ReactNode[] = [];
  let done = 0;
  for (const { start, end, strongIds } of words) {
    const first = Math.max(start - from, done);
    const last = Math.min(end - from, text.length);
    if (last <= first) continue;
    if (first > done) nodes.push(text.slice(done, first));
    nodes.push(
      <span key={first} className="strong" data-strong={strongIds[0]} data-chosen={(chosen !== undefined && strongIds.includes(chosen)) || undefined}>
        {text.slice(first, last)}
      </span>,
    );
    done = last;
  }
  if (nodes.length === 0) return text;
  if (done < text.length) nodes.push(text.slice(done));
  return nodes;
}

/** O texto com um asterisco onde a edição chama cada nota, desenhado pelo CSS: não conta na seleção nem na cópia. E com as palavras de número Strong marcadas. */
export function VerseText({ pieces, notes, words, chosen, open, focusable, onOpen }: VerseTextProps) {
  const points = [...new Set(notes.map(({ at }) => at))].sort((a, b) => a - b);
  const parts: ((Piece & { from: number }) | number)[] = [];
  let position = 0;
  for (const piece of pieces) {
    let from = 0;
    while (points[0] !== undefined && points[0] <= position + piece.text.length) {
      const cut = points[0] - position;
      if (cut > from) parts.push({ ...piece, text: piece.text.slice(from, cut), from: position + from });
      parts.push(points.shift()!);
      from = cut;
    }
    if (from < piece.text.length) parts.push({ ...piece, text: piece.text.slice(from), from: position + from });
    position += piece.text.length;
  }
  return parts.map((part) =>
    typeof part !== "number" ? (
      <Painted key={`t${part.from}`} pieces={[part]} content={markWords(part.text, part.from, words, chosen)} />
    ) : (
      // Um <button> poderia ir sozinho para a linha de baixo, longe da palavra.
      <span
        key={part}
        role="button"
        className="call"
        data-call={part}
        tabIndex={focusable ? 0 : -1}
        aria-label="Nota da tradução"
        aria-expanded={open === part}
        onClick={(event) => {
          event.stopPropagation();
          onOpen(part);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          onOpen(part);
        }}
      />
    ),
  );
}

/** Embaixo de um ponto do texto; sem espaço, em cima. Sempre dentro da área da Bíblia. */
export function placeNear(box: HTMLElement, target: Element, reader: HTMLElement) {
  // Uma palavra partida em duas linhas tem duas caixas: vale a primeira.
  const from = target.getClientRects()[0] ?? target.getBoundingClientRect();
  const area = reader.getBoundingClientRect();
  const { offsetWidth: width, offsetHeight: height } = box;
  const ceiling = area.top + reader.querySelector<HTMLElement>(".heads")!.offsetHeight + 4;
  const below = from.bottom + 6;
  const above = from.top - height - 6;
  const top = below + height <= area.bottom - 8 || above < ceiling ? below : above;
  const left = Math.max(area.left + 8, Math.min(from.left - 28, area.left + reader.clientWidth - width - 8));
  box.style.top = `${top - area.top + reader.scrollTop}px`;
  box.style.left = `${left - area.left}px`;
}

interface WindowProps {
  reader: RefObject<HTMLElement | null>;
  rows: readonly Row[];
  open: OpenNotes;
  /** Ex.: "Romanos 8". */
  title: string;
  /** O nome da tradução. */
  work: string;
  onClose(): void;
  onSee(note: VerseNote): void;
}

export function NoteWindow({ reader, rows, open, title, work, onClose, onSee }: WindowProps) {
  const box = useRef<HTMLDivElement>(null);
  const row = rows.find(({ bcv }) => bcv === open.bcv);
  const notes = row?.cells[open.column]?.notes?.filter(({ at }) => at === open.at) ?? [];
  const call = () => reader.current!.querySelector<HTMLElement>(`[data-bcv="${open.bcv}"] [data-cell="${open.column}"] [data-call="${open.at}"]`);

  useLayoutEffect(() => {
    const element = reader.current!;
    const place = () => {
      const from = call();
      if (from && box.current) placeNear(box.current, from, element);
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(element);
    return () => observer.disconnect();
  }, [open]);

  useEffect(() => box.current?.focus({ preventScroll: true }), [open]);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      const target = event.target as Element;
      if (!box.current?.contains(target) && !target.closest?.(".call")) close.current();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      call()?.focus({ preventScroll: true });
      close.current();
    };
    addEventListener("pointerdown", outside, true);
    addEventListener("keydown", escape, true);
    return () => {
      removeEventListener("pointerdown", outside, true);
      removeEventListener("keydown", escape, true);
    };
  }, [open]);

  if (!row || notes.length === 0) return null;
  return (
    <div ref={box} className="note-window" role="dialog" aria-label={`Nota de ${title}:${row.verse}`} tabIndex={-1}>
      <header>
        <p><b>{title}:{row.verse}</b> · {work}</p>
        <button type="button" className="quiet" aria-label="Fechar a nota" title="Fechar" onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      {notes.map((note) => <p key={note.block}>{note.text}</p>)}
      <button type="button" className="link" onClick={() => onSee(notes[0]!)}>Ver em Materiais</button>
    </div>
  );
}
