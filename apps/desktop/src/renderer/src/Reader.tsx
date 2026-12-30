import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Annotation, Highlight, NumberedWord, VerseNote } from "@scriptorium/db";
import type { Bible } from "../../shared/api.ts";
import { chooseColumn } from "./columns.ts";
import { Highlighter, versesOf } from "./Highlighter.tsx";
import { clickedHighlight, paint, type Piece } from "./highlights.ts";
import { Icon } from "./icons.tsx";
import { moveFocus } from "./keyboard.ts";
import { sweep, turnPage } from "./motion.ts";
import type { Row } from "./rows.ts";
import { StrongTip } from "./StrongTip.tsx";
import { NoteWindow, type OpenNotes, VerseText } from "./VerseNotes.tsx";

/** Mais que duas não cabem lado a lado num tamanho confortável. */
export const MAX_COLUMNS = 2;
const NO_NOTES: VerseNote[] = [];
const NO_WORDS: NumberedWord[] = [];

interface Props {
  bibles: Bible[];
  columns: Bible[];
  onColumns(columns: Bible[]): void;
  rows: Row[];
  /** Ex.: "Romanos 8". */
  title: string;
  annotations: ReadonlyMap<number, Annotation>;
  highlights: readonly Highlight[];
  selected: number | null;
  onSelect(bcv: number, openStudy: boolean): void;
  /** Abre no estudo a palavra clicada, da Bíblia em que ela está. */
  onStrong(bcv: number, strongId: string, bibleId: number): void;
  /** O número Strong aberto no estudo do versículo escolhido. */
  chosen: string | undefined;
  onNote(bcv: number): void;
  onMark(bcv: number): void;
  onHighlight(highlight: Highlight, covered: string[]): void;
  onRemoveHighlight(id: string): void;
  onHighlightNote(highlight: Highlight): void;
  /** Mostrar o asterisco das notas da tradução. */
  noteSigns: boolean;
  /** Abre a nota da tradução no material das notas dela. */
  onSeeNote(bcv: number, note: VerseNote): void;
  /** Um sermão está no lugar do texto. */
  away: boolean;
  /** Tamanho da letra: ao mudar, o mesmo versículo continua no topo. */
  size: number;
  /** Primeiro versículo visível; lido ao montar e mantido em dia ao rolar. */
  top: RefObject<number | null>;
  onScrolled(): void;
}

