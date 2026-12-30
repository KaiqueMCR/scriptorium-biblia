import { decodeBcv, formatReference } from "@scriptorium/core";
import type { FoundPoint, WorkReading } from "@scriptorium/db";
import { createPortal } from "react-dom";
import { Icon } from "./icons.tsx";
import { shortReference } from "./Passage.tsx";

interface Props {
  /** Onde estas opções entram, no menu do estudo. */
  slot: HTMLElement;
  /** O livro aberto na Bíblia. */
  book: number;
  reading: WorkReading;
  /** O parágrafo que se lê. */
  at: number;
  /** Quantos outros lugares do material falam do texto, e qual é ele. */
  others: number;
  subject: string;
  onOthers(): void;
  /** Ausente se o material não pode ser corrigido. */
  onCorrect: (() => void) | undefined;
  onJump(at: number, part?: number): void;
  onRemove(point: FoundPoint): void;
}

/** Quantos parágrafos separam dois pontos de leitura: menos que isso é o mesmo lugar. */
const APART = 3;

/** O que o material aberto acrescenta ao menu do estudo: os outros lugares, o ponto em que a pessoa parou e as marcas. */
export function Markings({ slot, book, reading: { marks, recent }, at, others, subject, onOthers, onCorrect, onJump, onRemove }: Props) {
  /** Fecha o menu antes: o foco volta ao botão, e só então vai para o texto. */
  const leave = (action: () => void) => {
    slot.closest<HTMLElement>("[popover]")?.hidePopover();
    action();
  };
  const where = ({ refStart, refEnd }: FoundPoint) =>
    refStart === null || refEnd === null ? "" : decodeBcv(refStart).book === book && refStart % 1_000_000 >= 1000 ? shortReference({ refStart, refEnd }) : formatReference({ refStart, refEnd });
  const row = (point: FoundPoint, title: string) => (
    <button type="button" data-move className="go-mark" onClick={() => leave(() => onJump(point.at, point.offset))}>
      <b>{title}</b>
      <span>{where(point)}</span>
      {point.lost && <small>O texto mudou. Este é o lugar mais próximo.</small>}
    </button>
  );
  const last = recent.find((point) => Math.abs(point.at - at) >= APART);
  return createPortal(
    <>
      {others > 0 && (
        <button type="button" data-move className="other-places" onClick={() => leave(onOthers)}>
          <Icon name="search" />
          {others === 1 ? `Outro lugar que fala de ${subject}` : `Outros ${others.toLocaleString("pt-BR")} lugares que falam de ${subject}`}
        </button>
      )}
      {onCorrect && (
        <button type="button" data-move className="correct-work" onClick={() => leave(onCorrect)}>
          <Icon name="note" />
          Corrigir a leitura daqui
        </button>
      )}
      {last && (
        <section className="resume">
          {row(last, "Retomar")}
          <small>{last.quote}</small>
        </section>
      )}
      <section aria-label="Marcações">
        <h3>Marcações</h3>
        {marks.length === 0 && <p>Passe o mouse num parágrafo e clique na fita ao lado dele para marcá-lo.</p>}
        <ul>
          {marks.map((mark) => (
            <li key={`${mark.time}-${mark.index}`}>
              <Icon name="ribbon" />
              {row(mark, mark.quote)}
              <button type="button" data-move className="quiet" aria-label={`Desmarcar “${mark.quote.slice(0, 60)}”`} title="Desmarcar" onClick={() => onRemove(mark)}>
                <Icon name="close" />
              </button>
            </li>
          ))}
        </ul>
      </section>
    </>,
    slot,
  );
}
