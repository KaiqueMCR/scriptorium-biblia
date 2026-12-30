import { type KeyboardEvent, type PointerEvent, useRef, useState } from "react";
import { clampPanel, type PanelLayout, panelLimits } from "../../shared/panel.ts";

const STEP = 24;

interface Props {
  layout: PanelLayout;
  /** null volta ao tamanho padrão. */
  onResize(size: number | null): void;
}

/** Divisa entre o texto e o painel do estudo ou o da palavra: arrastar, setas do teclado, ou dois cliques para voltar ao padrão. */
export function Resizer({ layout, onResize }: Props) {
  const side = layout === "side";
  const handle = useRef<HTMLDivElement>(null);
  /** Distância entre o ponteiro e a divisa, para ela não pular ao ser agarrada. */
  const grip = useRef<number | null>(null);
  const [state, setState] = useState({ now: 0, min: 0, max: 0 });

  const { panel: selector, size: variable, label } = side
    ? { panel: ".study", size: "--study-width", label: "Largura do estudo" }
    : layout === "word"
      ? { panel: ".word-panel", size: "--word-height", label: "Altura do painel da palavra" }
      : { panel: ".study", size: "--study-height", label: "Altura do estudo" };

  const measure = () => {
    const area = handle.current!.parentElement!;
    const panel = area.querySelector(selector)!.getBoundingClientRect();
    const space = side ? area.clientWidth : area.clientHeight;
    return { area, space, size: side ? panel.width : panel.height, end: side ? panel.right : panel.bottom };
  };
  const describe = () => {
    const { space, size } = measure();
    setState({ now: Math.round(size), ...panelLimits(layout, space) });
  };
  const pointer = (event: PointerEvent) => (side ? event.clientX : event.clientY);

  const drag = (event: PointerEvent) => {
    if (grip.current === null) return;
    const { area, space, end } = measure();
    // Direto no estilo: redesenhar o capítulo inteiro a cada movimento engasgaria.
    area.style.setProperty(variable, `${clampPanel(layout, space, end - pointer(event) + grip.current)}px`);
  };
  const drop = () => {
    if (grip.current === null) return;
    grip.current = null;
    onResize(Math.round(measure().size));
    describe();
  };
  const press = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const { space, size } = measure();
    const { min, max } = panelLimits(layout, space);
    const target = {
      [side ? "ArrowLeft" : "ArrowUp"]: size + STEP,
      [side ? "ArrowRight" : "ArrowDown"]: size - STEP,
      Home: min,
      End: max,
      Enter: null,
    }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    onResize(target === null ? null : clampPanel(layout, space, target));
    requestAnimationFrame(() => handle.current && describe());
  };

  return (
    <div
      ref={handle}
      className={layout === "word" ? "resizer word-resizer" : "resizer"}
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={side ? "vertical" : "horizontal"}
      aria-valuenow={state.now}
      aria-valuemin={state.min}
      aria-valuemax={state.max}
      title="Arraste para ajustar. Dois cliques voltam ao tamanho padrão."
      onFocus={describe}
      onKeyDown={press}
      onDoubleClick={() => onResize(null)}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        const { size, end } = measure();
        grip.current = size - (end - pointer(event));
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={drag}
      onLostPointerCapture={drop}
    />
  );
}
