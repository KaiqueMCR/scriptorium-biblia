import type { Annotation, Highlight, SermonInfo } from "@scriptorium/db";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { AnnotatedPassage, AnnotatedVerse, Bible } from "../../shared/api.ts";
import { HIGHLIGHT_COLORS, isHighlightColor } from "../../shared/highlight.ts";
import { Colors, Painted } from "./HighlightTools.tsx";
import { paint, rangeIn } from "./highlights.ts";
import { Icon } from "./icons.tsx";
import { moveFocus } from "./keyboard.ts";
import { type StudiesProps, StudyList } from "./SavedStudies.tsx";
import { Empty, Screen } from "./Screen.tsx";
import { SermonList } from "./SermonList.tsx";

export type NotesSection = "notes" | "sermons" | "studies";

interface Actions {
  /** notes: se há o que mostrar na aba Anotações. */
  onGo(bcv: number, notes: boolean): void;
  onNote(bcv: number, note: string): void;
  onMark(bcv: number): void;
  onHighlight(highlight: Highlight): void;
  onRemoveHighlight(id: string): void;
  /** O versículo ou o grifo cuja nota acabou de ser guardada. */
  saved: number | string | undefined;
}

interface Props extends Actions {
  /** Onde ler os versículos que só têm marca ou nota. */
  bible: Bible;
  annotations: ReadonlyMap<number, Annotation>;
  highlights: readonly Highlight[];
  section: NotesSection;
  onSection(section: NotesSection): void;
  onSermon(id: string): void;
  /** Leva à leitura. Ausente quando o que está por trás é um sermão. */
  onRead: (() => void) | undefined;
  /** A última mudança não foi guardada. */
  unsaved: boolean;
  studies: StudiesProps;
}

/**
 * Tudo que a pessoa grifou, anotou ou marcou, com o texto como aparece na leitura.
 * A lista é a de quando a tela abriu: o que for removido deixa no lugar um "Desfazer".
 */
export function NotesScreen({ bible, annotations, highlights, section, onSection, onSermon, onRead, unsaved, studies, ...actions }: Props) {
  const [items, setItems] = useState<AnnotatedVerse[]>();
  const [sermons, setSermons] = useState<SermonInfo[]>();
  const [failed, setFailed] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let current = true;
    window.scriptorium.listAnnotated(bible.id).then((list) => current && setItems(list), () => current && setFailed(true));
    return () => {
      current = false;
    };
  }, [bible.id]);
  useEffect(() => {
    let current = true;
    window.scriptorium.listSermons().then((list) => current && setSermons(list), () => current && setFailed(true));
    return () => {
      current = false;
    };
  }, []);

  const create = (
    <button type="button" className="outlined add-files" onClick={() => onSermon(crypto.randomUUID())}>
      <Icon name="plus" />
      Novo sermão
    </button>
  );
  return (
    <Screen title="Anotações">
      {failed && <p role="alert">Não foi possível abrir suas anotações. Tente de novo.</p>}
      {unsaved && <p role="alert" className="unsaved">Não foi possível guardar sua última mudança. Copie o texto e abra o app de novo.</p>}
      <div className="tabs" role="tablist" aria-label="Seções das anotações" onKeyDown={(event) => moveFocus(event)?.click()}>
        {([["notes", "Notas e grifos", items?.length], ["sermons", "Sermões", sermons?.length], ["studies", "Estudos", studies.studies.length]] as const).map(([name, label, count]) => (
          <button key={name} type="button" role="tab" data-move id={`notes-tab-${name}`} aria-selected={section === name} aria-controls="notes-panel" tabIndex={section === name ? 0 : -1} onClick={() => onSection(name)}>
            {label} <span>{count}</span>
          </button>
        ))}
      </div>
      <div id="notes-panel" ref={panel} role="tabpanel" aria-labelledby={`notes-tab-${section}`} tabIndex={-1}>
        {section === "notes" ? (
          <>
            {items?.length === 0 && (
              <Empty
                icon="note"
                title="O que você marcar na leitura aparece aqui"
                action={onRead && <button type="button" className="outlined" onClick={onRead}>Ir para a leitura</button>}
              >
                Selecione um trecho para grifar, ou escolha um versículo e escreva uma nota ao lado dele.
              </Empty>
            )}
            <ul className="annotated" onKeyDown={moveFocus}>
              {items?.map((item) => <Entry key={item.bcv} item={item} annotation={annotations.get(item.bcv)} highlights={highlights} {...actions} />)}
            </ul>
          </>
        ) : section === "studies" ? (
          <StudyList {...studies} />
        ) : (
          <>
            {sermons?.length === 0 ? (
              <Empty icon="book" title="Prepare seu primeiro sermão" action={create}>
                Escreva com a passagem, o texto original e os seus materiais ao lado.
              </Empty>
            ) : (
              <div className="works-head">{create}</div>
            )}
            {sermons && sermons.length > 0 && (
              <SermonList
                sermons={sermons}
                onOpen={onSermon}
                onRemove={(id) =>
                  void window.scriptorium.removeSermon(id).then(
                    () => {
                      setSermons((list) => list?.filter((item) => item.id !== id));
                      panel.current?.focus({ preventScroll: true });
                    },
                    () => setFailed(true),
                  )
                }
              />
            )}
          </>
        )}
      </div>
    </Screen>
  );
}

