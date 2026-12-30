import { formatReference, type Passage } from "@scriptorium/core";
import { DOMSerializer, type Node } from "prosemirror-model";
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { type Appearance, TEXT_STEPS } from "../../shared/session.ts";
import { elapsed, schema } from "./draft.ts";
import { MAC } from "./keyboard.ts";

/** Quando começou e em que altura do texto a pessoa está: o bloco no topo e quanto dele já passou. */
export interface Preaching {
  since: number;
  block: number;
  part: number;
}

interface Props {
  title: string;
  base: Passage | null;
  doc: Node;
  /** Guardado por quem abre, para um fechamento sem querer não perder o lugar. */
  preaching: Preaching;
  appearance: Appearance;
  onAppearance(appearance: Appearance): void;
  onClose(): void;
}

/** Só o texto do sermão, o tempo e o tamanho da letra. Fica por cima de tudo. */
export function Preach({ title, base, doc, preaching, appearance, onAppearance, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(Date.now);
  const size = appearance.preachSize;

  useLayoutEffect(() => {
    text.current!.append(DOMSerializer.fromSchema(schema).serializeFragment(doc.content));
    // Aqui a fonte só se lê: um toque sem querer não leva a lugar nenhum.
    for (const button of text.current!.querySelectorAll(".original > button")) button.replaceWith(...button.childNodes);
    for (const button of text.current!.querySelectorAll("blockquote > button")) {
      const source = document.createElement("cite");
      source.textContent = button.textContent;
      button.replaceWith(source);
    }
    const element = dialog.current!;
    element.showModal();
    page.current!.focus();
    return () => {
      element.close();
      text.current?.replaceChildren();
    };
  }, [doc]);

  /** Mudar a letra ou a janela muda a altura de tudo; quem lê continua na mesma frase. */
  const restore = () => {
    const block = text.current!.children[preaching.block];
    if (block instanceof HTMLElement) page.current!.scrollTop = preaching.block === 0 && preaching.part <= 0 ? 0 : block.offsetTop + block.offsetHeight * preaching.part;
  };
  useLayoutEffect(restore, [size]);
  useEffect(() => {
    const observer = new ResizeObserver(restore);
    observer.observe(page.current!);
    return () => observer.disconnect();
  }, []);
  const remember = () => {
    const { scrollTop } = page.current!;
    const blocks = [...text.current!.children] as HTMLElement[];
    const found = blocks.findIndex((block) => block.offsetTop + block.offsetHeight > scrollTop);
    const index = found < 0 ? blocks.length - 1 : found;
    const block = blocks[index]!;
    preaching.block = index;
    preaching.part = (scrollTop - block.offsetTop) / Math.max(block.offsetHeight, 1);
  };

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);

  const step = (direction: 1 | -1, label: string, sign: string, limit: number | undefined) => (
    <button type="button" className="outlined" aria-label={label} title={label} aria-disabled={size === limit} onClick={() => void window.scriptorium.stepText("preachSize", direction).then(onAppearance)}>
      A{sign}
    </button>
  );

  // Fora da tela do sermão, que some quando o estudo ocupa o lugar dela.
  return createPortal(
    <dialog
      ref={dialog}
      className="preach"
      aria-label="Pregar"
      style={{ "--zoom": appearance.zoom, "--preach": size } as CSSProperties}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header data-mac={MAC}>
        <button type="button" className="preach-end" title="Encerrar (Esc)" onClick={onClose}>
          Encerrar
        </button>
        <p role="timer" aria-label="Tempo desde o começo">{elapsed(now - preaching.since)}</p>
        <div>
          {step(-1, "Diminuir a letra", "−", TEXT_STEPS[0])}
          {step(1, "Aumentar a letra", "+", TEXT_STEPS.at(-1))}
        </div>
      </header>
      <div ref={page} className="preach-page" tabIndex={0} role="region" aria-label="Texto do sermão" lang="pt-BR" onScroll={remember}>
        <article>
          {title && <h1>{title}</h1>}
          {base && <p className="preach-base">{formatReference(base)}</p>}
          <div ref={text} className="preach-text" />
        </article>
      </div>
    </dialog>,
    document.body,
  );
}
