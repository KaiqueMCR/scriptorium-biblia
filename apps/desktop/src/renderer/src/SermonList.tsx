import { formatReference } from "@scriptorium/core";
import type { SermonInfo } from "@scriptorium/db";
import { useEffect, useRef, useState } from "react";
import { Confirm } from "./Confirm.tsx";
import { Icon } from "./icons.tsx";
import { moveFocus } from "./keyboard.ts";

/** "hoje", "ontem" ou "em 20 de dezembro". */
export function when(time: number, now = Date.now()): string {
  const day = (value: number) => new Date(value).setHours(0, 0, 0, 0);
  const days = Math.round((day(now) - day(time)) / 86_400_000);
  if (days <= 0) return "hoje";
  if (days === 1) return "ontem";
  const year = new Date(time).getFullYear() === new Date(now).getFullYear() ? {} : ({ year: "numeric" } as const);
  return `em ${new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long", ...year }).format(time)}`;
}

interface Props {
  sermons: SermonInfo[];
  onOpen(id: string): void;
  onRemove(id: string): void;
}

export function SermonList({ sermons, onOpen, onRemove }: Props) {
  return (
    <ul className="works sermons">
      {sermons.map((sermon) => <Item key={sermon.id} sermon={sermon} onOpen={() => onOpen(sermon.id)} onRemove={() => onRemove(sermon.id)} />)}
    </ul>
  );
}

function Item({ sermon: { id, title, refStart, refEnd, updatedAt }, onOpen, onRemove }: { sermon: SermonInfo; onOpen(): void; onRemove(): void }) {
  const [removing, setRemoving] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const kept = useRef(false);
  useEffect(() => {
    // O botão "Manter" some: o foco volta ao menu de onde veio.
    if (kept.current && !removing) more.current?.focus();
    kept.current = removing;
  }, [removing]);
  const name = title || "Sem título";
  return (
    <li>
      <button type="button" className="sermon-name" onClick={onOpen}>
        <b>{name}</b>
        <small>{[refStart !== null && refEnd !== null && formatReference({ refStart, refEnd }), `editado ${when(updatedAt)}`].filter(Boolean).join(" · ")}</small>
      </button>
      {removing ? (
        <Confirm onConfirm={onRemove} onKeep={() => setRemoving(false)} />
      ) : (
        <>
          <button type="button" className="outlined read" aria-label={`Abrir ${name}`} onClick={onOpen}>
            Abrir
          </button>
          <button ref={more} type="button" className="quiet work-more" popoverTarget={`sermon-menu-${id}`} aria-label={`Mais opções de ${name}`} title="Mais opções">
            <Icon name="more" />
          </button>
          <div ref={menu} popover="auto" id={`sermon-menu-${id}`} className="popover work-menu" onKeyDown={(event) => moveFocus(event)} onToggle={(event) => event.newState === "open" && menu.current?.querySelector("button")?.focus()}>
            <button
              type="button"
              data-move
              onClick={() => {
                menu.current?.hidePopover();
                setRemoving(true);
              }}
            >
              <Icon name="trash" />
              Remover o sermão
            </button>
          </div>
        </>
      )}
    </li>
  );
}