function Entry({ item, annotation, highlights, onGo, onNote, onMark, onHighlight, onRemoveHighlight, saved }: { item: AnnotatedVerse; annotation: Annotation | undefined; highlights: readonly Highlight[] } & Actions) {
  const { bcv, label, passages } = item;
  const marked = annotation?.marked ?? false;
  const note = annotation?.note ?? "";
  const ids = passages.flatMap((passage) => passage.ids);
  return (
    <li>
      <div className="annotated-head">
        <button type="button" data-move className="open-verse" title="Abrir no texto" onClick={() => onGo(bcv, note !== "" || highlights.some(({ id }) => ids.includes(id)))}>
          {label}
          <Icon name="right" />
        </button>
        {item.marked && (
          <button type="button" className="unmark" aria-pressed={marked} aria-label={`Marcar ${label}`} title={marked ? "Desmarcar" : "Marcar de novo"} onClick={() => onMark(bcv)}>
            <svg className="ribbon" viewBox="0 0 11 24" aria-hidden="true"><path d="M0 0h11v24l-5.500-5L0 24z" /></svg>
          </button>
        )}
      </div>
      {passages.map((passage) => (
        <PassageNotes key={passage.work} passage={passage} highlights={highlights.filter(({ work }) => work === passage.work)} onHighlight={onHighlight} onRemoveHighlight={onRemoveHighlight} saved={saved} />
      ))}
      {/* Sem grifo, a nota do versículo é o que há para escrever aqui. */}
      {(item.note || ids.length === 0) && (
        <Written saved={saved === bcv} name="Nota" label={`Nota de ${label}`} note={note} onNote={(text) => onNote(bcv, text)} {...(note && { onRemove: () => onNote(bcv, "") })} onRestore={(text) => onNote(bcv, text)}>
          <span className="sign"><Icon name="note" /></span>
        </Written>
      )}
    </li>
  );
}

