import { formatReference } from "@scriptorium/core";
import type { Annotation, Highlight } from "@scriptorium/db";
import { useEffect, useRef, useState } from "react";
import type { StudyView } from "../../shared/session.ts";
import type { Bible, Commentary } from "../../shared/api.ts";
import { Comments, type MaterialProps } from "./Comments.tsx";
import { Colors, RemoveHighlight } from "./HighlightTools.tsx";
import { CiteSelection } from "./CiteSelection.tsx";
import { Icon } from "./icons.tsx";
import { keys, moveFocus } from "./keyboard.ts";
import { SaveStudy, type StudiesProps } from "./SavedStudies.tsx";
import { type SermonStudy, SermonText } from "./SermonText.tsx";

/** Ao lado de um sermão, a Bíblia não está na tela: o texto vem para cá. */
export type SermonView = StudyView | "text";
const VIEWS: readonly [SermonView, string][] = [["comments", "Materiais"], ["note", "Nota e grifos"]];

interface Props {
  /** Em janela estreita, a palavra está por um momento no lugar do estudo. */
  covered: boolean;
  view: SermonView;
  onView(view: SermonView): void;
  sermon: SermonStudy | undefined;
  materials: Pick<MaterialProps, "address" | "material" | "onMaterial" | "wanted" | "spot" | "pin" | "onPin" | "version" | "onCorrect" | "onBible">;
  annotation: Annotation | undefined;
  onNote(note: string): void;
  /** O versículo ou o grifo cuja nota acabou de ser guardada. */
  saved: number | string | undefined;
  onMark(): void;
  /** Corrige o texto do versículo na Bíblia em leitura. Ausente ao lado de um sermão. */
  onCorrectVerse: (() => void) | undefined;
  /** Os grifos deste versículo, de qualquer tradução. */
  highlights: Highlight[];
  bibles: Bible[];
  onHighlight(highlight: Highlight): void;
  onRemoveHighlight(id: string): void;
  /** Abre a lista de tudo que a pessoa anotou. */
  onAnnotated(): void;
  commentaries: Commentary[];
  onLibrary(): void;
  /** Se a biblioteca tem o capítulo de uma citação. */
  canOpen(bcv: number): boolean;
  bcv: number | null;
  title: string;
  /** Em que tradução mostrar os outros versículos. */
  bible: Bible;
  /** O painel foi aberto pelo botão ou tomou o lugar do texto: o foco vem junto. */
  takeFocus: boolean;
  onGo(bcv: number): void;
  onClose(): void;
  /** Guardar este ponto para voltar a ele. Ausente ao lado de um sermão, que já tem o próprio lugar. */
  keep: (Pick<StudiesProps, "studies" | "suggestion" | "onSave"> & { onList(): void }) | undefined;
}

