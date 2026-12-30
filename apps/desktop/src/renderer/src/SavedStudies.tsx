import { formatReference } from "@scriptorium/core";
import type { SavedStudy } from "@scriptorium/db";
import { type FormEvent, useEffect, useRef, useState } from "react";
import type { Bible } from "../../shared/api.ts";
import { Confirm } from "./Confirm.tsx";
import { RELATED } from "./Comments.tsx";
import { Icon } from "./icons.tsx";
import { moveFocus } from "./keyboard.ts";
import { Empty } from "./Screen.tsx";
import { when } from "./SermonList.tsx";

const VIEWS: Record<string, string> = { original: "Original", comments: "Materiais", note: "Nota e grifos" };

export interface StudiesProps {
  studies: SavedStudy[];
  bibles: Bible[];
  /** O nome que o ponto atual sugere. */
  suggestion: string;
  /** A última mudança não foi guardada. */
  failed: boolean;
  /** Se alguma Bíblia da biblioteca ainda tem o capítulo. */
  canOpen(study: SavedStudy): boolean;
  onOpen(study: SavedStudy): void;
  /** Com um nome já usado, troca o ponto dele. Diz se deu certo. */
  onSave(name: string): Promise<boolean>;
  onRename(study: SavedStudy, name: string): void;
  onRemove(study: SavedStudy): void;
}

export const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

interface SaveProps extends Pick<StudiesProps, "studies" | "suggestion"> {
  onName(name: string, form: HTMLFormElement): void;
  onCancel(): void;
}

/** O nome do ponto atual, já preenchido. */
export function SaveStudy({ studies, suggestion, onName, onCancel }: SaveProps) {
  const taken = (name: string) => studies.some((item) => sameName(item.name, name));
  return (
    <NameForm
      label="Guardar este estudo como"
      initial={suggestion}
      submit={(name) => (taken(name) ? "Trocar" : "Guardar")}
      hint={(name) => (taken(name) ? "Já existe um estudo com este nome. O ponto dele passa a ser este." : "Guarda a passagem, as traduções abertas, a aba do estudo e o que estiver fixado nela.")}
      onSubmit={onName}
      onCancel={onCancel}
    />
  );
}

