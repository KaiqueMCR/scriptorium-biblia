import { formatReference } from "@scriptorium/core";
import type { Highlight } from "@scriptorium/db";
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Bible } from "../../shared/api.ts";
import type { HighlightColor } from "../../shared/highlight.ts";
import { Colors, RemoveHighlight } from "./HighlightTools.tsx";
import { clickedHighlight, meet, type Slice, toPassage, type VerseText } from "./highlights.ts";
import type { Row } from "./rows.ts";

interface Props {
  reader: RefObject<HTMLElement | null>;
  rows: Row[];
  columns: Bible[];
  highlights: readonly Highlight[];
  /** Versículo em que o teclado começa. */
  verse: number | undefined;
  /** covered: grifos que ficaram inteiros embaixo deste. */
  onSave(highlight: Highlight, covered: string[]): void;
  onRemove(id: string): void;
  /** Abre a nota do grifo. */
  onNote(highlight: Highlight): void;
}

/** Palavras escolhidas pelo teclado; sem from e to, o versículo todo. */
interface Words {
  bcv: number;
  from?: number;
  to?: number;
}

type Target = { kind: "new"; column: number; slices: Slice[]; words?: Words } | { kind: "edit"; id: string };

const WORD = /[\p{L}\p{N}\p{M}]+(?:['’-][\p{L}\p{N}\p{M}]+)*/gu;

export const versesOf = (rows: readonly Row[], column: number): VerseText[] =>
  rows.flatMap(({ bcv, cells }) => (cells[column] ? [{ bcv, text: cells[column].text }] : []));

function offsetIn(cell: Element, node: Node, offset: number): number {
  const range = document.createRange();
  range.setStart(cell, 0);
  range.setEnd(node, offset);
  return range.toString().length;
}

/** O trecho no DOM: os grifos dividem o texto em vários nós. */
function rangeOf(cell: Element, start: number, end: number): Range {
  const range = document.createRange();
  range.selectNodeContents(cell);
  const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
  let position = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const length = node.nodeValue!.length;
    if (start >= position && start <= position + length) range.setStart(node, start - position);
    if (end >= position && end <= position + length) {
      range.setEnd(node, end - position);
      break;
    }
    position += length;
  }
  return range;
}

/** Selecionar um trecho abre as cores; clicar em um grifo abre o que dá para fazer com ele, menos numa palavra que ainda não está no estudo. */
export function Highlighter({ reader, rows, columns, highlights, verse, onSave, onRemove, onNote }: Props) {
  const [target, setTarget] = useState<Target>();
  const [copied, setCopied] = useState(false);
  const [, resized] = useState(0);
  const bar = useRef<HTMLDivElement>(null);
  const lastColor = useRef<HighlightColor>("yellow");
  const cell = (bcv: number, column: number) => reader.current!.querySelector(`[data-bcv="${bcv}"] [data-cell="${column}"]`);

  const editing = target?.kind === "edit" ? highlights.find(({ id }) => id === target.id) : undefined;
  const passage = target?.kind === "new" ? toPassage(versesOf(rows, target.column), target.slices) : editing;

  const close = () => {
    const back = target?.kind === "new" && target.words ? target.words.bcv : bar.current?.contains(document.activeElement) ? passage?.refStart : undefined;
    if (target?.kind === "new") getSelection()?.removeAllRanges();
    setTarget(undefined);
    if (back !== undefined) reader.current!.querySelector<HTMLElement>(`.verse button[value="${back}"]`)?.focus({ preventScroll: true });
  };

  /** O grifo como ele fica nesta cor. */
  const apply = (color: HighlightColor): Highlight | undefined => {
    if (!target || !passage) return undefined;
    lastColor.current = color;
    if (editing) {
      const changed = { ...editing, color };
      onSave(changed, []);
      return changed;
    }
    if (target.kind !== "new") return undefined;
    const work = columns[target.column]!.key;
    const { same, covered } = meet(versesOf(rows, target.column), highlights.filter((item) => item.work === work), passage);
    const created = { ...passage, id: same?.id ?? crypto.randomUUID(), work, color, note: same?.note ?? "" };
    onSave(created, covered);
    return created;
  };

  const readSelection = () => {
    const element = reader.current;
    const selection = getSelection();
    let slices: Slice[] = [];
    const column = Number(element?.dataset["selecting"] ?? 0);
    if (element && selection && !selection.isCollapsed && selection.rangeCount > 0) {
      const range = selection.getRangeAt(0);
      slices = [...element.querySelectorAll<HTMLElement>(`[data-cell="${column}"]`)]
        .filter((item) => range.intersectsNode(item))
        .map((item) => ({
          bcv: Number(item.closest<HTMLElement>("[data-bcv]")!.dataset["bcv"]),
          start: item.contains(range.startContainer) ? offsetIn(item, range.startContainer, range.startOffset) : 0,
          end: item.contains(range.endContainer) ? offsetIn(item, range.endContainer, range.endOffset) : item.textContent!.length,
        }));
    }
    const found = columns[column] && toPassage(versesOf(rows, column), slices);
    setTarget((current) => (found ? { kind: "new", column, slices } : current?.kind === "edit" ? current : undefined));
  };

  /** Escolhe palavras sem o mouse, mostrando-as como uma seleção comum. */
  const pickWords = (words: Words, column: number) => {
    const text = rows.find(({ bcv }) => bcv === words.bcv)!.cells[column]!.text;
    const found = [...text.matchAll(WORD)];
    const start = words.from === undefined ? 0 : found[words.from]!.index;
    const last = words.to === undefined ? undefined : found[words.to]!;
    const end = last ? last.index + last[0].length : text.length;
    reader.current!.dataset["selecting"] = String(column);
    const range = rangeOf(cell(words.bcv, column)!, start, end);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
    cell(words.bcv, column)!.closest("li")!.scrollIntoView({ block: "nearest" });
    setTarget({ kind: "new", column, slices: [{ bcv: words.bcv, start, end }], words });
  };

  const keydown = (event: KeyboardEvent) => {
    const take = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    if ((event.metaKey || event.ctrlKey) && event.shiftKey && !event.altKey && event.key.toLowerCase() === "d") {
      if (reader.current!.closest("[inert]") || reader.current!.clientWidth === 0) return;
      take();
      if (event.repeat) return;
      if (target?.kind === "new" && !target.words) return bar.current?.querySelector("button")?.focus();
      const words = target?.kind === "new" ? target.words : undefined;
      const bcv = words?.bcv ?? verse;
      const row = rows.find((item) => item.bcv === bcv);
      if (!row) return;
      // De novo, passa para a outra tradução.
      const from = words && target?.kind === "new" ? target.column + 1 : 0;
      const column = columns.map((_, i) => (from + i) % columns.length).find((i) => row.cells[i]);
      if (column !== undefined) pickWords({ bcv: row.bcv }, column);
    } else if (target && event.key === "Escape") {
      take();
      close();
    } else if (target?.kind === "new" && target.words && bar.current?.contains(document.activeElement) && (event.key === "ArrowLeft" || event.key === "ArrowRight") && !event.metaKey && !event.ctrlKey && !event.altKey) {
      take();
      const { bcv, from, to } = target.words;
      const count = [...rows.find((row) => row.bcv === bcv)!.cells[target.column]!.text.matchAll(WORD)].length;
      const step = event.key === "ArrowRight" ? 1 : -1;
      const clamp = (value: number, low = 0) => Math.max(low, Math.min(count - 1, value));
      if (count === 0) return;
      if (event.shiftKey) pickWords({ bcv, from: from ?? 0, to: clamp((to ?? count - 1) + step, from ?? 0) }, target.column);
      else {
        const next = clamp(step > 0 ? (to === undefined ? 0 : to + 1) : (from ?? count) - 1);
        pickWords({ bcv, from: next, to: next }, target.column);
      }
    }
  };

  const handlers = useRef({ readSelection, keydown });
  handlers.current = { readSelection, keydown };
  useEffect(() => {
    const element = reader.current!;
    let dragging = false;
    const down = (event: PointerEvent) => {
      if (bar.current?.contains(event.target as Node)) return;
      setTarget(undefined);
      const column = (event.target as Element).closest?.<HTMLElement>(".verse p")?.querySelector<HTMLElement>("[data-cell]")?.dataset["cell"];
      dragging = event.button === 0 && column !== undefined && element.contains(event.target as Node);
      // Só a tradução em que a seleção começou se seleciona: a outra fica entre um versículo e o seguinte.
      if (dragging) element.dataset["selecting"] = column;
    };
    const up = () => {
      if (!dragging) return;
      dragging = false;
      // Um clique dentro da seleção só a desfaz depois deste evento.
      setTimeout(() => handlers.current.readSelection());
    };
    const click = (event: MouseEvent) => {
      // O asterisco de uma nota pode estar dentro do grifo.
      if ((event.target as Element).closest(".call")) return;
      const mark = clickedHighlight(event.target as Element);
      if (mark && getSelection()?.isCollapsed !== false) setTarget({ kind: "edit", id: mark.dataset["highlight"]! });
    };
    const key = (event: KeyboardEvent) => handlers.current.keydown(event);
    const observer = new ResizeObserver(() => resized((count) => count + 1));
    observer.observe(element);
    addEventListener("pointerdown", down, true);
    addEventListener("pointerup", up);
    element.addEventListener("click", click);
    addEventListener("keydown", key, true);
    return () => {
      observer.disconnect();
      removeEventListener("pointerdown", down, true);
      removeEventListener("pointerup", up);
      element.removeEventListener("click", click);
      removeEventListener("keydown", key, true);
    };
  }, [reader]);

  useEffect(() => setTarget(undefined), [rows]);
  useEffect(() => setCopied(false), [target]);
  const byKeyboard = target?.kind === "new" && target.words !== undefined;
  useEffect(() => {
    if (byKeyboard) bar.current?.querySelector("button")?.focus({ preventScroll: true });
  }, [byKeyboard]);

  // "Remover com a nota?" alarga a barra, que precisa caber de novo.
  const shown = target !== undefined && passage !== undefined;
  useEffect(() => {
    if (!shown || !bar.current) return;
    const observer = new ResizeObserver(() => resized((count) => count + 1));
    observer.observe(bar.current);
    return () => observer.disconnect();
  }, [shown]);

  // Acima da primeira linha do trecho; sem espaço, abaixo da última.
  useLayoutEffect(() => {
    const element = reader.current!;
    if (!bar.current || !target) return;
    // No meio da virada, as medidas sairiam deslocadas.
    for (const turning of element.querySelector(".verses")!.getAnimations()) turning.finish();
    let first: DOMRect | undefined;
    let last: DOMRect | undefined;
    if (target.kind === "edit") {
      const marks = [...element.querySelectorAll(`mark[data-highlight="${target.id}"]`)];
      first = marks[0]?.getClientRects()[0];
      last = [...(marks.at(-1)?.getClientRects() ?? [])].at(-1);
    } else {
      const parts = target.slices.filter(({ start, end }) => end > start);
      const rects = (slice: Slice | undefined) => (slice ? [...rangeOf(cell(slice.bcv, target.column)!, slice.start, slice.end).getClientRects()] : []);
      first = rects(parts[0])[0];
      last = rects(parts.at(-1)).at(-1);
    }
    if (!first || !last) return;
    const area = element.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = bar.current;
    const ceiling = area.top + element.querySelector<HTMLElement>(".heads")!.offsetHeight + 4;
    const above = first.top - height - 8;
    const top = above >= ceiling ? above : Math.max(ceiling, Math.min(last.bottom + 8, area.bottom - height - 8));
    const left = Math.max(area.left + 8, Math.min(first.left + first.width / 2 - width / 2, area.left + element.clientWidth - width - 8));
    bar.current.style.top = `${top - area.top + element.scrollTop}px`;
    bar.current.style.left = `${left - area.left}px`;
  });

  if (!target || !passage) return null;
  const work = target.kind === "new" ? columns[target.column] : columns.find(({ key }) => key === editing?.work);
  const copy = () =>
    void navigator.clipboard.writeText(`“${passage.quote.replaceAll("\n", " ")}” (${formatReference(passage)}, ${work?.title})`).then(() => setCopied(true), () => {});

  return (
    // Apertar um botão não pode desfazer a seleção.
    <div ref={bar} className="highlight-bar" role="group" aria-label={editing ? "Grifo" : "Grifar"} onPointerDown={(event) => event.preventDefault()} onMouseDown={(event) => event.preventDefault()}>
      <Colors
        {...(editing && { value: editing.color })}
        onChange={(color) => {
          apply(color);
          if (!editing) close();
        }}
      />
      <button
        type="button"
        onClick={() => {
          const highlight = editing ?? apply(lastColor.current);
          if (!highlight) return;
          getSelection()?.removeAllRanges();
          setTarget(undefined);
          onNote(highlight);
        }}
      >
        Anotar
      </button>
      <button type="button" title="Copiar com a referência" onClick={copy}>
        {copied ? "Copiado" : "Copiar"}
      </button>
      {editing && (
        <RemoveHighlight
          key={editing.id}
          hasNote={editing.note !== ""}
          onRemove={() => {
            close();
            onRemove(editing.id);
          }}
        />
      )}
      {byKeyboard && (
        <p>
          <kbd>←</kbd> <kbd>→</kbd> escolhem a palavra; com <kbd>⇧</kbd>, aumentam o trecho.
          <span className="sr-only" aria-live="polite">{passage.quote}</span>
        </p>
      )}
    </div>
  );
}