export function Reader({ bibles, columns, onColumns, rows, title, annotations, highlights, selected, onSelect, onStrong, chosen, onNote, onMark, onHighlight, onRemoveHighlight, onHighlightNote, noteSigns, onSeeNote, away, size, top, onScrolled }: Props) {
  const scroller = useRef<HTMLElement>(null);
  const heads = useRef<HTMLDivElement>(null);
  const [openNotes, setOpenNotes] = useState<OpenNotes>();
  useEffect(() => setOpenNotes(undefined), [rows, noteSigns]);
  const unused = bibles.filter((bible) => !columns.includes(bible));

  const restore = () => {
    const element = scroller.current!;
    const row = top.current === null ? null : element.querySelector<HTMLElement>(`[data-bcv="${top.current}"]`);
    element.scrollTop = row && row.previousElementSibling ? row.offsetTop - heads.current!.offsetHeight : 0;
  };

  // Outro capítulo, outra tradução ou outra letra: a posição é refeita antes de pintar.
  useLayoutEffect(restore, [rows, size]);

  const first = rows[0]?.bcv;
  const shown = useRef(first);
  useLayoutEffect(() => {
    const before = shown.current;
    shown.current = first;
    if (before !== undefined && first !== undefined && before !== first) turnPage(scroller.current!.querySelector(".verses")!, first > before);
  }, [first]);

  // Só o grifo novo se move: os outros já estavam na página.
  const inked = useRef(highlights);
  useLayoutEffect(() => {
    const before = new Set(inked.current.map(({ id }) => id));
    inked.current = highlights;
    for (const { id } of highlights) {
      if (!before.has(id)) for (const mark of scroller.current!.querySelectorAll<HTMLElement>(`mark[data-highlight="${CSS.escape(id)}"]`)) sweep(mark);
    }
  }, [highlights]);

  useEffect(() => {
    const element = scroller.current!;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Só depois que a rolagem para, para não custar nada durante ela.
    const remember = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const edge = element.scrollTop + heads.current!.offsetHeight + 1;
        const visible = [...element.querySelectorAll<HTMLElement>("[data-bcv]")].find(
          (row) => row.offsetTop + row.offsetHeight > edge,
        );
        if (visible) top.current = Number(visible.dataset["bcv"]);
        onScrolled();
      }, 150);
    };
    // Zoom, janela ou painel mudam a largura: o mesmo versículo continua no topo.
    let width = element.clientWidth;
    let height = element.clientHeight;
    const observer = new ResizeObserver(() => {
      const shorter = element.clientHeight < height;
      height = element.clientHeight;
      if (element.clientWidth !== width) {
        width = element.clientWidth;
        if (width > 0) restore();
      }
      // O painel abriu embaixo: o versículo escolhido não pode ficar atrás dele.
      if (shorter) element.querySelector(".selected")?.scrollIntoView({ block: "nearest" });
    });
    observer.observe(element);
    element.addEventListener("scroll", remember, { passive: true });
    return () => {
      clearTimeout(timer);
      observer.disconnect();
      element.removeEventListener("scroll", remember);
    };
  }, [onScrolled]);

  const painted = useMemo(
    () =>
      columns.map((bible, column) => {
        const own = highlights.filter(({ work }) => work === bible.key);
        return new Map(own.length > 0 ? versesOf(rows, column).map((verse): [number, Piece[]] => [verse.bcv, paint(verse, own)]) : []);
      }),
    [rows, columns, highlights],
  );
  const focusable = rows.some(({ bcv }) => bcv === selected) ? selected : rows[0]?.bcv;

  return (
    <main className={`reader columns-${columns.length}`} ref={scroller} tabIndex={-1} inert={away}>
      <div className="heads" ref={heads}>
        {columns.map((bible, index) => (
          <div className="head" key={index}>
            <span className="select">
              <select
                aria-label={columns.length > 1 ? `Tradução da coluna ${index + 1}` : "Tradução"}
                value={bible.key}
                onChange={(event) => onColumns(chooseColumn(columns, index, bibles.find(({ key }) => key === event.target.value)!))}
              >
                {bibles.map((option) => (
                  <option key={option.key} value={option.key}>
                    {option.title}
                  </option>
                ))}
              </select>
              <Icon name="down" />
            </span>
            {columns.length > 1 && (
              <button type="button" className="quiet" aria-label={`Fechar ${bible.title}`} title="Fechar coluna" onClick={() => onColumns(columns.filter((item) => item !== bible))}>
                <Icon name="close" />
              </button>
            )}
            {columns.length < MAX_COLUMNS && unused[0] && (
              <button type="button" className="outlined" onClick={() => onColumns([...columns, unused[0]!])}>
                <Icon name="plus" />
                Comparar
              </button>
            )}
          </div>
        ))}
      </div>

      <ol
        // Lista nova a cada capítulo: animar de novo a mesma, ao sair de uma tela, às vezes a deixava sem receber cliques.
        key={first}
        className="verses"
        onKeyDown={(event) => {
          const button = moveFocus(event);
          if (button) onSelect(Number(button.value), false);
        }}
      >
        {rows.map(({ bcv, verse, cells, joined }) => {
          const { marked = false, note: verseNote = "" } = annotations.get(bcv) ?? {};
          const highlighted = highlights.filter(({ refStart, refEnd }) => bcv >= refStart && bcv <= refEnd);
          const note = verseNote !== "" || highlighted.some((item) => item.note);
          return (
          <li
            key={bcv}
            data-bcv={bcv}
            className={bcv === selected ? "verse selected" : "verse"}
            onClick={(event) => {
              // Selecionar um trecho não é escolher o versículo; abrir um grifo o escolhe, sem abrir o estudo.
              if (getSelection()?.isCollapsed === false) return;
              const target = event.target as Element;
              const strongId = target.closest<HTMLElement>(".strong")?.dataset["strong"];
              const bible = columns[Number(target.closest<HTMLElement>("[data-cell]")?.dataset["cell"])];
              if (clickedHighlight(target)) onSelect(bcv, false);
              else if (strongId && bible) onStrong(bcv, strongId, bible.id);
              else onSelect(bcv, true);
            }}
          >
            <button
              type="button"
              data-move
              value={bcv}
              tabIndex={bcv === focusable ? 0 : -1}
              aria-label={`${verse ? `${title}:${verse}` : `${title}, título`}${marked ? ", marcado" : ""}${highlighted.length > 0 ? ", com grifo" : ""}${note ? ", com nota" : ""}`}
              aria-current={bcv === selected ? "true" : undefined}
            >
              {verse || "tít."}
            </button>
            {/* Pelo teclado, a marcação é ⌘D: mais uma parada por versículo atrapalharia o Tab. */}
            <button
              type="button"
              className="flag"
              tabIndex={-1}
              aria-pressed={marked}
              aria-label={`Marcar ${title}:${verse}`}
              title={marked ? "Desmarcar versículo" : "Marcar versículo"}
              onClick={(event) => {
                event.stopPropagation();
                onMark(bcv);
              }}
            >
              <svg viewBox="0 0 11 24" aria-hidden="true">
                <path d="M0 0v24l5.500-5 5.500 5V0z" />
              </svg>
            </button>
            {note && (
              <span
                className="has-note"
                title="Abrir a nota"
                onClick={(event) => {
                  event.stopPropagation();
                  onNote(bcv);
                }}
              >
                <Icon name="note" />
              </span>
            )}
            {columns.map((bible, index) => {
              const cell = cells[index];
              return (
                <p key={index} lang={cell ? bible.language : undefined} className={cell ? undefined : "missing"}>
                  <span className={"work"}>{bible.title}</span>
                  {cell ? (
                    <span data-cell={index}>
                      <VerseText
                        pieces={painted[index]?.get(bcv) ?? [{ text: cell.text }]}
                        notes={noteSigns && cell.notes ? cell.notes : NO_NOTES}
                        words={cell.words ?? NO_WORDS}
                        chosen={bcv === selected ? chosen : undefined}
                        open={openNotes?.bcv === bcv && openNotes.column === index ? openNotes.at : undefined}
                        focusable={bcv === focusable}
                        onOpen={(at) => setOpenNotes((now) => (now?.bcv === bcv && now.column === index && now.at === at ? undefined : { bcv, column: index, at }))}
                      />
                    </span>
                  ) : joined?.[index] ? (
                    `Nesta tradução, junto com o versículo ${joined[index]}.`
                  ) : (
                    "Esta tradução não traz o versículo aqui."
                  )}
                  {cell?.printedAt && (
                    <small lang="pt-BR"> Nesta tradução: {cell.printedAt}</small>
                  )}
                </p>
              );
            })}
          </li>
          );
        })}
      </ol>
      {openNotes && columns[openNotes.column] && (
        <NoteWindow reader={scroller} rows={rows} open={openNotes} title={title} work={columns[openNotes.column]!.title} onClose={() => setOpenNotes(undefined)} onSee={(note) => {
          setOpenNotes(undefined);
          onSeeNote(openNotes.bcv, note);
        }} />
      )}
      {rows.some(({ cells }) => cells.some((cell) => cell?.words)) && <StrongTip reader={scroller} bibleOf={(column) => columns[column]?.id} />}
      <Highlighter reader={scroller} rows={rows} columns={columns} highlights={highlights} verse={focusable ?? undefined} onSave={onHighlight} onRemove={onRemoveHighlight} onNote={onHighlightNote} />
    </main>
  );
}