/** A aba Estudos, em Anotações. */
export function StudyList({ studies, bibles, suggestion, failed, canOpen, onOpen, onSave, onRename, onRemove }: StudiesProps) {
  const root = useRef<HTMLDivElement>(null);
  const [saving, setSaving] = useState(false);
  /** O botão clicado some com a troca: o foco vai para onde a pessoa continua. */
  const focus = useRef<string>(undefined);
  useEffect(() => {
    if (focus.current) root.current!.querySelector<HTMLElement>(focus.current)?.focus();
    focus.current = undefined;
  });
  const close = (target: string) => {
    focus.current = target;
    setSaving(false);
  };
  const describe = ({ name, savedAt, book, chapter, verse, columns, study, view, pin }: SavedStudy) => {
    const place = book * 1_000_000 + chapter * 1000;
    const address = formatReference(verse === null ? { refStart: place, refEnd: place + 999 } : { refStart: verse, refEnd: verse });
    const titles = columns.flatMap((key) => bibles.find((bible) => bible.key === key)?.title ?? []);
    const fixed = pin?.group === RELATED && `relacionadas a ${formatReference({ refStart: pin.bcv, refEnd: pin.bcv })}`;
    return [!sameName(address, name) && address, titles.join(" e "), study && VIEWS[view], study && fixed, `guardado ${when(savedAt)}`].filter(Boolean).join(" · ");
  };
  const create = (
    <button type="button" className="outlined add-files save-study" onClick={() => setSaving(true)}>
      <Icon name="plus" />
      Guardar onde estou
    </button>
  );
  return (
    <div ref={root}>
      {failed && <p role="alert" className="unsaved">Não foi possível guardar a mudança nos seus estudos. Tente de novo.</p>}
      {saving ? (
        <SaveStudy studies={studies} suggestion={suggestion} onName={(name) => {
          // A lista já mostra o estudo: não se espera o disco. Se falhar, ela volta e o aviso aparece.
          void onSave(name);
          close(".sermon-name");
        }} onCancel={() => close(".save-study")} />
      ) : studies.length === 0 ? (
        <Empty icon="study" title="Volte a um estudo como você o deixou" action={create}>
          Guarde a passagem com as traduções, a aba do estudo e o comentário que estiver fixado.
        </Empty>
      ) : (
        <div className="works-head">{create}</div>
      )}
      {studies.length > 0 && (
        <ul className="works sermons studies">
          {studies.map((study, index) => (
            <Item
              key={study.name}
              id={index}
              study={study}
              details={canOpen(study) ? describe(study) : undefined}
              taken={(name) => studies.some((item) => item !== study && sameName(item.name, name))}
              onOpen={() => onOpen(study)}
              onRename={(name) => {
                // Com outro nome, a linha é outra: o foco volta a ela por aqui.
                focus.current = `.studies > li:nth-child(${index + 1}) .work-more`;
                onRename(study, name);
              }}
              onRemove={() => {
                focus.current = ".save-study";
                onRemove(study);
              }}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

interface ItemProps {
  id: number;
  study: SavedStudy;
  /** Ausente quando nenhuma Bíblia tem mais o capítulo. */
  details: string | undefined;
  taken(name: string): boolean;
  onOpen(): void;
  onRename(name: string): void;
  onRemove(): void;
}

function Item({ id, study: { name }, details, taken, onOpen, onRename, onRemove }: ItemProps) {
  const [mode, setMode] = useState<"row" | "rename" | "remove">("row");
  const menu = useRef<HTMLDivElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const before = useRef(mode);
  useEffect(() => {
    if (before.current !== "row" && mode === "row") more.current?.focus();
    before.current = mode;
  }, [mode]);
  const choose = (next: "rename" | "remove") => {
    menu.current?.hidePopover();
    setMode(next);
  };
  if (mode === "rename") {
    return (
      <li>
        <NameForm label={`Novo nome de ${name}`} initial={name} submit={() => "Salvar"} hint={(next) => (taken(next) ? "Outro estudo já tem este nome." : undefined)} blocked={taken} onSubmit={(next) => {
          setMode("row");
          if (next !== name) onRename(next);
        }} onCancel={() => setMode("row")} />
      </li>
    );
  }
  const missing = details === undefined;
  return (
    <li>
      <button type="button" className="sermon-name" disabled={missing} onClick={onOpen}>
        <b>{name}</b>
        <small>{details ?? "Nenhuma Bíblia da sua biblioteca tem este capítulo"}</small>
      </button>
      {mode === "remove" ? (
        <Confirm onConfirm={onRemove} onKeep={() => setMode("row")} />
      ) : (
        <>
          <button type="button" className="outlined read" aria-label={`Abrir ${name}`} disabled={missing} onClick={onOpen}>
            Abrir
          </button>
          <button ref={more} type="button" className="quiet work-more" popoverTarget={`study-menu-${id}`} aria-label={`Mais opções de ${name}`} title="Mais opções">
            <Icon name="more" />
          </button>
          <div ref={menu} popover="auto" id={`study-menu-${id}`} className="popover work-menu" onKeyDown={(event) => moveFocus(event)} onToggle={(event) => event.newState === "open" && menu.current?.querySelector("button")?.focus()}>
            <button type="button" data-move className="rename-study" onClick={() => choose("rename")}>
              <Icon name="note" />
              Mudar o nome
            </button>
            <button type="button" data-move className="remove-study" onClick={() => choose("remove")}>
              <Icon name="trash" />
              Remover o estudo
            </button>
          </div>
        </>
      )}
    </li>
  );
}

interface NameFormProps {
  label: string;
  initial: string;
  submit(name: string): string;
  hint(name: string): string | undefined;
  blocked?(name: string): boolean;
  onSubmit(name: string, form: HTMLFormElement): void;
  onCancel(): void;
}

function NameForm({ label, initial, submit, hint, blocked, onSubmit, onCancel }: NameFormProps) {
  const [name, setName] = useState(initial);
  const ready = name.trim() !== "" && !blocked?.(name);
  const text = hint(name);
  return (
    <form
      className="study-name-form"
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (ready) onSubmit(name.trim(), event.currentTarget);
      }}
      onKeyDown={(event) => {
        // Esc desiste do nome; o painel ou a tela continuam abertos.
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }}
    >
      <label>
        <span>{label}</span>
        <input type="text" value={name} maxLength={60} autoFocus onFocus={(event) => event.target.select()} onChange={(event) => setName(event.target.value)} />
      </label>
      <button type="submit" className="ob-main" disabled={!ready}>{submit(name)}</button>
      <button type="button" className="outlined plain" onClick={onCancel}>Cancelar</button>
      {text && <p role="status">{text}</p>}
    </form>
  );
}
