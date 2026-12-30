import { type ReactNode, useState } from "react";
import { HIGHLIGHT_COLORS, type HighlightColor } from "../../shared/highlight.ts";
import type { Piece } from "./highlights.ts";

const COLORS = Object.entries(HIGHLIGHT_COLORS) as [HighlightColor, string][];

/** O texto com seus grifos, igual na leitura e na tela Anotações. content: o mesmo texto de um pedaço só, com as palavras marcadas. */
export function Painted({ pieces, content }: { pieces: readonly Piece[]; content?: ReactNode }) {
  return pieces.map(({ text, highlight }, i) =>
    highlight ? (
      <mark key={i} data-highlight={highlight.id} data-marker={highlight.color} data-note={highlight.note !== "" || undefined}>
        {content ?? text}
      </mark>
    ) : (
      (content ?? text)
    ),
  );
}

/** As cores do marca-texto, na barra do texto e na aba Anotações. */
export function Colors({ value, onChange }: { value?: string; onChange(color: HighlightColor): void }) {
  return (
    <span className="colors" role="group" aria-label="Cor do grifo">
      {COLORS.map(([color, label]) => (
        <button key={color} type="button" data-marker={color} aria-label={label} title={label} aria-pressed={value === undefined ? undefined : value === color} onClick={() => onChange(color)} />
      ))}
    </span>
  );
}

/** Um grifo com nota pede um segundo clique: a nota iria junto. */
export function RemoveHighlight({ hasNote, onRemove }: { hasNote: boolean; onRemove(): void }) {
  const [asking, setAsking] = useState(false);
  return (
    <button type="button" className="remove-highlight" onBlur={() => setAsking(false)} onClick={() => (hasNote && !asking ? setAsking(true) : onRemove())}>
      {asking ? "Remover com a nota?" : "Remover"}
    </button>
  );
}