export function Study({ covered, keep, view, onView, sermon, materials, annotation, onNote, saved, onMark, onCorrectVerse, highlights, bibles, onHighlight, onRemoveHighlight, onAnnotated, commentaries, onLibrary, canOpen, bcv, title, bible, takeFocus, onGo, onClose }: Props) {
  const root = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  /** Vale só para o ponto em que foi pedido: em outro versículo, o nome sugerido seria outro. */
  const [keeping, setKeeping] = useState<{ at: string; done: boolean; focused?: boolean }>();
  const kept = keep && keeping?.at === keep.suggestion ? keeping : undefined;
  const more = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  /** Onde o material aberto põe as opções dele. */
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  /** focused: se a pessoa ainda está no campo. Guardar pode demorar, e o foco dela não se tira de outro lugar. */
  const endKeep = (saved: boolean, focused: boolean) => {
    setKeeping(saved ? { at: keep!.suggestion, done: true, focused } : undefined);
    cancelled.current = !saved && focused;
  };
  const cancelled = useRef(false);
  useEffect(() => {
    if (cancelled.current) more.current?.focus();
    cancelled.current = false;
  }, [keeping]);

  useEffect(() => {
    if (takeFocus) heading.current?.focus();
  }, [takeFocus]);

  const text = view === "text" && sermon;
  const canMark = bcv !== null && !text;
  return (
    <aside className="study" inert={covered} ref={root} aria-label="Estudo do versículo">
      <div className="study-head">
        <div className="tabs" role="tablist" aria-label="O que mostrar" onKeyDown={(event) => moveFocus(event)?.click()}>
          {(sermon ? [["text", "Texto"] as const, ...VIEWS] : VIEWS).map(([name, label]) => (
            <button
              key={name}
              type="button"
              role="tab"
              data-move
              id={`tab-${name}`}
              aria-selected={view === name}
              aria-controls="study-view"
              tabIndex={view === name ? 0 : -1}
              onClick={() => onView(name)}
            >
              {label}
            </button>
          ))}
        </div>
        {(canMark || keep || view === "comments") && (
          <button ref={more} type="button" className="quiet study-more" popoverTarget="study-menu" aria-label="Mais opções do estudo" title="Mais opções">
            <Icon name="more" />
          </button>
        )}
        <button type="button" className="quiet close-study" aria-label="Fechar estudo" title="Fechar estudo (Esc)" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <div
        ref={menu}
        popover="auto"
        id="study-menu"
        className="popover work-menu study-menu"
        onKeyDown={(event) => moveFocus(event)}
        onBeforeToggle={(event) => setMenuOpen(event.newState === "open")}
        onToggle={(event) => event.newState === "open" && menu.current?.querySelector<HTMLElement>("button")?.focus()}
      >
        {canMark && (
          <button type="button" data-move className="mark-verse" aria-pressed={annotation?.marked ?? false} title={keys("Mod+D")} onClick={onMark}>
            <Icon name="ribbon" />
            {annotation?.marked ? "Desmarcar" : "Marcar"} {title}
          </button>
        )}
        {canMark && onCorrectVerse && (
          <button type="button" data-move className="correct-verse" onClick={onCorrectVerse}>
            <Icon name="note" />
            Corrigir {title} na {bible.title}
          </button>
        )}
        {keep && (
          <button
            type="button"
            data-move
            className="keep-study"
            onClick={() => {
              menu.current!.hidePopover();
              setKeeping({ at: keep.suggestion, done: false });
            }}
          >
            <Icon name="plus" />
            Guardar este estudo
          </button>
        )}
        <div ref={setSlot} className="study-slot" />
      </div>
      <h2 ref={heading} tabIndex={-1} className={text ? "passage-title" : "sr-only"}>{text ? (sermon.shown ? formatReference(sermon.shown) : "Texto") : bcv === null ? "Estudo" : title}</h2>
      {keep && kept && (
        <div className="keep">
          {kept.done ? (
            <p role="status">
              Estudo guardado.{" "}
              <button type="button" className="link" autoFocus={kept.focused} onClick={keep.onList}>Ver em Anotações</button>
            </p>
          ) : (
            <SaveStudy studies={keep.studies} suggestion={keep.suggestion} onName={(name, form) => void keep.onSave(name).then((saved) => endKeep(saved, form.contains(document.activeElement)))} onCancel={() => endKeep(false, true)} />
          )}
        </div>
      )}
      <div id="study-view" role="tabpanel" aria-labelledby={`tab-${view}`}>
      {text ? (
        <SermonText {...sermon} bibles={bibles} />
      ) : view === "comments" ? (
        <Comments {...materials} menu={{ slot, open: menuOpen }} bible={bible} commentaries={commentaries} onLibrary={onLibrary} canOpen={canOpen} onGo={onGo} />
      ) : (
        <Note bcv={bcv} title={title} note={annotation?.note ?? ""} onNote={onNote} saved={saved} highlights={highlights} bibles={bibles} onHighlight={onHighlight} onRemoveHighlight={onRemoveHighlight} onAnnotated={onAnnotated} />
      )}
      </div>
      {sermon && <CiteSelection study={root} bible={sermon.bible} commentaries={commentaries} onCite={sermon.onCite} />}
    </aside>
  );
}

function Note({ bcv, title, note, onNote, saved, highlights, bibles, onHighlight, onRemoveHighlight, onAnnotated }: { bcv: number | null; title: string; note: string } & Pick<Props, "onNote" | "saved" | "highlights" | "bibles" | "onHighlight" | "onRemoveHighlight" | "onAnnotated">) {
  return (
    <div className="note">
      {bcv === null ? (
        <p>Escolha um versículo para escrever uma nota, ou selecione um trecho do texto para grifar.</p>
      ) : (
        // Outro versículo é outro campo: desfazer não pode trazer o texto do anterior.
        <div key={bcv} className="note-field">
          <label htmlFor="note" className="source">Nota de {title}</label>
          <textarea id="note" lang="pt-BR" placeholder="Escreva sua nota. Ela é guardada enquanto você digita." value={note} onChange={(event) => onNote(event.target.value)} />
          <p className="source" role="status">{saved === bcv && "Salvo"}</p>
        </div>
      )}
      {bcv !== null && (
        <section aria-labelledby="highlights-title">
          <h3 id="highlights-title">Grifos</h3>
          {highlights.length === 0 && <p className="source">Selecione um trecho do texto para grifar, ou use {keys("Mod+Shift+D")}.</p>}
          <ul className="highlights">
            {highlights.map((item) => (
              <li key={item.id}>
                <blockquote lang={bibles.find(({ key }) => key === item.work)?.language}>
                  <mark data-marker={item.color}>{item.quote.replaceAll("\n", " ")}</mark>
                </blockquote>
                <p className="source">
                  {[item.refStart === item.refEnd ? "" : formatReference(item), bibles.find(({ key }) => key === item.work)?.title ?? "Tradução fora da biblioteca"].filter(Boolean).join(" · ")}
                </p>
                <textarea id={`note-${item.id}`} lang="pt-BR" aria-label={`Nota do grifo “${item.quote.slice(0, 60)}”`} placeholder="Nota sobre este trecho" value={item.note} onChange={(event) => onHighlight({ ...item, note: event.target.value })} />
                <div className="highlight-tools">
                  <Colors value={item.color} onChange={(color) => onHighlight({ ...item, color })} />
                  <span className="source" role="status">{saved === item.id && "Salvo"}</span>
                  <RemoveHighlight
                    hasNote={item.note !== ""}
                    onRemove={() => {
                      onRemoveHighlight(item.id);
                      // O botão some: o foco volta ao campo da nota.
                      document.getElementById("note")?.focus();
                    }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      <button type="button" className="outlined" onClick={onAnnotated}>
        Ver todas as suas anotações
      </button>
    </div>
  );
}