function PassageNotes({ passage, highlights, onHighlight, onRemoveHighlight, saved: savedId }: { passage: AnnotatedPassage; highlights: Highlight[] } & Pick<Actions, "onHighlight" | "onRemoveHighlight" | "saved">) {
  // Os que começam aqui, na ordem do texto; os removidos guardam o lugar para poder voltar.
  const [known, setKnown] = useState<Highlight[]>(() => {
    const first = passage.verses[0];
    const at = (highlight: Highlight) => (first && rangeIn(first, highlight)?.start) ?? 0;
    return highlights.filter(({ id }) => passage.ids.includes(id)).sort((a, b) => at(a) - at(b));
  });
  const verses = passage.verses.map((verse) => ({ ...verse, pieces: paint(verse, highlights) }));
  const shown = new Set(verses.flatMap(({ pieces }) => pieces.map(({ highlight }) => highlight?.id)));

  return (
    <div className="passage">
      <small>{passage.title || "Tradução fora da biblioteca"}</small>
      {verses.length > 0 && (
        <p className="scripture" lang={passage.language}>
          {verses.map(({ bcv, pieces }, i) => (
            <span key={bcv}>
              {i > 0 && " "}
              {verses.length > 1 && <sup>{bcv % 1000} </sup>}
              <Painted pieces={pieces} />
            </span>
          ))}
        </p>
      )}
      {/* O texto mudou, ou a tradução saiu da biblioteca: ficam as palavras grifadas. */}
      {highlights.filter(({ id }) => passage.ids.includes(id) && !shown.has(id)).map((highlight) => (
        <p key={highlight.id} className="scripture" lang={passage.language || undefined}>
          <Painted pieces={[{ text: highlight.quote.replaceAll("\n", " "), highlight }]} />
        </p>
      ))}
      {known.map((saved) => {
        const live = highlights.find(({ id }) => id === saved.id);
        const highlight = live ?? saved;
        const quote = highlight.quote.replaceAll("\n", " ");
        return (
          <Written
            key={highlight.id}
            name="Grifo"
            saved={savedId === highlight.id}
            label={`Nota do grifo “${quote.slice(0, 60)}”`}
            // Com um grifo só, o texto acima já diz qual é.
            quote={known.length > 1 ? quote : ""}
            note={highlight.note}
            onNote={(note) => onHighlight({ ...highlight, note })}
            onRemove={() => {
              setKnown((items) => items.map((item) => (item.id === highlight.id ? highlight : item)));
              onRemoveHighlight(highlight.id);
            }}
            onRestore={() => onHighlight(saved)}
          >
            <ColorPicker highlight={highlight} onHighlight={onHighlight} />
          </Written>
        );
      })}
    </div>
  );
}

function ColorPicker({ highlight, onHighlight }: { highlight: Highlight } & Pick<Actions, "onHighlight">) {
  const [open, setOpen] = useState(false);
  const name = isHighlightColor(highlight.color) ? HIGHLIGHT_COLORS[highlight.color].toLowerCase() : "";
  return (
    <span
      className="sign"
      onKeyDown={(event) => {
        if (!open || event.key !== "Escape") return;
        // Fecha as cores, não a tela.
        event.nativeEvent.stopImmediatePropagation();
        event.stopPropagation();
        setOpen(false);
        event.currentTarget.querySelector("button")!.focus();
      }}
    >
      <button type="button" className="pick-color" data-marker={highlight.color} aria-expanded={open} aria-label={`Trocar a cor, agora ${name}`} title="Trocar a cor" onClick={() => setOpen(!open)} />
      {open && (
        <Colors
          value={highlight.color}
          onChange={(color) => {
            onHighlight({ ...highlight, color });
            setOpen(false);
          }}
        />
      )}
    </span>
  );
}

interface WrittenProps {
  saved: boolean;
  name: "Nota" | "Grifo";
  label: string;
  quote?: string;
  note: string;
  onNote(note: string): void;
  /** Ausente quando não há o que remover. */
  onRemove?(): void;
  onRestore(note: string): void;
  children: ReactNode;
}

/** Uma nota, escrita no próprio lugar e guardada a cada tecla. */
function Written({ saved, name, label, quote, note, onNote, onRemove, onRestore, children }: WrittenProps) {
  const [removed, setRemoved] = useState<string>();
  const [restored, setRestored] = useState(false);
  if (removed !== undefined) {
    return (
      <p className="removed">
        <span role="status">{name === "Nota" ? "Nota removida." : removed ? "Grifo e nota removidos." : "Grifo removido."}</span>
        <button
          type="button"
          autoFocus
          onClick={() => {
            onRestore(removed);
            setRemoved(undefined);
            setRestored(true);
          }}
        >
          Desfazer
        </button>
      </p>
    );
  }
  return (
    <div className="written">
      {children}
      <div>
        {quote && <small>{quote}</small>}
        <textarea rows={1} lang="pt-BR" aria-label={label} placeholder="Escrever uma nota" value={note} autoFocus={restored} onChange={(event) => onNote(event.target.value)} />
        <small role="status">{saved && "Salvo"}</small>
      </div>
      {onRemove && (
        <button
          type="button"
          className="remove-note"
          aria-label={name === "Nota" ? `Remover: ${label}` : `Remover grifo${note ? " e nota" : ""}`}
          title={name === "Nota" ? "Remover nota" : note ? "Remover grifo e nota" : "Remover grifo"}
          onClick={() => {
            setRemoved(note);
            onRemove();
          }}
        >
          <Icon name="trash" />
        </button>
      )}
    </div>
  );
}
